// The usual grind range for a recipe never brewed on its grinder
// (docs/api/llm-contract.md §9b, docs/api/grinders.md §3b "Typical settings").
import { learnedOffset, offsetFor } from "@barista/shared/calibrationOffset";
import { hasTurns, MAX_CLICKS } from "@barista/shared/grindDial";
import { grinders, type MethodKind, type RecipeStyle } from "@barista/shared/schema";
import { typicalSettingFor } from "@barista/shared/typicalSettings";
import { eq } from "drizzle-orm";
import { db } from "./db.js";
import { usableRange } from "./equipment.js";

export interface TypicalGrind {
  from: number;
  to: number;
}

// Shifted by the calibration offset and kept on the dial (GRINDER-DATA-22);
// null without a row for the method, or when none of the range is on the dial.
export async function typicalGrindFor(grinderId: string, method: MethodKind, style: RecipeStyle | null, before?: Date): Promise<TypicalGrind | null> {
  const [grinder] = await db.select().from(grinders).where(eq(grinders.id, grinderId));
  const row = grinder && typicalSettingFor(grinder, method, style);
  if (!row) return null;
  const offset = offsetFor(grinder, await learnedOffset(db, grinder, before), row);
  const { settingMin, settingMax } = usableRange(grinder);
  const shifted = (setting: number) => Math.round((setting + offset) * 100) / 100;
  const from = Math.max(shifted(row.from), settingMin ?? 0);
  const to = Math.min(shifted(row.to), settingMax ?? (hasTurns(grinder) ? MAX_CLICKS : Infinity));
  return from <= to ? { from, to } : null;
}
