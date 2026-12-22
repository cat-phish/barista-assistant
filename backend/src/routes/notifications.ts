import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { NotificationError, sendNotification } from "@barista/shared/notify";
import { assertOutboundAllowed, OutboundBlockedError } from "@barista/shared/outbound";
import { endpointHash, PushGoneError, sendWebPush } from "@barista/shared/webPush";
import {
  NOTIFICATION_KINDS,
  notificationChannels,
  pushSubscriptions,
  SECRET_FIELDS,
  type NotificationConfig,
  type NotificationConfigs,
  type NotificationKind,
} from "@barista/shared/schema";
import { webPushSettings } from "../config.js";
import { db } from "../db.js";
import { testSendLimiter } from "../limits.js";
import { parseBody, sendError } from "../http.js";
import { authedUserId, requireAuth } from "../middleware/requireAuth.js";

// docs/api/notifications.md §1b: a person's own notification channels.
// Credentials come back masked; sending a masked value unchanged keeps the
// stored one, so the form can be saved without retyping them.

export interface ChannelSummary {
  kind: NotificationKind;
  enabled: boolean;
  config: Record<string, string | null>; // secrets masked
  createdAt: Date;
}

interface KindParams {
  kind: string;
}

// A Web Push device; the endpoint stays on the server.
export interface PushDeviceSummary {
  id: string;
  label: string;
  enabled: boolean;
  endpointHash: string;
  createdAt: Date;
}

interface IdParams {
  id: string;
}

// SEC-50/52: a saved URL must not aim the server at its own network
// (docs/api/notifications.md §1b "Where requests may go"). Answers 400 and
// returns false when it does.
async function outboundOk(rawUrl: string, res: Response): Promise<boolean> {
  try {
    await assertOutboundAllowed(rawUrl);
    return true;
  } catch (err) {
    if (!(err instanceof OutboundBlockedError)) throw err;
    sendError(res, 400, err.message);
    return false;
  }
}

const MASK = "••••";
export function mask(value: string): string {
  return value.length > 8 ? `${MASK}${value.slice(-4)}` : MASK;
}

const url = z.url({ protocol: /^https?$/ }).max(500);
const text = (max: number) => z.string().trim().min(1).max(max);
const ntfyServer = url.default("https://ntfy.sh");
const ntfyTopic = z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/, "letters, numbers, - and _ only, up to 64");
const chatId = text(100);
const configSchemas: { [K in NotificationKind]: z.ZodType<NotificationConfigs[K]> } = {
  ntfy: z.object({
    server: ntfyServer,
    topic: ntfyTopic,
    token: z.string().trim().max(200).nullable().optional().transform((t) => t || null),
  }),
  gotify: z.object({ server: url, appToken: text(200) }),
  pushover: z.object({ userKey: text(100), appToken: text(100) }),
  discord: z.object({ url }),
  telegram: z.object({ botToken: z.string().trim().regex(/^\d+:[A-Za-z0-9_-]{20,100}$/, "not a Telegram bot token"), chatId }),
  slack: z.object({ url }),
  webhook: z.object({ url }),
};

// A channel from an account file (F-SETTINGS-BACKUP, SETTINGS-BACKUP-12):
// its secret fields (SECRET_FIELDS) must be blank, the rest are checked as on
// save. It's stored disabled; turning it on needs the secret again.
const blank = z.literal("", "must be blank");
const importConfigSchemas: { [K in NotificationKind]: z.ZodType<NotificationConfigs[K]> } = {
  ntfy: z.object({ server: ntfyServer, topic: ntfyTopic, token: blank.transform(() => null) }).strict(),
  gotify: z.object({ server: url, appToken: blank }).strict(),
  pushover: z.object({ userKey: blank, appToken: blank }).strict(),
  discord: z.object({ url: blank }).strict(),
  telegram: z.object({ botToken: blank, chatId }).strict(),
  slack: z.object({ url: blank }).strict(),
  webhook: z.object({ url: blank }).strict(),
};
const importedChannelSchema = z.object({ kind: z.enum(NOTIFICATION_KINDS), enabled: z.boolean(), config: z.record(z.string(), z.unknown()) }).strict();
export interface ImportedChannel {
  kind: NotificationKind;
  config: NotificationConfig;
}

// An account file's notificationChannels checked, or the first problem as
// `account.notificationChannels…: <why>`.
export async function checkImportedChannels(value: unknown): Promise<{ ok: true; channels: ImportedChannel[] } | { ok: false; error: string }> {
  const at = "account.notificationChannels";
  const list = z.array(importedChannelSchema).max(NOTIFICATION_KINDS.length * 2).safeParse(value);
  if (!list.success) {
    const issue = list.error.issues[0];
    return { ok: false, error: `${at}${pathOf(issue?.path ?? [])}: ${issue?.message ?? "not valid"}` };
  }
  if (new Set(list.data.map((c) => c.kind)).size !== list.data.length) return { ok: false, error: `${at}: one channel per kind` };
  const channels: ImportedChannel[] = [];
  for (const [i, { kind, config }] of list.data.entries()) {
    const parsed = importConfigSchemas[kind].safeParse(config);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { ok: false, error: `${at}[${i}].config${pathOf(issue?.path ?? [])}: ${issue?.message ?? "not valid"}` };
    }
    if ("server" in parsed.data) {
      try {
        await assertOutboundAllowed(parsed.data.server);
      } catch (err) {
        if (!(err instanceof OutboundBlockedError)) throw err;
        return { ok: false, error: `${at}[${i}].config.server: ${err.message}` };
      }
    }
    channels.push({ kind, config: parsed.data });
  }
  return { ok: true, channels };
}
const pathOf = (path: ReadonlyArray<PropertyKey>): string => path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("");

