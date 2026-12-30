// Labels and one-line summaries for equipment (docs/api/README.md §3, §3b).
import type { BrewerInput } from '../api/brewers';
import type { Brewer, BurrType, Grinder, GrinderAdjustment, GrinderDetails, GrinderPower, GrinderStartingPoint, GrinderTypicalSetting, MachineCapabilities, MethodKind, OffsetMode, Preinfusion, ProfileControl, RecipeStyle, StartTrigger } from '../api/types';
import { type DialForm, type DialFormErrors, dialForm, parseDial } from './dialForm';
import { formatGrams, formatGrind, formatSigned, type Parsed, parseDecimal, parseGrind, parseSigned } from './format';
import { parseFinishOffset } from './finishOffset';
import { hasTurns, MAX_CLICKS } from './grindDial';

// The brew method (docs/api/brewers.md §3): how brewers are grouped, and it
// decides recipe fields, steps, the timer, and which drinks a brewer can make.
// In display order (the brew page lists methods this way).
export const METHOD_KINDS: Record<MethodKind, { label: string; hint: string }> = {
  filter: { label: 'Filter', hint: 'Dose and water: pour over, immersion, hybrid, cold brew (V60, French press, AeroPress, OXO Rapid Brewer)' },
  espresso: { label: 'Espresso', hint: 'Dose and shot weight instead of water, with the shot timer' },
  stovetop: { label: 'Stovetop', hint: 'Dose and water, on the stove: moka pot, ibrik' },
  other: { label: 'Other', hint: 'Dose and water, for anything else (a siphon, say)' },
};
export const METHOD_ORDER = Object.keys(METHOD_KINDS) as MethodKind[];
// The built-in recipe styles' names, and which ones each method has: what a
// custom style can "brew like" (docs/api/recipe-styles.md §5e). The
// workspace's own list (renamed, hidden, custom) comes from the API.
export const RECIPE_STYLES: Record<RecipeStyle, string> = {
  pour_over: 'Pour over',
  immersion: 'Immersion',
  hybrid: 'Hybrid',
  cold_brew: 'Cold brew',
  rapid_cold: 'Rapid cold brew',
  kyoto_drip: 'Kyoto drip',
  standard: 'Standard',
  soup: 'Soup',
  moka: 'Moka',
  ibrik: 'Ibrik',
  other: 'Other',
};
export const STYLES_BY_KIND: Record<MethodKind, RecipeStyle[]> = {
  filter: ['pour_over', 'immersion', 'hybrid', 'cold_brew', 'rapid_cold', 'kyoto_drip', 'other'],
  espresso: ['standard', 'soup', 'other'],
  stovetop: ['moka', 'ibrik', 'other'],
  other: ['other'],
};

export const GRINDER_ADJUSTMENTS: Record<GrinderAdjustment, string> = { stepped: 'Stepped (clicks)', stepless: 'Stepless' };
export const BURR_TYPES: Record<BurrType, string> = { conical: 'Conical', flat: 'Flat' };
export const GRINDER_POWER: Record<GrinderPower, string> = { manual: 'Hand grinder', electric: 'Electric' };

export const PREINFUSION_MODES: Record<Preinfusion, { label: string; hint: string }> = {
  none: { label: 'None', hint: 'Full pressure from the start' },
  automatic: { label: 'Automatic', hint: 'The machine pre-infuses on its own' },
  manual: { label: 'Manual', hint: 'You control it: paddle, lever or button' },
};
export const PROFILE_CONTROLS: Record<ProfileControl, { label: string; hint: string }> = {
  none: { label: 'None', hint: 'Fixed by the machine' },
  manual: { label: 'Manual', hint: 'By hand while pulling: paddle, lever, needle valve' },
  programmable: { label: 'Programmable', hint: 'Saved profiles' },
};

