import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { AiPrompt } from "@barista/shared/aiPrompt";
import { MAX_PREFERENCE_TEXT, MAX_PREFERENCES, MAX_PROPOSALS, PREFERENCE_APPLY, PREFERENCE_CHANGES, PREFERENCE_LEARN, type AiPreferences } from "@barista/shared/aiPreferences";
import type { UserResearch } from "@barista/shared/researchSettings";
import { migratePreferences, NOTIFICATION_KINDS, notificationChannels, SECRET_FIELDS, users, type NotificationKind, type User, type UserPreferences } from "@barista/shared/schema";
import { ownChatLimitsSchema } from "./chatData.js";
import { db } from "./db.js";
import { storedPersonResearchSchema } from "./research.js";
import { promptSchema } from "./aiPromptSchema.js";
import { checkImportedChannels, type ImportedChannel } from "./notificationChannels.js";
import { getChatLimits } from "./serverSettings.js";
import { preferencesObject } from "./validation.js";

// Where each of a person's own settings is backed up (F-SETTINGS-BACKUP,
// docs/api/backup.md §2b "Not in a backup"): the account file (Settings →
// Account export, docs/api/auth.md §1), the workspace backup's `members`
// block, or both. settings-backup-guard.test.ts fails until every `users`
// column and every UserPreferences key is in ACCOUNT_BACKED_UP or
// ACCOUNT_NOT_BACKED_UP, as NOT_BACKED_UP does for tables.
export type BackedUpIn = "account" | "workspace" | "both";
export type AccountSettingKey = `users.${keyof typeof users.$inferSelect}` | `preferences.${keyof UserPreferences}`;

// Every preference goes in the account file's `preferences` section, which
// is `users.preferences` as a whole.
export const ACCOUNT_BACKED_UP = {
  "users.preferences": "account",
  "users.aiPrompt": "account",
  "users.aiPreferences": "account",
  // Shapes the workspace's analyses, so a workspace restore keeps it too.
  "users.research": "both",
  "users.chatLimits": "account",
  "preferences.volumeUnit": "account",
  "preferences.showBothVolumes": "account",
  "preferences.altitudeUnit": "account",
  "preferences.temperatureUnit": "account",
  "preferences.theme": "account",
  "preferences.rateReminders": "account",
  "preferences.rateReminderMinutes": "account",
  "preferences.rateLaterDefault": "account",
  "preferences.repeatKeeps": "account",
  "preferences.repeatButtonsBy": "account",
  "preferences.rememberSetup": "account",
  "preferences.startDelays": "account",
  "preferences.nudgeButtons": "account",
  "preferences.quickEntry": "account",
  "preferences.steepReminders": "account",
  "preferences.restReminders": "account",
  "preferences.restReminderRepeatDays": "account",
  "preferences.restingInBrewPickerDefault": "account",
  "preferences.greenStockAlerts": "account",
  "preferences.showGreenStock": "account",
  "preferences.weekStartsOn": "account",
  "preferences.recapBanners": "account",
  "preferences.recapBannerDays": "account",
  "preferences.recapPushes": "account",
  "preferences.recapNotifyTime": "account",
  "preferences.timeZone": "account",
  "preferences.recapAutoSummaries": "account",
  "preferences.recapSeen": "account",
  "preferences.yearMusic": "account",
  "preferences.learnAboutMe": "account",
  "preferences.chatName": "account",
  "preferences.whatsNewSeen": "account",
} as const satisfies Partial<Record<AccountSettingKey, BackedUpIn>>;

// Left out on purpose (SETTINGS-BACKUP-16): who the person is and how they
// sign in, set when they register or by the server; the year song and chat
// avatar are binary files, re-uploaded by hand.
export const ACCOUNT_NOT_BACKED_UP = [
  "users.id",
  "users.email",
  "users.name",
  "users.passwordHash",
  "users.sessionVersion",
  "users.isAdmin",
  "users.emailVerifiedAt",
  "users.createdAt",
  "users.songMime",
  "users.songBytes",
  "users.songName",
  "users.songUploadedAt",
  "users.chatAvatarUploadedAt",
] as const satisfies readonly AccountSettingKey[];

