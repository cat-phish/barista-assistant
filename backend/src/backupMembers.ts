// A workspace backup's `members` block (F-SETTINGS-BACKUP, docs/api/backup.md
// §2b): each member's own Insights charts, layout and research, keyed by email.
import type { UserResearch } from "@barista/shared/researchSettings";
import type { InsightChart, InsightLayout, workspaceMembers } from "@barista/shared/schema";
import { insightChartsSchema, insightLayoutSchema } from "./insightCharts.js";
import { storedPersonResearchSchema } from "./research.js";

// workspace_members columns (SETTINGS-BACKUP-17): settings-backup-guard.test.ts
// fails until each is in one list. Backed up: the member's own items go in
// the backup's `members` block, keyed by email (userId); workspaceId is the
// backup itself. Left out: membership is about people (docs/api/backup.md
// §2b); a restore as a new workspace makes the restorer its owner.
type MemberColumn = keyof typeof workspaceMembers.$inferSelect;
export const MEMBER_COLUMNS_BACKED_UP = ["userId", "workspaceId", "insightCharts", "insightLayout"] as const satisfies readonly MemberColumn[];
export const MEMBER_COLUMNS_NOT_BACKED_UP = ["role", "chatEnabled"] as const satisfies readonly MemberColumn[];

// null = none (charts, research) or every tab as built (layout).
export interface BackupMember {
  email: string;
  insightCharts: InsightChart[] | null;
  insightLayout: InsightLayout | null;
  research: UserResearch | null;
}

// A members entry's own items, checked as their routes check them
// (docs/api/stats.md §11b, research.md §1f).
const MEMBER_JSON = {
  insightCharts: insightChartsSchema.nullable(),
  insightLayout: insightLayoutSchema.nullable(),
  research: storedPersonResearchSchema.nullable(),
};
const MEMBER_FIELDS = ["email", ...Object.keys(MEMBER_JSON)];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// The file's members block checked, or the first problem.
export function checkMembers(value: unknown): { ok: true; members: BackupMember[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: "backup.members: must be a list" };
  const members: BackupMember[] = [];
  for (const [i, raw] of (value as unknown[]).entries()) {
    const at = `backup.members[${i}]`;
    if (!isObject(raw)) return { ok: false, error: `${at}: must be an object` };
    const unknownKey = Object.keys(raw).find((k) => !MEMBER_FIELDS.includes(k));
    if (unknownKey) return { ok: false, error: `${at}.${unknownKey}: not a field a backup has` };
    if (typeof raw.email !== "string" || raw.email.length > 255) return { ok: false, error: `${at}.email: not valid` };
    const entry: Record<string, unknown> = { email: raw.email };
    for (const [key, schema] of Object.entries(MEMBER_JSON)) {
      const parsed = schema.safeParse(raw[key] ?? null);
      if (!parsed.success) return { ok: false, error: `${at}.${key}: not valid` };
      entry[key] = parsed.data;
    }
    members.push(entry as unknown as BackupMember);
  }
  return { ok: true, members };
}

// The restorer's own charts and layout for their new membership. An Explore
// chart names a grinder by id: it moves to the restored grinder's new id (one
// no longer in the file keeps its old id and shows as removed).
export function restoredMember(mine: BackupMember | undefined, grinderIds: ReadonlyMap<string, string>): { insightCharts: InsightChart[] | null; insightLayout: InsightLayout | null } {
  const insightCharts = mine?.insightCharts?.map((c) => (c.kind === "explore" && c.grinder ? { ...c, grinder: grinderIds.get(c.grinder) ?? c.grinder } : c)) ?? null;
  return { insightCharts, insightLayout: mine?.insightLayout ?? null };
}