// "0–40", or in the dial's style "1.0.0–2.9.0"; null when not set.
function rangeLabel(g: Grinder): string | null {
  return g.settingMin !== null && g.settingMax !== null ? `${formatGrind(g.settingMin, g)}–${formatGrind(g.settingMax, g)}` : null;
}

// "Stepped · 0–40, 1 per step, usually 2 · Conical 39 mm · Hand grinder"
export function grinderSummary(g: Grinder): string {
  const parts: string[] = [];
  if (g.adjustment) parts.push(g.adjustment === 'stepped' ? 'Stepped' : 'Stepless');
  const dial = [
    rangeLabel(g) ?? '',
    g.stepSize !== null ? `${formatGrams(g.stepSize)} per step` : '',
    g.usualAdjustment !== null ? `usually ${formatGrams(g.usualAdjustment)}${hasTurns(g) ? ` click${g.usualAdjustment === 1 ? '' : 's'}` : ''}` : '',
  ].filter(Boolean);
  if (dial.length) parts.push(dial.join(', '));
  if (g.burrType || g.burrSizeMm !== null) parts.push([g.burrType ? BURR_TYPES[g.burrType] : 'Burrs', g.burrSizeMm !== null ? `${g.burrSizeMm} mm` : ''].filter(Boolean).join(' '));
  if (g.power) parts.push(GRINDER_POWER[g.power]);
  if (g.variableSpeed) parts.push(g.rpmMin !== null && g.rpmMax !== null ? `Variable speed ${g.rpmMin}–${g.rpmMax} RPM` : 'Variable speed');
  if (g.unavailableMethods?.length) parts.push(`Not for ${g.unavailableMethods.map((k) => METHOD_KINDS[k].label.toLowerCase()).join(', ')}`);
  return parts.join(' · ');
}

