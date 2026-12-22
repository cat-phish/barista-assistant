// A person's notification channels outside the routes (docs/api/notifications.md
// §1b): the config each kind saves, how one is shown with its secrets masked,
// and the channels an account settings file brings (accountSettings.ts).
import { z } from "zod";
import { assertOutboundAllowed, OutboundBlockedError } from "@barista/shared/outbound";
import { NOTIFICATION_KINDS, SECRET_FIELDS, type NotificationConfig, type NotificationConfigs, type NotificationKind, type notificationChannels } from "@barista/shared/schema";

export interface ChannelSummary {
  kind: NotificationKind;
  enabled: boolean;
  config: Record<string, string | null>; // secrets masked
  createdAt: Date;
}

export const MASK = "••••";
export function mask(value: string): string {
  return value.length > 8 ? `${MASK}${value.slice(-4)}` : MASK;
}

const url = z.url({ protocol: /^https?$/ }).max(500);
const text = (max: number) => z.string().trim().min(1).max(max);
const ntfyServer = url.default("https://ntfy.sh");
const ntfyTopic = z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/, "letters, numbers, - and _ only, up to 64");
const chatId = text(100);
export const configSchemas: { [K in NotificationKind]: z.ZodType<NotificationConfigs[K]> } = {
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
  ntfy: z.object({ server: ntfyServer, topic: ntfyTopic, token: z.union([blank, z.null()]) }).strict(), // "" was set (re-enter it), null never was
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

export function summarize(row: typeof notificationChannels.$inferSelect): ChannelSummary {
  const secrets = SECRET_FIELDS[row.kind] as readonly string[];
  const config: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(row.config as Record<string, string | null>)) {
    config[key] = value && secrets.includes(key) ? mask(value) : value; // a blank one (imported) stays blank
  }
  return { kind: row.kind, enabled: row.enabled, config, createdAt: row.createdAt };
}
