// Recipe scaling and beverage-yield estimates (docs/roadmap.md, phase 1).
//
// Yield ≈ water − retention × dose, where retention is the water the spent
// grounds keep, in grams per gram of coffee. Published figures put it around
// 2–2.5 g/g for a drip cone; there is no measured light/dark split, so the
// per-roast numbers below are an assumption. A pressed brewer (OXO, AeroPress)
// squeezes most of it out and keeps about 1 g/g, so the brewer's own figure
// (typed, or learned from its brews) comes before them (brewRetention).
import type { RecipeStep, RoastLevel } from '../api/types';

export const ROAST_LEVELS: Record<RoastLevel, { label: string; retention: number }> = {
  light: { label: 'Light', retention: 2.0 },
  medium_light: { label: 'Medium-light', retention: 2.05 },
  medium: { label: 'Medium', retention: 2.1 },
  medium_dark: { label: 'Medium-dark', retention: 2.2 },
  dark: { label: 'Dark', retention: 2.3 },
};


// Retention outside this range is a typo or an unmeasured drip, not data.
// Pressed brews really do go below 1 g/g (an OXO's Soup: 0.99).
const PLAUSIBLE = { min: 0.5, max: 3.5 };

const round1 = (n: number) => Math.round(n * 10) / 10;

export function estimateYield(dose: number, water: number, retention: number): number {
  return Math.max(0, Math.round(water - retention * dose));
}

