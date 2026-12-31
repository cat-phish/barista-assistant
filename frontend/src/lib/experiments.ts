// Experiments (docs/api/experiments.md §6d): labels, the grind an option
// steps to, the order a blind tasting shows its cups in, and each option's
// results within one run. Unit-tested in experiments.test.ts.
import type { ExperimentBrew, ExperimentEvidence, ExperimentMode, ExperimentOption, ExperimentVariable, Grinder, TasteAttribute, TemperatureUnit } from '../api/types';
import { formatGrams, formatGrind, parseDecimal, parseGrind, type Parsed } from './format';
import { type Dial, hasTurns, MAX_CLICKS } from './grindDial';
import { formatTemp, parseTemp, tempText } from './units';

export const VARIABLE_LABELS: Record<ExperimentVariable, string> = {
  temperature: 'Water temperature',
  ratio: 'Ratio',
  grind: 'Grind',
  dose: 'Dose',
  waterProfile: 'Water',
  rest: 'Rest',
  recipe: 'Recipe',
  mixed: 'Mixed',
};
export const EVIDENCE_LABELS: Record<ExperimentEvidence, string> = {
  peerReviewed: 'Peer-reviewed',
  expert: 'Expert opinion',
  anecdotal: 'Anecdotal',
  openQuestion: 'Open question',
};
export const MODE_LABELS: Record<ExperimentMode, string> = { sideBySide: 'Side by side', spread: 'Spread out' };
export const TASTE_ATTRIBUTES: ReadonlyArray<{ key: TasteAttribute; label: string }> = [
  { key: 'sweetness', label: 'Sweetness' },
  { key: 'acidity', label: 'Acidity' },
  { key: 'body', label: 'Body' },
  { key: 'bitterness', label: 'Bitterness' },
  { key: 'clarity', label: 'Clarity' },
];
export const OPTION_KEYS = ['a', 'b', 'c', 'd'] as const;

// The option field each variable sets (@barista/shared/experiments VARIABLE_FIELD).
export const VARIABLE_FIELD: Record<Exclude<ExperimentVariable, 'mixed'>, keyof ExperimentOption> = {
  temperature: 'tempC',
  ratio: 'ratio',
  grind: 'grindSteps',
  dose: 'doseGrams',
  waterProfile: 'waterProfileId',
  rest: 'restDays',
  recipe: 'recipeId',
};
// Options that name a recipe or water profile, picked when a run starts.
export const picksPerRun = (v: ExperimentVariable) => v === 'recipe' || v === 'waterProfile';

// The grind an option's steps move to: the base setting plus steps of the
// grinder's usual adjustment (else its step size, else 1), in whole clicks on
// a dial with turns. Null when the base can't be read.
export function stepGrind(base: string, steps: number, grinder: (Pick<Grinder, 'usualAdjustment' | 'stepSize'> & Dial) | null): string | null {
  const parsed = parseGrind(base, grinder);
  if (!parsed.ok) return null;
  const step = grinder?.usualAdjustment ?? grinder?.stepSize ?? 1;
  const turns = !!grinder && hasTurns(grinder);
  const per = turns ? 1 : 100;
  const max = turns ? MAX_CLICKS : 9999.99;
  return formatGrind(Math.min(max, Math.max(0, Math.round((parsed.value + steps * step) * per) / per)), grinder);
}

// A blind tasting's order: shuffled, but the same every time for the same
// cups (so a reload doesn't reshuffle), seeded by the experiment.
export function blindOrder<T extends { id: string }>(seed: string, cups: readonly T[]): T[] {
  const hash = (s: string) => {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return h;
  };
  return [...cups].sort((a, b) => hash(seed + a.id) - hash(seed + b.id) || (a.id < b.id ? -1 : 1));
}

export interface OptionResult {
  option: ExperimentOption;
  brews: number;
  rating: number | null; // mean of the rated ones
  attributes: Record<TasteAttribute, number | null>; // means of the scored ones
  // What the cups were actually brewed at, means of the recorded ones.
  tempC: number | null;
  ratio: number | null; // water (espresso: yield) per gram
  timeSec: number | null;
  tds: number | null;
}
// A cup's ratio as brewed: water per gram, or yield per gram for espresso (no water).
export function cupRatio(b: Pick<ExperimentBrew, 'actualDoseGrams' | 'actualWaterGrams' | 'actualYieldGrams'>): number | null {
  const out = b.actualWaterGrams ?? b.actualYieldGrams;
  return out === null || b.actualDoseGrams <= 0 ? null : out / b.actualDoseGrams;
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((n, x) => n + x, 0) / xs.length : null);