const putBody = z.object({ enabled: z.boolean().default(true), config: z.record(z.string(), z.string().nullable()) }).strict();

const base64url = z.string().regex(/^[A-Za-z0-9_-]+=*$/, "base64url").max(200);
const subscribeBody = z
  .object({
    endpoint: z.url({ protocol: /^https$/ }).max(1000),
    keys: z.object({ p256dh: base64url, auth: base64url }),
    label: z.string().trim().min(1).max(60),
  })
  .strict();
const patchDeviceBody = z.object({ enabled: z.boolean() }).strict();

function summarizeDevice(row: typeof pushSubscriptions.$inferSelect): PushDeviceSummary {
  return { id: row.id, label: row.label, enabled: row.enabled, endpointHash: row.endpointHash, createdAt: row.createdAt };
}

const ownDevice = (userId: string, id: string) => and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.id, id));

function isKind(kind: string): kind is NotificationKind {
  return (NOTIFICATION_KINDS as readonly string[]).includes(kind);
}

export function summarize(row: typeof notificationChannels.$inferSelect): ChannelSummary {
  const secrets = SECRET_FIELDS[row.kind] as readonly string[];
  const config: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(row.config as Record<string, string | null>)) {
    config[key] = value && secrets.includes(key) ? mask(value) : value; // a blank one (imported) stays blank
  }
  return { kind: row.kind, enabled: row.enabled, config, createdAt: row.createdAt };
}

// A masked secret sent back unchanged means "keep the stored one".
function unmask(kind: NotificationKind, incoming: Record<string, string | null>, stored: NotificationConfig | null): Record<string, string | null> {
  const out = { ...incoming };
  const old = (stored ?? {}) as Record<string, string | null>;
  for (const key of SECRET_FIELDS[kind] as readonly string[]) {
    const value = out[key];
    const kept = old[key];
    if (typeof value === "string" && value.startsWith(MASK) && typeof kept === "string" && value === mask(kept)) out[key] = kept;
  }
  return out;
}

const own = (userId: string, kind: NotificationKind) => and(eq(notificationChannels.userId, userId), eq(notificationChannels.kind, kind));

// Mounted at /api/auth/me/notifications
export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get("/", async (req: Request, res: Response<{ channels: ChannelSummary[]; pushDevices: PushDeviceSummary[] }>) => {
  const userId = authedUserId(req);
  const rows = await db.select().from(notificationChannels).where(eq(notificationChannels.userId, userId));
  // In the services' fixed order (NOTIFICATION_KINDS), as the settings page lists them.
  rows.sort((a, b) => NOTIFICATION_KINDS.indexOf(a.kind) - NOTIFICATION_KINDS.indexOf(b.kind));
  const devices = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).orderBy(pushSubscriptions.createdAt, pushSubscriptions.id);
  res.json({ channels: rows.map(summarize), pushDevices: devices.map(summarizeDevice) });
});

// Web Push (docs/api/notifications.md §1b, "Web Push"): one entry per device.
// Declared before the /:kind routes.
const NOT_SET_UP = "Web Push isn't set up on this server";

notificationsRouter.get("/push/key", (_req: Request, res: Response<{ publicKey: string }>) => {
  const vapid = webPushSettings();
  if (!vapid) {
    sendError(res, 404, NOT_SET_UP);
    return;
  }
  res.json({ publicKey: vapid.publicKey });
});

// Saves this device's subscription. The same endpoint again by the same person
// updates that device; one that belongs to someone else is refused (SEC-05):
// they remove it from their own list first (docs/api/notifications.md).
notificationsRouter.post("/push", async (req: Request, res: Response<{ device: PushDeviceSummary }>) => {
  if (!webPushSettings()) {
    sendError(res, 404, NOT_SET_UP);
    return;
  }
  const body = parseBody(subscribeBody, req, res);
  if (!body) return;
  if (!(await outboundOk(body.endpoint, res))) return;
  const userId = authedUserId(req);
  const hash = endpointHash(body.endpoint);
  const row = await db.transaction(async (tx) => {
    const [owned] = await tx.select({ userId: pushSubscriptions.userId }).from(pushSubscriptions).where(eq(pushSubscriptions.endpointHash, hash)).for("update");
    if (owned && owned.userId !== userId) return null;
    const updateValues = { endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth, label: body.label, enabled: true };
    await tx
      .insert(pushSubscriptions)
      .values({ id: randomUUID(), endpointHash: hash, userId, ...updateValues })
      .onDuplicateKeyUpdate({ set: updateValues });
    const [saved] = await tx.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpointHash, hash));
    if (!saved || saved.userId !== userId) return null;
    return saved;
  });
  if (!row) {
    sendError(res, 409, "This device is already registered to another account. Sign in there and remove it first.");
    return;
  }
  res.json({ device: summarizeDevice(row) });
});