// The account file (docs/api/auth.md §1 "Account settings"): the signed-in
// person's own settings, every channel secret blank (SETTINGS-BACKUP-8, -9).
export const ACCOUNT_FORMAT = "barista-account";
export const ACCOUNT_VERSION = 1;
export const ACCOUNT_SECTIONS = ["preferences", "aiPrompt", "aiPreferences", "research", "chatLimits", "notificationChannels"] as const;
export type AccountSection = (typeof ACCOUNT_SECTIONS)[number];

export interface AccountFile {
  format: typeof ACCOUNT_FORMAT;
  version: number;
  exportedAt: string;
  preferences: Partial<UserPreferences>;
  aiPrompt: AiPrompt | null;
  aiPreferences: AiPreferences | null;
  research: UserResearch | null;
  chatLimits: User["chatLimits"];
  notificationChannels: Array<{ kind: NotificationKind; enabled: boolean; config: Record<string, string | null> }>;
}

export async function buildAccountFile(userId: string): Promise<AccountFile | null> {
  const [row] = await db.select({ preferences: users.preferences, aiPrompt: users.aiPrompt, aiPreferences: users.aiPreferences, research: users.research, chatLimits: users.chatLimits }).from(users).where(eq(users.id, userId));
  if (!row) return null;
  const channels = await db.select().from(notificationChannels).where(eq(notificationChannels.userId, userId));
  channels.sort((a, b) => NOTIFICATION_KINDS.indexOf(a.kind) - NOTIFICATION_KINDS.indexOf(b.kind));
  return {
    format: ACCOUNT_FORMAT,
    version: ACCOUNT_VERSION,
    exportedAt: new Date().toISOString(),
    preferences: migratePreferences(row.preferences ?? null),
    aiPrompt: row.aiPrompt,
    aiPreferences: row.aiPreferences,
    research: row.research,
    chatLimits: row.chatLimits,
    notificationChannels: channels.map((c) => {
      const config = { ...(c.config as Record<string, string | null>) };
      for (const key of SECRET_FIELDS[c.kind] as readonly string[]) if (config[key]) config[key] = ""; // an unset optional one (ntfy token) stays null
      return { kind: c.kind, enabled: c.enabled, config };
    }),
  };
}

// The stored shape of learned preferences (shared/src/aiPreferences.ts), with
// the learning job's own limits (worker/src/llm.ts): the worker reads
// `through` with new Date(), so a bad time there would stop learning.
const isoTime = z.iso.datetime();
const basis = z.number().int().min(0).max(999);
const uniqueIds = (l: ReadonlyArray<{ id: string }>) => new Set(l.map((x) => x.id)).size === l.length;
const aiPreferencesSchema = z
  .object({
    learn: z.enum(PREFERENCE_LEARN),
    apply: z.enum(PREFERENCE_APPLY),
    items: z
      .array(z.object({ id: z.string().min(1).max(36), text: z.string().trim().min(1).max(MAX_PREFERENCE_TEXT), basis, source: z.enum(["ai", "person"]), updatedAt: isoTime }).strict())
      .max(MAX_PREFERENCES)
      .refine(uniqueIds, "duplicate ids"),
    proposals: z
      .array(z.object({ id: z.string().min(1).max(36), change: z.enum(PREFERENCE_CHANGES), targetId: z.string().max(36).nullable(), text: z.string().max(MAX_PREFERENCE_TEXT).nullable(), basis, why: z.string().max(200), createdAt: isoTime }).strict())
      .max(MAX_PROPOSALS)
      .refine(uniqueIds, "duplicate ids"),
    through: z.record(z.string().max(36), isoTime).refine((t) => Object.keys(t).length <= 500, "too many workspaces"),
    usage: z.object({ runs: z.number().int().min(0), promptTokens: z.number().int().min(0), completionTokens: z.number().int().min(0) }).strict(),
  })
  .strict();

const fileHead = z.object({ format: z.string(), version: z.number().int().min(1) }).loose();
export const importBodySchema = z
  .object({
    file: z.record(z.string(), z.unknown()),
    sections: z.array(z.enum(ACCOUNT_SECTIONS)).min(1).refine((s) => new Set(s).size === s.length, "each once"),
  })
  .strict();

