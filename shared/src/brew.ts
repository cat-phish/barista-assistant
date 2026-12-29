// Figures worked out from a brew log, not stored (docs/api/brew-logs.md §6),
// shared by the backend (CSV export) and the worker (the AI's context). The
// frontend has the same rule in lib/extraction.ts.
import type { RecipeStyle } from "./schema.js";

// Styles where the grounds sit in the water: the liquid they keep is as strong
// as the cup, so extraction is worked out from the water, not the yield.
export const IMMERSION_STYLES: readonly RecipeStyle[] = ["immersion", "cold_brew", "rapid_cold", "ibrik"];

// The water a ratio counts: for a flash chilled brew (docs/api/recipes.md §5)
// the hot water plus the ice in the server. null without water (espresso).
export function ratioWater(water: number | null, ice: number | null): number | null {
  return water === null ? null : Math.round((water + (ice ?? 0)) * 100) / 100;
}

// Extraction yield, %: TDS × beverage ÷ dose, rounded to 0.1; null without a
// TDS reading or the beverage weight it needs, and for a brew made onto ice,
// which takes no TDS (docs/api/brew-logs.md §6).
export function extractionYield(brew: {
  tdsPercent: number | null;
  actualDoseGrams: number;
  actualWaterGrams: number | null;
  actualIceGrams: number | null;
  actualYieldGrams: number | null;
  brewsLike: RecipeStyle | null;
}): number | null {
  if (brew.tdsPercent === null || brew.actualIceGrams !== null || !(brew.actualDoseGrams > 0)) return null;
  const beverage = brew.brewsLike && IMMERSION_STYLES.includes(brew.brewsLike) ? brew.actualWaterGrams : brew.actualYieldGrams;
  return beverage === null ? null : Math.round(((brew.tdsPercent * beverage) / brew.actualDoseGrams) * 10) / 10;
}

// Step times with the batch (docs/api/recipes.md §5): a recipe with
// stepTimeScaling gives its steps with scalesWithBatch time ×
// factor^stepTimeScaling, to the second, where factor is the batch's water ÷
// the recipe's; the finish window moves by the time they gained or lost. The
// frontend has the same rule in lib/scale.ts. TIMED_WITH_BATCH: the step types
// that scale unless the recipe says otherwise.
export const TIMED_WITH_BATCH: readonly string[] = ["bloom", "pour", "wait", "press"];
export const scalesByDefault = (stepType: string): boolean => TIMED_WITH_BATCH.includes(stepType);
export function scaleStepTimes<S extends { scalesWithBatch: boolean; durationSec: number | null }>(
  steps: S[],
  factor: number,
  exponent: number | null,
): { steps: S[]; shiftSec: number } {
  if (exponent === null || !(factor > 0) || Math.abs(factor - 1) < 1e-9) return { steps, shiftSec: 0 };
  const k = factor ** exponent;
  let shiftSec = 0;
  const scaled = steps.map((s) => {
    if (s.durationSec === null || !s.scalesWithBatch) return s;
    const durationSec = Math.round(s.durationSec * k);
    shiftSec += durationSec - s.durationSec;
    return { ...s, durationSec };
  });
  return { steps: scaled, shiftSec };
}

// Pour temp only on step types that can pour (docs/api/recipes.md §5). The frontend has
// the same rule in lib/scale.ts.
const NO_POUR_TEMP: readonly string[] = ["prep", "swirl", "stir", "wait", "press", "soak"];
export const takesPourTemp = (stepType: string): boolean => !NO_POUR_TEMP.includes(stepType);
// A pour temp on another type (an older recipe, file or chat proposal) moves to
// an empty kettle setting. Espresso has none, so there it goes.
export function movePourTemp<S extends { stepType: string; targetTempC?: number | null; kettleSetC?: number | null }>(step: S, espresso: boolean): S {
  if (step.targetTempC == null || takesPourTemp(step.stepType)) return step;
  const moved = { ...step, targetTempC: null };
  return espresso || step.stepType === "soak" ? moved : { ...moved, kettleSetC: step.kettleSetC ?? step.targetTempC };
}

// Step temps with the brew's water temp (docs/api/recipes.md §5): moved by the
// same degrees, within 0-100; a step with none stays without. The frontend has
// the same rule in lib/scale.ts.
// The kettle setting (kettleSetC) moves with them.
export function shiftStepTemps<S extends { targetTempC: number | null; kettleSetC?: number | null }>(steps: S[], shiftC: number | null): S[] {
  if (!shiftC) return steps;
  const move = (c: number) => Math.min(100, Math.max(0, Math.round((c + shiftC) * 10) / 10));
  return steps.map((s) => {
    const kettle = s.kettleSetC ?? null;
    if (s.targetTempC === null && kettle === null) return s;
    const out = { ...s, targetTempC: s.targetTempC === null ? null : move(s.targetTempC) };
    return kettle === null ? out : { ...out, kettleSetC: move(kettle) };
  });
}

// A finish window moved by shiftSec, never below 0.
export function shiftWindow(min: number | null, max: number | null, shiftSec: number): { min: number | null; max: number | null } {
  if (min === null || max === null) return { min, max };
  return { min: Math.max(0, min + shiftSec), max: Math.max(0, max + shiftSec) };
}