notificationsRouter.patch("/push/:id", async (req: Request<IdParams>, res: Response<{ device: PushDeviceSummary }>) => {
  const body = parseBody(patchDeviceBody, req, res);
  if (!body) return;
  const userId = authedUserId(req);
  const [existing] = await db.select().from(pushSubscriptions).where(ownDevice(userId, req.params.id));
  if (!existing) {
    sendError(res, 404, "Not one of your devices");
    return;
  }
  await db.update(pushSubscriptions).set({ enabled: body.enabled }).where(eq(pushSubscriptions.id, existing.id));
  res.json({ device: summarizeDevice({ ...existing, enabled: body.enabled }) });
});

notificationsRouter.delete("/push/:id", async (req: Request<IdParams>, res: Response) => {
  const [result] = await db.delete(pushSubscriptions).where(ownDevice(authedUserId(req), req.params.id));
  if (result.affectedRows === 0) {
    sendError(res, 404, "Not one of your devices");
    return;
  }
  res.status(204).end();
});

// A test to the device, enabled or not. A gone subscription removes it.
notificationsRouter.post("/push/:id/test", testSendLimiter);
notificationsRouter.post("/push/:id/test", async (req: Request<IdParams>, res: Response) => {
  const vapid = webPushSettings();
  if (!vapid) {
    sendError(res, 404, NOT_SET_UP);
    return;
  }
  const [row] = await db.select().from(pushSubscriptions).where(ownDevice(authedUserId(req), req.params.id));
  if (!row) {
    sendError(res, 404, "Not one of your devices");
    return;
  }
  try {
    await sendWebPush(row, vapid, { title: "Test from Barista-Assistant", message: "Reminders will arrive like this.", url: null });
  } catch (err) {
    if (err instanceof PushGoneError) {
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, row.id));
      sendError(res, 410, "This device is no longer subscribed, so it was removed");
      return;
    }
    sendError(res, 502, err instanceof NotificationError ? `The push service ${err.message}` : "Sending failed");
    return;
  }
  res.status(204).end();
});

notificationsRouter.put("/:kind", async (req: Request<KindParams>, res: Response<{ channel: ChannelSummary }>) => {
  const { kind } = req.params;
  if (!isKind(kind)) {
    sendError(res, 404, "Unknown notification service");
    return;
  }
  const body = parseBody(putBody, req, res);
  if (!body) return;
  const userId = authedUserId(req);
  const [existing] = await db.select().from(notificationChannels).where(own(userId, kind));
  const parsed = configSchemas[kind].safeParse(unmask(kind, body.config, existing?.config ?? null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    sendError(res, 400, `config.${issue?.path.join(".") ?? ""}: ${issue?.message ?? "invalid"}`);
    return;
  }
  const target = "server" in parsed.data ? parsed.data.server : "url" in parsed.data ? parsed.data.url : null;
  if (target && !(await outboundOk(target, res))) return;
  if (existing) {
    await db.update(notificationChannels).set({ enabled: body.enabled, config: parsed.data }).where(eq(notificationChannels.id, existing.id));
  } else {
    await db.insert(notificationChannels).values({ id: randomUUID(), userId, kind, enabled: body.enabled, config: parsed.data });
  }
  const [row] = await db.select().from(notificationChannels).where(own(userId, kind));
  if (!row) throw new Error(`Channel ${kind} missing after save`);
  res.json({ channel: summarize(row) });
});

notificationsRouter.delete("/:kind", async (req: Request<KindParams>, res: Response) => {
  const { kind } = req.params;
  if (!isKind(kind)) {
    sendError(res, 404, "Unknown notification service");
    return;
  }
  const [result] = await db.delete(notificationChannels).where(own(authedUserId(req), kind));
  if (result.affectedRows === 0) {
    sendError(res, 404, "Not set up");
    return;
  }
  res.status(204).end();
});

// Sends a test through the saved channel (enabled or not) and reports only
// whether it worked, with the service's status, never its response body.
notificationsRouter.post("/:kind/test", testSendLimiter);
notificationsRouter.post("/:kind/test", async (req: Request<KindParams>, res: Response) => {
  const { kind } = req.params;
  if (!isKind(kind)) {
    sendError(res, 404, "Unknown notification service");
    return;
  }
  const [row] = await db.select().from(notificationChannels).where(own(authedUserId(req), kind));
  if (!row) {
    sendError(res, 404, "Not set up");
    return;
  }
  try {
    await sendNotification(kind, row.config as NotificationConfigs[typeof kind], {
      title: "Test from Barista-Assistant",
      message: "Rate-later reminders will arrive like this.",
      url: null,
    });
  } catch (err) {
    sendError(res, 502, err instanceof NotificationError ? `The service ${err.message}` : "Sending failed");
    return;
  }
  res.status(204).end();
});
