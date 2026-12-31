import type { UserPreferences, users } from "@barista/shared/schema";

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
  "preferences.easyMode": "account",
  "preferences.easyEspressoBy": "account",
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