export function retentionOf(dose: number, water: number, yieldGrams: number): number | null {
  if (dose <= 0) return null;
  const r = (water - yieldGrams) / dose;
  return r >= PLAUSIBLE.min && r <= PLAUSIBLE.max ? r : null;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export type RetentionSource =
  | { kind: 'measured'; count: number } // your brews of this bean with this recipe
  | { kind: 'recipe'; roastLevel: RoastLevel } // the recipe's expected yield, adjusted for roast
  | BrewerRetentionSource
  | { kind: 'roast'; roastLevel: RoastLevel }; // the roast-level default
export type BrewerRetentionSource =
  | { kind: 'brewerTyped' } // typed on the brewer (docs/api/brewers.md §3)
  | { kind: 'brewer'; count: number }; // your brews with this brewer, any bean or recipe

export interface MeasuredBrew {
  actualDoseGrams: number;
  actualWaterGrams: number;
  actualIceGrams: number | null; // flash chilled: weighed in the yield, so counted with the water
  actualYieldGrams: number | null;
}

// The median retention of measured brews (plausible ones only), or null.
export function measuredRetention(brews: MeasuredBrew[]): { retention: number; count: number } | null {
  const rs = brews
    .map((b) => (b.actualYieldGrams === null ? null : retentionOf(b.actualDoseGrams, ratioWater(b.actualWaterGrams, b.actualIceGrams), b.actualYieldGrams)))
    .filter((r): r is number => r !== null);
  return rs.length ? { retention: median(rs), count: rs.length } : null;
}

// What a brewer's grounds keep: typed on the brewer, else learned from its
// measured brews; null when it has neither (the roast default applies).
export interface BrewerRetentionInput {
  typed: number | null;
  measured: MeasuredBrew[];
}
export function brewerRetention(brewer: BrewerRetentionInput | null): { retention: number; source: BrewerRetentionSource } | null {
  if (!brewer) return null;
  if (brewer.typed !== null) return { retention: brewer.typed, source: { kind: 'brewerTyped' } };
  const m = measuredRetention(brewer.measured);
  return m ? { retention: m.retention, source: { kind: 'brewer', count: m.count } } : null;
}

// Best retention estimate for brewing this bean with this recipe: your brews
// of both → the recipe's expected yield → the brewer's figure → the roast default.
// recipeRoastLevel: the roast the workspace's recipes are written for (its
// "Defaults" setting); also assumed for a bean with no roast level.
export function brewRetention(input: {
  roastLevel: RoastLevel | null;
  recipeRoastLevel: RoastLevel;
  recipe: { targetDoseGrams: number; targetWaterGrams: number; targetIceGrams: number | null; expectedYieldGrams: number | null } | null;
  measured: MeasuredBrew[];
  brewer?: BrewerRetentionInput | null;
}): { retention: number; source: RetentionSource } {
  const measured = measuredRetention(input.measured);
  if (measured) return { retention: measured.retention, source: { kind: 'measured', count: measured.count } };

  const roastLevel = input.roastLevel ?? input.recipeRoastLevel;
  const roast = ROAST_LEVELS[roastLevel].retention;
  const r = input.recipe;
  const recipeRetention = r && r.expectedYieldGrams !== null ? retentionOf(r.targetDoseGrams, ratioWater(r.targetWaterGrams, r.targetIceGrams), r.expectedYieldGrams) : null;
  if (recipeRetention !== null) {
    // The recipe's yield is for a recipeRoastLevel bean; shift it by the roast difference.
    return { retention: recipeRetention * (roast / ROAST_LEVELS[input.recipeRoastLevel].retention), source: { kind: 'recipe', roastLevel } };
  }
  // The brewer's figure as it is: the brewer matters more than the roast.
  const brewer = brewerRetention(input.brewer ?? null);
  if (brewer) return brewer;
  return { retention: roast, source: { kind: 'roast', roastLevel } };
}

// A saved yield that's clearly off from what the brews point to (more than
// 10% and at least 5 g), worth suggesting a change for; small gaps aren't.
export function yieldMismatch(saved: number, estimate: number): boolean {
  const gap = Math.abs(saved - estimate);
  return gap >= 5 && gap > 0.1 * Math.max(saved, estimate);
}

// yield (g) is espresso's shot weight; a filter batch's yield is typed as a
// volume (yieldOz / yieldMl, by preference).
export type ScaleField = 'dose' | 'water' | 'yield' | 'yieldOz' | 'yieldMl';

// US fluid ounce. Brewed coffee is close enough to 1 g/ml for a mug-fill estimate.
export const GRAMS_PER_FL_OZ = 29.5735;

export interface Batch {
  dose: number; // 0.1 g
  water: number; // whole grams once scaled; the hot water for flash chilled
  ice: number | null; // flash chilled: ice in the server, whole grams (null without)
  yield: number; // estimate, whole grams (weighed with the ice in)
  yieldOz: number; // estimate, 0.1 US fl oz
  yieldMl: number; // estimate, whole ml
  ratio: number; // (water + ice) / dose (the "15" in 1:15)
  factor: number; // water / recipe water: what pour targets are multiplied by
}

// The water a ratio counts: for flash chilled (docs/api/recipes.md §5) the
// hot water plus the ice, to 0.01 g (as ratioWater in @barista/shared/brew).
export function ratioWater(water: number, ice: number | null): number {
  return Math.round((water + (ice ?? 0)) * 100) / 100;
}

// The hot water's share of what the ratio counts (water + ice); 1 without ice.
export function waterShare(water: number, ice: number | null): number {
  return water > 0 ? water / (water + (ice ?? 0)) : 1;
}

// Scale a recipe from one entered value. `ratio` (water + ice per gram of
// coffee) defaults to the recipe's own; `share` (waterShare) to the recipe's
// split between hot water and ice (docs/api/recipes.md §5), which the ice
// keeps as the batch scales. Returns null if the values can't give a
// sensible batch.
export function scaleBatch(
  recipe: { targetDoseGrams: number; targetWaterGrams: number; targetIceGrams: number | null },
  lead: { field: ScaleField; value: number },
  retention: number,
  ratio?: number,
  share?: number,
): Batch | null {
  const { targetDoseGrams: d0, targetWaterGrams: w0 } = recipe;
  const recipeShare = waterShare(w0, recipe.targetIceGrams);
  const sh = share ?? recipeShare;
  const l0 = w0 / recipeShare; // the recipe's water + ice
  const recipeRatio = l0 / d0;
  const r = ratio ?? recipeRatio;
  if (!(lead.value > 0) || !(r > 0) || d0 <= 0 || w0 <= 0 || !(sh > 0 && sh <= 1)) return null;
  // Exact water + ice for the lead value: yield = liquid − retention × liquid / ratio.
  const keep = 1 - retention / r;
  let exactLiquid: number;
  if (lead.field === 'dose') exactLiquid = lead.value * r;
  else if (lead.field === 'water') exactLiquid = lead.value / sh;
  else {
    if (keep <= 0) return null;
    const yieldGrams = lead.field === 'yieldOz' ? lead.value * GRAMS_PER_FL_OZ : lead.value; // g ≈ ml
    exactLiquid = yieldGrams / keep;
  }
  // The recipe as written: keep its exact numbers (no rounding surprises).
  const unscaled = Math.abs(r - recipeRatio) < 1e-9 && Math.abs(sh - recipeShare) < 1e-9 && Math.abs(exactLiquid / l0 - 1) < 1e-9;
  const water = unscaled ? w0 : lead.field === 'water' ? lead.value : Math.round(exactLiquid * sh);
  // The ice is what's left of the liquid, so water + ice add up to it.
  const ice = sh === 1 ? null : unscaled ? recipe.targetIceGrams : Math.round(exactLiquid - water);
  const dose = unscaled ? d0 : lead.field === 'dose' ? lead.value : round1(exactLiquid / r);
  if (water <= 0 || dose <= 0) return null;
  const yieldGrams = estimateYield(dose, ratioWater(water, ice), retention);
  return { dose, water, ice, yield: yieldGrams, yieldOz: round1(yieldGrams / GRAMS_PER_FL_OZ), yieldMl: yieldGrams, ratio: r, factor: water / w0 };
}

// Typing the dose or the water (or an espresso shot weight) keeps the other
// amount where it is and changes the ratio instead (water or shot ÷ dose).
// keep is the amount held: the water when the dose is typed, else the dose.
// Null when there's nothing valid to hold yet.
export function linkRatio(field: 'dose' | 'water' | 'yield', typed: number, keep: number | null): number | null {
  if (!(typed > 0) || keep === null || !(keep > 0)) return null;
  return field === 'dose' ? keep / typed : typed / keep;
}

// The ratio box's text for a worked-out ratio: 0.1, trailing zeros dropped.
export function ratioText(ratio: number): string {
  return String(Math.round(ratio * 10) / 10);
}

// Espresso: dose and target shot weight at a ratio (shot ÷ dose, the "2" in
// 1:2), from either one. No water or retention: the shot weight is measured.
export interface Shot {
  dose: number; // 0.1 g
  yield: number; // 0.1 g
  ratio: number;
}

export function scaleShot(
  recipe: { targetDoseGrams: number; expectedYieldGrams: number },
  lead: { field: 'dose' | 'yield'; value: number },
  ratio?: number,
): Shot | null {
  const { targetDoseGrams: d0, expectedYieldGrams: y0 } = recipe;
  const recipeRatio = y0 / d0;
  const r = ratio ?? recipeRatio;
  if (!(lead.value > 0) || !(r > 0) || d0 <= 0 || y0 <= 0) return null;
  // The recipe as written keeps its exact numbers.
  const sameRatio = Math.abs(r - recipeRatio) < 1e-9;
  if (lead.field === 'dose') {
    const unscaled = sameRatio && Math.abs(lead.value - d0) < 1e-9;
    return { dose: lead.value, yield: unscaled ? y0 : round1(lead.value * r), ratio: r };
  }
  const unscaled = sameRatio && Math.abs(lead.value - y0) < 1e-9;
  return { dose: unscaled ? d0 : round1(lead.value / r), yield: lead.value, ratio: r };
}

// Pour targets follow the water; step times stay the same unless the recipe
// scales them (scaleStepTimes).
export function scaleSteps(steps: RecipeStep[], factor: number): RecipeStep[] {
  if (Math.abs(factor - 1) < 1e-9) return steps;
  return steps.map((s) => (s.targetWaterGrams === null ? s : { ...s, targetWaterGrams: Math.round(s.targetWaterGrams * factor) }));
}

// The brew page's scale slider: half to double the recipe's dose, at the
// ratio as it is. Typing an amount moves it too; past either end it stays
// there and the label says the real factor.
export const SCALE_SLIDER = { min: 0.5, max: 2, step: 0.05 } as const;
export function sliderPosition(dose: number | null, recipeDose: number): number {
  if (dose === null || !(dose > 0) || !(recipeDose > 0)) return 1;
  const stepped = Math.round(dose / recipeDose / SCALE_SLIDER.step) * SCALE_SLIDER.step;
  return Math.round(Math.min(SCALE_SLIDER.max, Math.max(SCALE_SLIDER.min, stepped)) * 100) / 100;
}
// The dose for a slider position, to 0.1 g.
export const sliderDose = (factor: number, recipeDose: number): number => round1(recipeDose * factor);
// "×1.5", "×0.75", "×1"
export const factorText = (dose: number, recipeDose: number): string => `×${Math.round((dose / recipeDose) * 100) / 100}`;

// Step times with the batch (docs/api/recipes.md §5), as in
// @barista/shared/brew: a recipe with stepTimeScaling gives its steps with
// scalesWithBatch time × factor^stepTimeScaling, to the second; the finish
// window moves by the time they gained or lost (shiftWindow). TIMED_WITH_BATCH:
// the step types that scale unless the recipe says otherwise.
export const TIMED_WITH_BATCH: readonly string[] = ['bloom', 'pour', 'wait', 'press'];
export const scalesByDefault = (stepType: string): boolean => TIMED_WITH_BATCH.includes(stepType);
export const STEP_TIME_SCALING = { scale: 2, min: 0, max: 1, exclusiveMin: true } as const;
export const DEFAULT_STEP_TIME_SCALING = 0.5;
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
// Pour temp only on step types that can pour (docs/api/recipes.md §5), as in
// @barista/shared/brew.
const NO_POUR_TEMP: readonly string[] = ['prep', 'swirl', 'stir', 'wait', 'press', 'soak'];
export const takesPourTemp = (stepType: string): boolean => !NO_POUR_TEMP.includes(stepType);
// A pour temp on another type (an older recipe, file or chat proposal) moves to
// an empty kettle setting. Espresso has none, so there it goes.
export function movePourTemp<S extends { stepType: string; targetTempC?: number | null; kettleSetC?: number | null }>(step: S, espresso: boolean): S {
  if (step.targetTempC == null || takesPourTemp(step.stepType)) return step;
  const moved = { ...step, targetTempC: null };
  return espresso || step.stepType === 'soak' ? moved : { ...moved, kettleSetC: step.kettleSetC ?? step.targetTempC };
}

// Step temps written as an offset from the recipe's target (docs/api/recipes.md
// §5) as real ones, for this water temp, as in @barista/shared/brew: to 0.1,
// within 0-100. Fixed ones stay.
interface StepTemps {
  targetTempC: number | null;
  tempOffsetC?: number | null;
  kettleSetC?: number | null;
  kettleOffsetC?: number | null;
}
const withinTemps = (c: number): number => Math.min(100, Math.max(0, round1(c)));
export const followsTarget = (s: Pick<StepTemps, 'tempOffsetC' | 'kettleOffsetC'>): boolean => s.tempOffsetC != null || s.kettleOffsetC != null;
export function resolveStepTemps<S extends StepTemps>(steps: S[], waterTempC: number | null): S[] {
  if (waterTempC === null || !steps.some(followsTarget)) return steps;
  return steps.map((s) => ({
    ...s,
    ...(s.tempOffsetC == null ? {} : { targetTempC: withinTemps(waterTempC + s.tempOffsetC) }),
    ...(s.kettleOffsetC == null ? {} : { kettleSetC: withinTemps(waterTempC + s.kettleOffsetC) }),
  }));
}
// A finish window moved by shiftSec, never below 0.
export function shiftWindow(min: number | null, max: number | null, shiftSec: number): { min: number | null; max: number | null } {
  if (min === null || max === null) return { min, max };
  return { min: Math.max(0, min + shiftSec), max: Math.max(0, max + shiftSec) };
}
// One step's time at a batch factor, for the recipe form's hint.
export const scaledTime = (sec: number, factor: number, exponent: number): number => Math.round(sec * factor ** exponent);