// Each option's brews, mean rating and mean attributes, in option order.
export function optionResults(options: readonly ExperimentOption[], brews: readonly ExperimentBrew[]): OptionResult[] {
  return options.map((option) => {
    const mine = brews.filter((b) => b.experimentOption === option.key);
    const scored = (key: TasteAttribute) => mean(mine.flatMap((b) => (b[key] === null ? [] : [b[key]!])));
    return {
      option,
      brews: mine.length,
      rating: mean(mine.flatMap((b) => (b.rating === null ? [] : [b.rating]))),
      attributes: { sweetness: scored('sweetness'), acidity: scored('acidity'), body: scored('body'), bitterness: scored('bitterness'), clarity: scored('clarity') },
      tempC: mean(mine.flatMap((b) => (b.actualTempC === null ? [] : [b.actualTempC]))),
      ratio: mean(mine.flatMap((b) => { const r = cupRatio(b); return r === null ? [] : [r]; })),
      timeSec: mean(mine.map((b) => b.actualTimeSec)),
      tds: mean(mine.flatMap((b) => (b.tdsPercent === null ? [] : [b.tdsPercent]))),
    };
  });
}

// "Option B: 93 °C".
export const optionName = (o: Pick<ExperimentOption, 'key' | 'label'>) => `${o.key.toUpperCase()}: ${o.label}`;

// ---- The options form (templates and a run's start) -------------------------

export type NumberField = 'tempC' | 'ratio' | 'grindSteps' | 'doseGrams' | 'restDays';
export type OptionField = NumberField | 'recipeId' | 'waterProfileId';
// What a mixed option can change (a template never names a recipe or water).
export const NUMBER_FIELDS: ReadonlyArray<{ field: NumberField; label: string }> = [
  { field: 'tempC', label: 'Temperature' },
  { field: 'ratio', label: 'Ratio (1:x)' },
  { field: 'grindSteps', label: 'Grind steps' },
  { field: 'doseGrams', label: 'Dose (g)' },
  { field: 'restDays', label: 'Rest (days)' },
];
export interface OptionRow {
  label: string; // blank: made from the value
  field: OptionField | ''; // mixed only: what it changes
  value: string; // a number as typed (temperature in the person's unit), or a recipe or water id
}
const NUMBER_SET = new Set<string>(NUMBER_FIELDS.map((f) => f.field));
export const fieldOf = (variable: ExperimentVariable, row: Pick<OptionRow, 'field'>): OptionField | '' => (variable === 'mixed' ? row.field : VARIABLE_FIELD[variable] as OptionField);

export function optionRows(variable: ExperimentVariable, options: readonly ExperimentOption[], unit: TemperatureUnit): OptionRow[] {
  return options.map((o) => {
    const field = variable === 'mixed' ? (NUMBER_FIELDS.find((f) => o[f.field] !== undefined)?.field ?? '') : (VARIABLE_FIELD[variable] as OptionField);
    const raw = field ? o[field] : undefined;
    const value = raw === undefined ? '' : field === 'tempC' ? tempText(raw as number, unit) : String(raw);
    return { label: o.label, field, value };
  });
}

const steps = (n: number) => (n === 0 ? 'Base grind' : `${Math.abs(n) === 1 ? 'One step' : `${Math.abs(n)} steps`} ${n < 0 ? 'finer' : 'coarser'}`);
function parseNumber(field: NumberField, text: string, unit: TemperatureUnit): Parsed<number> {
  if (field === 'tempC') return parseTemp(text, unit);
  if (field === 'ratio') return parseDecimal(text, { scale: 1, min: 0, max: 100, exclusiveMin: true, exclusiveMax: true });
  if (field === 'doseGrams') return parseDecimal(text, { scale: 1, min: 0, max: 10000, exclusiveMin: true, exclusiveMax: true });
  if (field === 'restDays') return parseDecimal(text, { scale: 0, min: 0, max: 365 });
  const t = text.trim().replace('−', '-');
  if (!/^[-+]?\d+$/.test(t)) return { ok: false, error: 'A whole number, negative for finer' };
  const n = Number(t);
  return n < -10 || n > 10 ? { ok: false, error: 'From -10 to 10' } : { ok: true, value: n };
}
function autoLabel(field: NumberField, value: number, unit: TemperatureUnit): string {
  if (field === 'tempC') return formatTemp(value, unit);
  if (field === 'ratio') return `1:${formatGrams(value)}`;
  if (field === 'grindSteps') return steps(value);
  if (field === 'doseGrams') return `${formatGrams(value)} g`;
  return `~${value} days`;
}

