// A step temp written as an offset from the recipe's target (docs/api/recipes.md
// §5) needs that target, and can't have its fixed value too. Checked by the
// recipe routes and for a backup's or list's recipes (checkBackup).
interface StepTemps {
  targetTempC?: number | null;
  tempOffsetC?: number | null;
  kettleSetC?: number | null;
  kettleOffsetC?: number | null;
}
export const MAX_TEMP_OFFSET_C = 100;

// What's wrong with a step's offsets, or null.
export function stepOffsetError(step: StepTemps, recipeTempC: number | null): string | null {
  for (const [offset, fixed] of [["tempOffsetC", "targetTempC"], ["kettleOffsetC", "kettleSetC"]] as const) {
    const value = step[offset];
    if (value == null) continue;
    if (Math.abs(value) > MAX_TEMP_OFFSET_C) return `${offset} must be between -${MAX_TEMP_OFFSET_C} and ${MAX_TEMP_OFFSET_C}`;
    if (step[fixed] != null) return `${offset} can't be sent with ${fixed}: a step's temperature is fixed or follows the recipe's`;
    if (recipeTempC === null) return `${offset} needs the recipe's targetTempC`;
  }
  return null;
}
