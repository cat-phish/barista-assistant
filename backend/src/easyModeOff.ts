// Scores from quick tastes, when Easy mode is turned off (docs/api/auth.md §1,
// "Turning Easy mode off"). The count and the conversion use the same conditions.
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { TasteAttribute } from "@barista/shared/experiments";
import type { QuickTaste } from "@barista/shared/quickTastes";
import { brewLogs, workspaceMembers } from "@barista/shared/schema";
import { WRITE_ROLES } from "./auth/roles.js";
import { db } from "./db.js";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const easyModeOffSchema = z.object({ convert: z.boolean() }).strict();

export interface QuickTasteCounts {
  brews: number; // the caller's brews with quick tastes
  wouldChange: number; // those the conversion would give a score
}

// EASY-MODE-38
const SCORES: Record<QuickTaste, readonly [TasteAttribute, number] | null> = {
  just_right: null,
  too_sour: ["acidity", 4],
  not_sour_enough: ["acidity", 2],
  too_bitter: ["bitterness", 4],
  not_bitter_enough: ["bitterness", 2],
  too_sweet: ["sweetness", 4],
  not_sweet_enough: ["sweetness", 2],
  too_weak: ["body", 2],
  too_strong: ["body", 4],
};
const FILLS = Object.entries(SCORES).flatMap(([taste, score]) =>
  score ? [{ set: { [score[0]]: score[1] }, blank: and(isNull(brewLogs[score[0]]), sql`JSON_CONTAINS(${brewLogs.quickTastes}, ${JSON.stringify(taste)})`) }] : [],
);

// Their own brews, in workspaces where they can still log (EASY-MODE-39).
const ownBrews = (tx: Tx | typeof db, userId: string) =>
  and(
    eq(brewLogs.userId, userId),
    inArray(
      brewLogs.workspaceId,
      tx.select({ id: workspaceMembers.workspaceId }).from(workspaceMembers).where(and(eq(workspaceMembers.userId, userId), inArray(workspaceMembers.role, [...WRITE_ROLES]))),
    ),
  );

export async function countQuickTastes(userId: string): Promise<QuickTasteCounts> {
  const [row] = await db
    .select({ brews: sql<number>`COUNT(*)`.mapWith(Number), wouldChange: sql<number>`COUNT(CASE WHEN ${or(...FILLS.map((f) => f.blank))} THEN 1 END)`.mapWith(Number) })
    .from(brewLogs)
    .where(and(ownBrews(db, userId), isNotNull(brewLogs.quickTastes)));
  return row!;
}

export async function convertQuickTastes(tx: Tx, userId: string): Promise<void> {
  for (const { set, blank } of FILLS) await tx.update(brewLogs).set(set).where(and(ownBrews(tx, userId), blank));
}
