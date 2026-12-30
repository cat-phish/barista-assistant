// How far a person usually moves a grinder's dial between brews, learned from
// their own brews (docs/specs/features/F-USUAL-GRIND.md, docs/api/grinders.md §3b).
import { and, asc, eq, lt, sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import { hasTurns, isOldSetting, type Dial } from "./grindDial.js";
import * as schema from "./schema.js";
import { beans, brewers, brewLogs, METHOD_KINDS, recipes, type Grinder, type MethodKind } from "./schema.js";
import { countsAsBrew } from "./statsRows.js";

export interface UsualMove {
  method: MethodKind;
  move: number; // clicks on a dial with turns
  changes: number; // how many it was learned from
}

const MIN_CHANGES = 5;

// In hundredths, which settings and steps are stored to, so no float error
// decides a rounding.
function middle(changes: number[], step: number): number {
  const sorted = [...changes].sort((a, b) => a - b);
  const half = sorted.length / 2;
  const median = (sorted[Math.ceil(half) - 1]! + sorted[Math.floor(half)]!) / 2;
  return Math.max(step, Math.round(median / step) * step);
}

// before: only brews before then.
export async function usualMoves(db: MySql2Database<typeof schema>, grinder: Dial & Pick<Grinder, "id" | "stepSize">, userId: string, before?: Date): Promise<UsualMove[]> {
  const rows = await db
    .select({ roaster: beans.roasterName, bean: beans.beanName, recipeId: recipes.id, method: brewers.kind, setting: brewLogs.actualGrindSetting })
    .from(brewLogs)
    .innerJoin(beans, eq(beans.id, brewLogs.beanId))
    .innerJoin(recipes, eq(recipes.id, brewLogs.recipeId))
    // The brewer used; the recipe's now if that one was deleted.
    .innerJoin(brewers, eq(brewers.id, sql`COALESCE(${brewLogs.brewerId}, ${recipes.brewerId})`))
    .where(and(eq(brewLogs.grinderId, grinder.id), eq(brewLogs.userId, userId), eq(brewLogs.steeping, false), countsAsBrew, before ? lt(brewLogs.timestamp, before) : undefined))
    .orderBy(asc(brewLogs.timestamp), asc(brewLogs.id));

  const last = new Map<string, number>(); // by coffee (any bag), recipe and method
  const changes: Record<MethodKind, number[]> = { filter: [], espresso: [], stovetop: [], other: [] };
  for (const r of rows) {
    if (r.setting === null || isOldSetting(grinder, r.setting)) continue;
    const key = JSON.stringify([r.roaster.trim().toLowerCase(), r.bean.trim().toLowerCase(), r.recipeId, r.method]);
    const setting = Math.round(r.setting * 100);
    const change = Math.abs(setting - (last.get(key) ?? setting));
    if (change) changes[r.method].push(change);
    last.set(key, setting);
  }
  const step = hasTurns(grinder) ? 100 : Math.round((grinder.stepSize ?? 0.01) * 100);
  return METHOD_KINDS.flatMap((method) => {
    const found = changes[method];
    return found.length < MIN_CHANGES ? [] : [{ method, move: middle(found, step) / 100, changes: found.length }];
  });
}
