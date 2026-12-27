import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, users, workspaceMembers } from "@barista/shared/schema";
import { ACCOUNT_BACKED_UP, ACCOUNT_NOT_BACKED_UP, type AccountSettingKey } from "../src/accountBackup.js";
import { MEMBER_COLUMNS_BACKED_UP, MEMBER_COLUMNS_NOT_BACKED_UP } from "../src/backupMembers.js";
import { preferencesSchema } from "../src/validation.js";

// F-SETTINGS-BACKUP guard tests (docs/api/backup.md §2b "Not in a backup").
// Run without the database (the "guard" project in vitest.config.ts).
// The type checks below fail `npm run typecheck:tests` naming the missing key.
type Classified = keyof typeof ACCOUNT_BACKED_UP | (typeof ACCOUNT_NOT_BACKED_UP)[number];
const accountComplete: [Exclude<AccountSettingKey, Classified>] extends [never] ? true : Exclude<AccountSettingKey, Classified> = true;
type MemberColumn = keyof typeof workspaceMembers.$inferSelect;
type MemberClassified = (typeof MEMBER_COLUMNS_BACKED_UP)[number] | (typeof MEMBER_COLUMNS_NOT_BACKED_UP)[number];
const membersComplete: [Exclude<MemberColumn, MemberClassified>] extends [never] ? true : Exclude<MemberColumn, MemberClassified> = true;

function unclassified(keys: string[], backedUp: readonly string[], notBackedUp: readonly string[]): string[] {
  return keys.filter((k) => !backedUp.includes(k) && !notBackedUp.includes(k));
}
function inBoth(backedUp: readonly string[], notBackedUp: readonly string[]): string[] {
  return backedUp.filter((k) => notBackedUp.includes(k));
}

describe("every personal setting is backed up or left out on purpose", () => {
  const backedUp = Object.keys(ACCOUNT_BACKED_UP);

  it("SETTINGS-BACKUP-16: every users column is classified", () => {
    expect(accountComplete).toBe(true);
    const columns = Object.keys(getTableColumns(users)).map((c) => `users.${c}`);
    expect(unclassified(columns, backedUp, ACCOUNT_NOT_BACKED_UP)).toEqual([]);
    expect(inBoth(backedUp, ACCOUNT_NOT_BACKED_UP)).toEqual([]);
  });

  it("SETTINGS-BACKUP-16: every UserPreferences key is classified", () => {
    const keys = new Set([...Object.keys(DEFAULT_PREFERENCES), ...Object.keys(preferencesSchema.shape)]);
    expect(unclassified([...keys].map((k) => `preferences.${k}`), backedUp, ACCOUNT_NOT_BACKED_UP)).toEqual([]);
  });

  it("SETTINGS-BACKUP-16: the left-out users columns are the ones the spec names", () => {
    expect([...ACCOUNT_NOT_BACKED_UP].sort()).toEqual(
      ["id", "email", "name", "passwordHash", "sessionVersion", "isAdmin", "emailVerifiedAt", "createdAt", "songMime", "songBytes", "songName", "songUploadedAt", "chatAvatarUploadedAt"].map((c) => `users.${c}`).sort()
    );
    expect(ACCOUNT_BACKED_UP["users.research"]).toBe("both");
    expect(ACCOUNT_BACKED_UP["preferences.whatsNewSeen"]).toBe("account");
  });

  it("SETTINGS-BACKUP-17: every workspace_members column is classified", () => {
    expect(membersComplete).toBe(true);
    const columns = Object.keys(getTableColumns(workspaceMembers));
    expect(unclassified(columns, MEMBER_COLUMNS_BACKED_UP, MEMBER_COLUMNS_NOT_BACKED_UP)).toEqual([]);
    expect(inBoth(MEMBER_COLUMNS_BACKED_UP, MEMBER_COLUMNS_NOT_BACKED_UP)).toEqual([]);
    expect([...MEMBER_COLUMNS_NOT_BACKED_UP].sort()).toEqual(["chatEnabled", "role"]);
    expect(MEMBER_COLUMNS_BACKED_UP).toEqual(expect.arrayContaining(["insightCharts", "insightLayout"]));
  });
});
