// How far a grinder sits from its typical settings, learned from everyone's
// well-rated brews (docs/api/grinders.md §3b, "Calibration offset"). Positive
// is coarser. Worked out each time, never stored (GRINDER-DATA-29).
import { and, eq, isNotNull, lt, sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import { hasTurns, isOldSetting, type Dial } from "./grindDial.js";
import * as schema from "./schema.js";
import { brewers, brewLogs, recipes, recipeStyles, type Grinder, type GrinderTypicalSetting } from "./schema.js";
import { countsAsBrew } from "./statsRows.js";
import { typicalSettingFor } from "./typicalSettings.js";

type Row = Pick<GrinderTypicalSetting, "method" | "style">;
export interface LearnedOffset {
  offset: number | null; // the middle of the rows'; null until one has enough brews
  brews: number; // how many it was learned from
  rows: Array<Row & { offset: number; brews: number }>; // the typical settings that have one
}

const MIN_BREWS = 3;
const MIN_RATING = 4;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return (sorted[Math.ceil(half) - 1]! + sorted[Math.floor(half)]!) / 2;
}

// before: only brews before then (npm run eval rebuilds a past suggestion).
export async function learnedOffset(db: MySql2Database<typeof schema>, grinder: Dial & Pick<Grinder, "id" | "typicalSettings">, before?: Date): Promise<LearnedOffset> {
  const brews = await db
    .select({ method: brewers.kind, style: recipeStyles.brewsLike, setting: brewLogs.actualGrindSetting })
    .from(brewLogs)
    .leftJoin(recipes, eq(recipes.id, brewLogs.recipeId))
    // The brewer used; the recipe's now if that one was deleted.
    .innerJoin(brewers, eq(brewers.id, sql`COALESCE(${brewLogs.brewerId}, ${recipes.brewerId})`))
    .leftJoin(recipeStyles, eq(recipeStyles.id, brewLogs.styleId))
    .where(and(eq(brewLogs.grinderId, grinder.id), isNotNull(brewLogs.actualGrindSetting), eq(brewLogs.steeping, false), countsAsBrew, before && lt(brewLogs.timestamp, before), sql`COALESCE(${brewLogs.rating}, ${brewLogs.drinkRating}) >= ${MIN_RATING}`));

  const settings = new Map<GrinderTypicalSetting, number[]>();
  for (const { method, style, setting } of brews) {
    const row = typicalSettingFor(grinder, method, style);
    if (row && !isOldSetting(grinder, setting!)) settings.set(row, [...(settings.get(row) ?? []), setting!]);
  }
  // Whole clicks on a dial with turns, else to 0.01, as settings are stored.
  const unit = hasTurns(grinder) ? 1 : 100;
  const round = (n: number) => Math.round(n * unit) / unit;
  const rows = (grinder.typicalSettings ?? []).flatMap((row) => {
    const found = settings.get(row) ?? [];
    return found.length < MIN_BREWS ? [] : [{ method: row.method, style: row.style, offset: round(median(found) - (row.from + row.to) / 2), brews: found.length }];
  });
  return { offset: rows.length ? round(median(rows.map((r) => r.offset))) : null, brews: rows.reduce((sum, r) => sum + r.brews, 0), rows };
}

// What a typical setting's range is shifted by: the typed offset, else the
// row's own, else the middle of the others' (GRINDER-DATA-27, 28).
export function offsetFor(grinder: Pick<Grinder, "offsetMode" | "offsetValue">, learned: LearnedOffset, row: Row): number {
  if (grinder.offsetMode === "off") return 0;
  if (grinder.offsetMode === "typed") return grinder.offsetValue ?? 0;
  return learned.rows.find((r) => r.method === row.method && r.style === row.style)?.offset ?? learned.offset ?? 0;
}