// "Pre-infusion: manual · Flow: manual" (capabilities that aren't "none").
export function machineSummary(m: MachineCapabilities): string {
  const parts = [
    m.preinfusion !== 'none' ? `Pre-infusion: ${PREINFUSION_MODES[m.preinfusion].label.toLowerCase()}` : '',
    m.flowControl !== 'none' ? `Flow: ${PROFILE_CONTROLS[m.flowControl].label.toLowerCase()}` : '',
    m.pressureControl !== 'none' ? `Pressure: ${PROFILE_CONTROLS[m.pressureControl].label.toLowerCase()}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'No pre-infusion, flow or pressure control';
}

// A typical setting in the grinder form; target as in startRows.
export interface TypicalRow {
  target: string;
  from: string;
  to: string;
  url: string | null; // the page the numbers came from, until they're changed
}
// Grinder add/edit form: text inputs, validated like the API (§3b).
export interface GrinderForm extends DialForm {
  name: string;
  notes: string;
  adjustment: GrinderAdjustment | '';
  settingMin: string;
  settingMax: string;
  stepSize: string;
  usualAdjustment: string;
  burrType: BurrType | '';
  burrSizeMm: string;
  power: GrinderPower | '';
  variableSpeed: boolean;
  rpmMin: string;
  rpmMax: string;
  startingSetting: string;
  // Method or style starting points; target is "espresso" or "filter/cold_brew"
  // (lib/grinderStart.ts startKey).
  startRows: Array<{ target: string; setting: string }>;
  typicalRows: TypicalRow[];
  offsetMode: OffsetMode;
  offsetValue: string; // filled in only when typed
  unavailableMethods: MethodKind[];
}
export type GrinderFormErrors = Partial<Record<'name' | 'range' | 'stepSize' | 'usualAdjustment' | 'burrSizeMm' | 'rpm' | 'startingSetting' | 'offset', string>> & {
  startRows?: Record<number, string>; // by row index
  typicalRows?: Record<number, string>;
} & DialFormErrors;

export function grinderForm(g?: Grinder): GrinderForm {
  const setting = (n: number | null | undefined) => (n == null ? '' : formatGrind(n, g));
  const num = (n: number | null | undefined) => (n == null ? '' : formatGrams(n));
  const target = (p: { method: MethodKind; style: RecipeStyle | null }) => (p.style ? `${p.method}/${p.style}` : p.method);
  return {
    name: g?.name ?? '',
    notes: g?.notes ?? '',
    adjustment: g?.adjustment ?? '',
    ...dialForm(g),
    settingMin: setting(g?.settingMin),
    settingMax: setting(g?.settingMax),
    stepSize: num(g?.stepSize),
    usualAdjustment: num(g?.usualAdjustment),
    burrType: g?.burrType ?? '',
    burrSizeMm: g?.burrSizeMm == null ? '' : String(g.burrSizeMm),
    power: g?.power ?? '',
    variableSpeed: g?.variableSpeed ?? false,
    rpmMin: g?.rpmMin == null ? '' : String(g.rpmMin),
    rpmMax: g?.rpmMax == null ? '' : String(g.rpmMax),
    startingSetting: setting(g?.startingSetting),
    startRows: (g?.startingPoints ?? []).map((p) => ({ target: target(p), setting: setting(p.setting) })),
    typicalRows: (g?.typicalSettings ?? []).map((t) => ({ target: target(t), from: setting(t.from), to: setting(t.to), url: t.url })),
    offsetMode: g?.offsetMode ?? 'learned',
    offsetValue: g?.offsetValue == null ? '' : formatSigned(g.offsetValue),
    unavailableMethods: [...(g?.unavailableMethods ?? [])],
  };
}

export function parseGrinderForm(f: GrinderForm): { errors: GrinderFormErrors; values: (GrinderDetails & { name: string }) | null } {
  const { dial, errors: dialErrors } = parseDial(f);
  const errors: GrinderFormErrors = { ...dialErrors };
  if (!f.name.trim()) errors.name = 'Required';
  const optional = (text: string, opts: Parameters<typeof parseDecimal>[1]) => (text.trim() ? parseDecimal(text, opts) : null);
  // Settings are read the way the dial writes them, once the dial itself is filled in.
  const readSetting = (text: string): Parsed<number> => (dial ? parseGrind(text, dial) : { ok: true, value: 0 });
  const optionalSetting = (text: string) => (text.trim() ? readSetting(text) : null);
  const min = optionalSetting(f.settingMin);
  const max = optionalSetting(f.settingMax);
  // With turns the form has no Per step box (a step is 1 click), and the usual adjustment is in clicks.
  const step = f.dialStyle !== 'plain' ? null : optional(f.stepSize, { scale: 2, min: 0, max: 1000, exclusiveMin: true, exclusiveMax: true });
  const usual = optional(f.usualAdjustment, f.dialStyle !== 'plain' ? { scale: 0, min: 1, max: 9999 } : { scale: 2, min: 0, max: 10000, exclusiveMin: true, exclusiveMax: true });
  const burr = optional(f.burrSizeMm, { scale: 0, min: 10, max: 200 });
  if (min && !min.ok) errors.range = `From: ${min.error}`;
  else if (max && !max.ok) errors.range = `To: ${max.error}`;
  else if (!min !== !max) errors.range = 'Enter both ends of the range, or neither';
  else if (min?.ok && max?.ok && dial && min.value >= max.value) errors.range = '"To" must be more than "from"';
  if (step && !step.ok) errors.stepSize = step.error;
  if (usual && !usual.ok) errors.usualAdjustment = usual.error;
  if (burr && !burr.ok) errors.burrSizeMm = burr.error;
  // The speed range only counts for a variable-speed grinder.
  const rpm = { scale: 0, min: 50, max: 5000 };
  const rpmMin = f.variableSpeed ? optional(f.rpmMin, rpm) : null;
  const rpmMax = f.variableSpeed ? optional(f.rpmMax, rpm) : null;
  if (rpmMin && !rpmMin.ok) errors.rpm = `From: ${rpmMin.error}`;
  else if (rpmMax && !rpmMax.ok) errors.rpm = `To: ${rpmMax.error}`;
  else if (!rpmMin !== !rpmMax) errors.rpm = 'Enter both ends of the range, or neither';
  else if (rpmMin?.ok && rpmMax?.ok && rpmMin.value >= rpmMax.value) errors.rpm = '"To" must be more than "from"';
  // Starting points, on the dial like a grind setting.
  const starting = optionalSetting(f.startingSetting);
  if (starting && !starting.ok) errors.startingSetting = starting.error;
  const rowErrors: Record<number, string> = {};
  const points: GrinderStartingPoint[] = [];
  f.startRows.forEach((row, i) => {
    const [method, style] = row.target.split('/') as [MethodKind | '', RecipeStyle | undefined];
    const value = readSetting(row.setting);
    if (!method) rowErrors[i] = 'Choose a method or style';
    else if (f.startRows.findIndex((o) => o.target === row.target) !== i) rowErrors[i] = 'Already listed';
    else if (f.unavailableMethods.includes(method)) rowErrors[i] = `Marked as not for ${METHOD_KINDS[method].label.toLowerCase()} below`;
    else if (!row.setting.trim()) rowErrors[i] = 'Enter a setting';
    else if (!value.ok) rowErrors[i] = value.error;
    else points.push({ method, style: style ?? null, setting: value.value });
  });
  if (Object.keys(rowErrors).length) errors.startRows = rowErrors;
  const typicalErrors: Record<number, string> = {};
  const typical: GrinderTypicalSetting[] = [];
  f.typicalRows.forEach((row, i) => {
    const [method, style] = row.target.split('/') as [MethodKind | '', RecipeStyle | undefined];
    const [from, to] = [readSetting(row.from), readSetting(row.to)];
    if (!method) typicalErrors[i] = 'Choose a method or style';
    else if (f.typicalRows.findIndex((o) => o.target === row.target) !== i) typicalErrors[i] = 'Already listed';
    else if (!row.from.trim() || !row.to.trim()) typicalErrors[i] = 'Enter both ends of the range';
    else if (!from.ok) typicalErrors[i] = `From: ${from.error}`;
    else if (!to.ok) typicalErrors[i] = `To: ${to.error}`;
    else if (dial && from.value >= to.value) typicalErrors[i] = '"To" must be more than "from"';
    else typical.push({ method, style: style ?? null, from: from.value, to: to.value, url: row.url });
  });
  if (Object.keys(typicalErrors).length) errors.typicalRows = typicalErrors;
  const offset = f.offsetMode === 'typed' ? parseSigned(f.offsetValue, { scale: f.dialStyle !== 'plain' ? 0 : 2, max: MAX_CLICKS }) : null;
  if (offset && !offset.ok) errors.offset = offset.error;
  if (!dial || Object.keys(errors).length) return { errors, values: null };
  return {
    errors,
    values: {
      ...dial,
      name: f.name.trim(),
      notes: f.notes.trim() || null,
      adjustment: f.adjustment || null,
      settingMin: min?.ok ? min.value : null,
      settingMax: max?.ok ? max.value : null,
      stepSize: step?.ok ? step.value : null,
      usualAdjustment: usual?.ok ? usual.value : null,
      burrType: f.burrType || null,
      burrSizeMm: burr?.ok ? burr.value : null,
      power: f.power || null,
      variableSpeed: f.variableSpeed,
      rpmMin: rpmMin?.ok ? rpmMin.value : null,
      rpmMax: rpmMax?.ok ? rpmMax.value : null,
      startingSetting: starting?.ok ? starting.value : null,
      startingPoints: points.length ? points : null,
      typicalSettings: typical.length ? typical : null,
      offsetMode: f.offsetMode,
      offsetValue: offset?.ok ? offset.value : null,
      unavailableMethods: f.unavailableMethods.length ? METHOD_ORDER.filter((k) => f.unavailableMethods.includes(k)) : null,
    },
  };
}

// Grinder table cells (null when not set): "Hand" / "Electric",
// "Conical 39 mm", "Stepped · 0–40".
export function powerLabel(g: Grinder): string | null {
  return g.power === null ? null : g.power === 'manual' ? 'Hand' : 'Electric';
}
export function burrLabel(g: Grinder): string | null {
  if (!g.burrType && g.burrSizeMm === null) return null;
  return [g.burrType ? BURR_TYPES[g.burrType] : 'Burrs', g.burrSizeMm !== null ? `${g.burrSizeMm} mm` : ''].filter(Boolean).join(' ');
}
export function adjustmentLabel(g: Grinder): string | null {
  if (!g.adjustment) return null;
  const kind = g.adjustment === 'stepped' ? 'Stepped' : 'Stepless';
  const range = rangeLabel(g);
  return range ? `${kind} · ${range}` : kind;
}

// Brewer add/edit form (docs/api/brewers.md §3): text inputs; capabilities only
// count for espresso brewers.
export interface BrewerForm extends MachineCapabilities {
  name: string;
  methodId: string; // the workspace's method (docs/api/brewer-methods.md §3e); '' = by kind
  kind: MethodKind; // follows the method's behaviour (BrewerFields keeps it in step)
  notes: string;
  finishOffset: string; // seconds, blank = none (lib/finishOffset.ts)
  startTrigger: StartTrigger | ''; // '' = this device's setting
  groundsRetention: string; // g/g, blank = learned (parseGroundsRetention)
  defaultVesselId: string; // '' = none
}

// The brewer's grounds retention (docs/api/brewers.md §3): g of water per g
// of coffee, 0.3–3.5, ≤ 2 decimals; blank = learned from its brews (null).
export const GROUNDS_RETENTION = { scale: 2, min: 0.3, max: 3.5 } as const;
export function parseGroundsRetention(text: string): { ok: true; value: number | null } | { ok: false; error: string } {
  return text.trim() ? parseDecimal(text, GROUNDS_RETENTION) : { ok: true, value: null };
}

export function brewerForm(m?: Brewer): BrewerForm {
  return {
    name: m?.name ?? '',
    methodId: m?.methodId ?? '',
    kind: m?.kind ?? 'filter',
    notes: m?.notes ?? '',
    finishOffset: m?.finishOffsetSec == null ? '' : String(m.finishOffsetSec),
    startTrigger: m?.startTrigger ?? '',
    groundsRetention: m?.groundsRetention == null ? '' : formatGrams(m.groundsRetention),
    defaultVesselId: m?.defaultVesselId ?? '',
    preinfusion: m?.preinfusion ?? 'none',
    flowControl: m?.flowControl ?? 'none',
    pressureControl: m?.pressureControl ?? 'none',
  };
}
// The form saves only once the offset and the retention parse (BrewerFormView).
export function brewerInput(f: BrewerForm): BrewerInput & { name: string } {
  const espresso = f.kind === 'espresso';
  const offset = parseFinishOffset(f.finishOffset);
  const retention = parseGroundsRetention(f.groundsRetention);
  return {
    name: f.name.trim(),
    // The method decides the kind on the server; without one, the kind's built-in method.
    ...(f.methodId ? { methodId: f.methodId } : { kind: f.kind }),
    notes: f.notes.trim() || null,
    finishOffsetSec: offset.ok ? offset.value : null,
    startTrigger: f.kind === 'filter' ? f.startTrigger || null : null, // only filter brews wait for the scale
    // Espresso's yield is the shot weight, measured: no estimate to feed.
    groundsRetention: !espresso && retention.ok ? retention.value : null,
    defaultVesselId: f.defaultVesselId || null,
    // Capabilities only mean something for espresso.
    preinfusion: espresso ? f.preinfusion : 'none',
    flowControl: espresso ? f.flowControl : 'none',
    pressureControl: espresso ? f.pressureControl : 'none',
  };
}