// The rows as options, or each row's error. forRun: recipe and water options
// must name theirs (a template's never do). nameOf labels a recipe or water
// option left without one.
export function parseOptionRows(
  variable: ExperimentVariable,
  rows: readonly OptionRow[],
  unit: TemperatureUnit,
  forRun: boolean,
  nameOf: (id: string) => string | null = () => null,
): { errors: string[]; options: ExperimentOption[] | null } {
  const errors = rows.map(() => '');
  const options = rows.map((row, i): ExperimentOption => {
    const key = OPTION_KEYS[i] ?? '?';
    const field = fieldOf(variable, row);
    const label = row.label.trim();
    if (!field) {
      errors[i] = 'Pick what it changes';
      return { key, label };
    }
    if (!NUMBER_SET.has(field)) {
      const id = forRun ? row.value : '';
      if (forRun && !id) errors[i] = field === 'recipeId' ? 'Pick a recipe' : 'Pick a water profile';
      const name = label || (id ? (nameOf(id) ?? '') : '');
      if (!name) errors[i] ||= 'Give it a name';
      return { key, label: name.slice(0, 60), ...(id ? { [field]: id } : {}) };
    }
    const parsed = parseNumber(field as NumberField, row.value, unit);
    if (!parsed.ok) {
      errors[i] = parsed.error;
      return { key, label };
    }
    return { key, label: (label || autoLabel(field as NumberField, parsed.value, unit)).slice(0, 60), [field]: parsed.value };
  });
  if (rows.length < 2 || rows.length > OPTION_KEYS.length) return { errors: errors.map((e, i) => e || (i === 0 ? '2 to 4 options' : '')), options: null };
  const labels = options.map((o) => o.label.toLowerCase());
  labels.forEach((l, i) => {
    if (l && labels.indexOf(l) !== i) errors[i] ||= 'Same name as another option';
  });
  return { errors, options: errors.some(Boolean) ? null : options };
}

// ---- The baseline (what every cup holds steady) ------------------------------

export interface BaselineForm {
  temp: string; // in the person's unit
  ratio: string; // 1:x
  dose: string; // g
  grinderId: string;
  grind: string; // as the grinder's dial writes it
  waterProfileId: string;
}
export type BaselineField = keyof BaselineForm;
export const emptyBaseline = (): BaselineForm => ({ temp: '', ratio: '', dose: '', grinderId: '', grind: '', waterProfileId: '' });

// The baseline fields the options vary (they set those themselves); the base
// grind stays, as grind steps move from it.
export function variedBaseline(variable: ExperimentVariable, options: readonly Pick<OptionRow, 'field'>[]): Set<BaselineField> {
  const fields = new Set(options.map((o) => fieldOf(variable, o)));
  const varied = new Set<BaselineField>();
  if (fields.has('tempC')) varied.add('temp');
  if (fields.has('ratio')) varied.add('ratio');
  if (fields.has('doseGrams')) varied.add('dose');
  if (fields.has('waterProfileId')) varied.add('waterProfileId');
  return varied;
}
// Grind steps need a grinder and a base grind to move from.
export const needsGrind = (variable: ExperimentVariable, options: readonly Pick<OptionRow, 'field'>[]) => options.some((o) => fieldOf(variable, o) === 'grindSteps');

export function parseBaseline(
  f: BaselineForm,
  unit: TemperatureUnit,
  varied: ReadonlySet<BaselineField>,
  grindNeeded: boolean,
  dial: Dial | null, // the baseline grinder's
): { errors: Partial<Record<BaselineField, string>>; values: { grinderId: string | null; baseline: { tempC: number | null; ratio: number | null; doseGrams: number | null; grindSetting: number | null; waterProfileId: string | null } } | null } {
  const errors: Partial<Record<BaselineField, string>> = {};
  const num = (key: BaselineField, parse: (t: string) => Parsed<number>): number | null => {
    if (varied.has(key) || !f[key].trim()) return null;
    const p = parse(f[key]);
    if (!p.ok) errors[key] = p.error;
    return p.ok ? p.value : null;
  };
  const tempC = num('temp', (t) => parseTemp(t, unit));
  const ratio = num('ratio', (t) => parseDecimal(t, { scale: 1, min: 0, max: 100, exclusiveMin: true, exclusiveMax: true }));
  const doseGrams = num('dose', (t) => parseDecimal(t, { scale: 1, min: 0, max: 10000, exclusiveMin: true, exclusiveMax: true }));
  const grindSetting = num('grind', (t) => parseGrind(t, dial));
  if (grindNeeded && !f.grinderId) errors.grinderId = 'Pick the grinder the steps are on';
  if (grindNeeded && !f.grind.trim()) errors.grind ||= 'The grind the steps move from';
  if (Object.keys(errors).length) return { errors, values: null };
  return {
    errors,
    values: {
      grinderId: f.grinderId || null,
      baseline: { tempC, ratio, doseGrams, grindSetting, waterProfileId: varied.has('waterProfileId') ? null : f.waterProfileId || null },
    },
  };
}