type Checked = { ok: true; write: Partial<Pick<User, "preferences" | "aiPrompt" | "aiPreferences" | "research" | "chatLimits">>; channels: ImportedChannel[] | null } | { ok: false; error: string };

function issueAt(at: string, error: z.ZodError): string {
  const issue = error.issues[0];
  const path = (issue?.path ?? []).map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("");
  return `${at}${path}: ${issue?.message ?? "not valid"}`;
}

// Every ticked section checked before anything is written (SETTINGS-BACKUP-13
// to -15), with the first problem in the backup's style (`account.<path>: why`).
export async function checkAccountFile(file: Record<string, unknown>, sections: readonly AccountSection[]): Promise<Checked> {
  const head = fileHead.safeParse(file);
  if (!head.success || head.data.format !== ACCOUNT_FORMAT) return { ok: false, error: "account.format: not an account settings file" };
  if (head.data.version > ACCOUNT_VERSION) return { ok: false, error: "account.version: made by a newer version of the app; update this server first" };
  const missing = sections.find((s) => !(s in file));
  if (missing) return { ok: false, error: `account.${missing}: not in the file` };

  const write: Extract<Checked, { ok: true }>["write"] = {};
  const check = <T extends z.ZodType>(section: AccountSection, schema: T): { ok: true; data: z.infer<T> } | { ok: false; error: string } => {
    const r = schema.safeParse(file[section]);
    return r.success ? { ok: true, data: r.data } : { ok: false, error: issueAt(`account.${section}`, r.error) };
  };

  if (sections.includes("preferences")) {
    const raw = check("preferences", z.record(z.string(), z.unknown()).nullable());
    if (!raw.ok) return raw;
    // Old recap keys are upgraded first, so they're not unknown (SETTINGS-BACKUP-14).
    const prefs = preferencesObject.nullable().safeParse(raw.data && migratePreferences(raw.data as Partial<UserPreferences>));
    if (!prefs.success) return { ok: false, error: issueAt("account.preferences", prefs.error) };
    write.preferences = prefs.data && Object.keys(prefs.data).length ? prefs.data : null;
  }
  if (sections.includes("aiPrompt")) {
    const v = check("aiPrompt", promptSchema.nullable());
    if (!v.ok) return v;
    write.aiPrompt = v.data;
  }
  if (sections.includes("aiPreferences")) {
    const v = check("aiPreferences", aiPreferencesSchema.nullable());
    if (!v.ok) return v;
    write.aiPreferences = v.data;
  }
  if (sections.includes("research")) {
    const v = check("research", storedPersonResearchSchema.nullable());
    if (!v.ok) return v;
    write.research = v.data;
  }
  if (sections.includes("chatLimits")) {
    const v = check("chatLimits", ownChatLimitsSchema.nullable());
    if (!v.ok) return v;
    const limits = v.data;
    if (limits) {
      const server = await getChatLimits();
      const over = (own: number | null, max: number | null) => max !== null && own !== null && own > max;
      if (over(limits.maxBytes, server.maxBytes) || over(limits.maxDays, server.maxDays)) return { ok: false, error: "account.chatLimits: more than this server allows" };
    }
    write.chatLimits = limits && { maxBytes: limits.maxBytes, maxDays: limits.maxDays, periodMaxBrews: limits.periodMaxBrews ?? null };
  }
  let channels: ImportedChannel[] | null = null;
  if (sections.includes("notificationChannels")) {
    const c = await checkImportedChannels(file.notificationChannels);
    if (!c.ok) return c;
    channels = c.channels;
  }
  return { ok: true, write, channels };
}

// Writes a checked file in one transaction (SETTINGS-BACKUP-15). Imported
// channels replace the same kind, disabled; other kinds stay (SETTINGS-BACKUP-12).
export async function applyAccountFile(userId: string, checked: Extract<Checked, { ok: true }>): Promise<void> {
  await db.transaction(async (tx) => {
    if (Object.keys(checked.write).length) await tx.update(users).set(checked.write).where(eq(users.id, userId));
    for (const { kind, config } of checked.channels ?? []) {
      await tx
        .insert(notificationChannels)
        .values({ id: randomUUID(), userId, kind, enabled: false, config })
        .onDuplicateKeyUpdate({ set: { enabled: false, config } });
    }
  });
}
