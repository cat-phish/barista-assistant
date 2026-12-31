// Editable brew details (log form and journal edit), validated with the same
// rules as the API (docs/api/brew-logs.md §6). Unit-tested in brewDraft.test.ts.
import type { BrewLogInput } from '../api/brews';
import type { BrewLog, DilutionWith, Grinder, Mark, MethodKind, SteepTemp, TasteAttribute, TemperatureUnit, Vessel } from '../api/types';
import { formatGrams, formatGrind, formatTime, parseDecimal, parseGrind, parseTime } from './format';
import type { Dial } from './grindDial';
import { parseMark } from './marks';
import type { QuickTaste } from './quickTastes';
import { parseTemp, tempText } from './units';

export const noAttributes = (): Record<TasteAttribute, number | null> => ({ sweetness: null, acidity: null, body: null, bitterness: null, clarity: null });

export interface BrewDraft {
  dose: string;
  water: string; // unused for espresso; the hot water for flash chilled
  ice: string; // flash chilled: g in the server ('' = none); unused for espresso
  yieldGrams: string; // the weight typed: optional, but the shot weight (required) for espresso. With a vessel, the total: netYield is the yield
  vesselId: string; // what it's weighed in; '' = weighed directly
  vesselGrams: number | null; // the weight to subtract: set with setVessel
  tds: string; // % ('' = not measured); not sent with ice
  temp: string;
  grinderId: string; // '' = none
  waterProfileId: string; // '' = none recorded
  toolIds: string[]; // prep tools ticked (§3d); unticked to start
  problemIds: string[]; // what went wrong (§6b); unticked to start
  // Who it's for (§6): forGuests is the "For a guest" box; off, it's yours alone.
  forGuests: boolean;
  forMe: boolean; // with forGuests: you drank some too (ticking the box turns it off, BrewForWho.vue)
  guestIds: string[]; // named guests (§2d)
  unnamedGuests: number; // 0-50
  flavors: string[]; // the coffee's flavors: keys from the wheel (§6), in wheel order
  attributes: Record<TasteAttribute, number | null>; // 1–5 each, null = not scored (§6)
  firstDrop: string; // espresso: seconds, e.g. "7.4" ('' = not recorded); from the timer's tap or typed
  grind: string; // as the grinder's dial writes it
  rpm: string; // grinder speed ('' = not recorded); only sent for a variable-speed grinder
  beanIn: string; // g weighed before grinding ('' = not weighed)
  groundOut: string; // g out of the grinder ('' = not weighed)
  steepTemp: SteepTemp | ''; // cold styles: fridge or room ('' = not recorded)
  dilution: string; // cold styles: served 1 : this ('' = neat / not recorded)
  dilutedWith: DilutionWith | '';
  jarWater: string; // a long batch diluted in the jar: water added, g ('' = none)
  time: string; // m:ss
  rating: number | null; // the coffee tasted on its own
  notes: string;
  drinkRating: number | null; // the finished drink (drinks with ingredients)
  drinkNotes: string;
}

// Who it's for, as the forms edit it: from a saved brew, as it's sent, and
// what's wrong with it.
export type ForWhoDraft = Pick<BrewDraft, 'forGuests' | 'forMe' | 'guestIds' | 'unnamedGuests'>;
export const forWhoDraft = (log: Pick<BrewLog, 'forMe' | 'guests' | 'unnamedGuests'>): ForWhoDraft => ({
  forGuests: !log.forMe || log.guests.length > 0 || log.unnamedGuests > 0,
  forMe: log.forMe,
  guestIds: log.guests.map((g) => g.id),
  unnamedGuests: log.unnamedGuests,
});
export const forWhoValues = (d: ForWhoDraft) => ({
  forMe: !d.forGuests || d.forMe,
  guestIds: d.forGuests ? [...d.guestIds] : [],
  unnamedGuests: d.forGuests ? d.unnamedGuests : 0,
});
export function sameForWho(a: ForWhoDraft, b: ForWhoDraft): boolean {
  const key = (d: ForWhoDraft) => {
    const v = forWhoValues(d);
    return JSON.stringify({ ...v, guestIds: v.guestIds.sort() });
  };
  return key(a) === key(b);
}
export function forWhoError(d: ForWhoDraft): string | undefined {
  const v = forWhoValues(d);
  return v.forMe || v.guestIds.length + v.unnamedGuests > 0 ? undefined : 'Pick who it was for';
}

// What easy mode's rating page asks (EasyPicks.vue). The stars rate the
// finished drink if it has ingredients, else the coffee (EASY-MODE-25).
export interface RatingPicks {
  stars: number | null;
  tastes: QuickTaste[];
  forWho: ForWhoDraft;
}
export const starsKey = (drinkTasting: boolean): 'drinkRating' | 'rating' => (drinkTasting ? 'drinkRating' : 'rating');
export const ratingValues = (p: RatingPicks, drinkTasting: boolean) => ({ [starsKey(drinkTasting)]: p.stars, quickTastes: [...p.tastes], ...forWhoValues(p.forWho) });

// The yield typed, less the vessel: null if it isn't a weight above 0. As a
// number, for the form's hints; parseBrewDraft checks the text.
export function netYield(d: Pick<BrewDraft, 'yieldGrams' | 'vesselId' | 'vesselGrams'>): number | null {
  const typed = Number(d.yieldGrams.replace(',', '.'));
  if (!d.yieldGrams.trim() || !Number.isFinite(typed)) return null;
  const net = d.vesselId && d.vesselGrams !== null ? minusVessel(typed, d.vesselGrams) : typed;
  return net > 0 ? net : null;
}
const minusVessel = (total: number, vessel: number) => Math.round((total - vessel) * 100) / 100;

// Weighing in a vessel (null = directly). The typed number stays: it's now
// read as the total, or the other way round.
export function setVessel(d: Pick<BrewDraft, 'vesselId' | 'vesselGrams'>, vessel: Pick<Vessel, 'id' | 'weightGrams'> | null): void {
  d.vesselId = vessel?.id ?? '';
  d.vesselGrams = vessel?.weightGrams ?? null;
}

// Grounds out are what goes into the brew, so a weight above 0 fills in the
// dose too. setDose: how, when it isn't the draft's own (brew setup's batch).
export function setGroundOut(d: Pick<BrewDraft, 'groundOut' | 'dose'>, text: string, setDose = (dose: string): void => void (d.dose = dose)): void {
  d.groundOut = text;
  const grams = Number(text.replace(',', '.'));
  if (Number.isFinite(grams) && grams > 0) setDose(text);
}

// Beans in and grounds out: each null when it isn't weighed, or isn't valid
// (errors says why).
export function parseGrinderWeights(d: Pick<BrewDraft, 'beanIn' | 'groundOut'>): { beanIn: number | null; groundOut: number | null; errors: Pick<BrewDraftErrors, 'beanIn' | 'groundOut'> } {
  const weight = { scale: 2, min: 0, max: 1000, exclusiveMin: true, exclusiveMax: true };
  const beanIn = d.beanIn.trim() ? parseDecimal(d.beanIn, weight) : null;
  const groundOut = d.groundOut.trim() ? parseDecimal(d.groundOut, weight) : null;
  const errors: Pick<BrewDraftErrors, 'beanIn' | 'groundOut'> = {};
  if (beanIn && !beanIn.ok) errors.beanIn = beanIn.error;
  if (groundOut && !groundOut.ok) errors.groundOut = groundOut.error;
  else if (groundOut?.ok && beanIn?.ok && groundOut.value > beanIn.value) errors.groundOut = 'More than the beans weighed in';
  return { beanIn: beanIn?.ok ? beanIn.value : null, groundOut: groundOut?.ok ? groundOut.value : null, errors };
}

export type BrewValues = Omit<BrewLogInput, 'beanId' | 'recipeId'>;
export type BrewDraftErrors = Partial<Record<'dose' | 'water' | 'ice' | 'yieldGrams' | 'tds' | 'temp' | 'time' | 'firstDrop' | 'rpm' | 'beanIn' | 'groundOut' | 'grind' | 'dilution' | 'jarWater' | 'forWho', string>>;

// What the RPM is checked against and the grind setting is read with: the
// brew's grinder (null = none chosen).
export type DraftGrinder = (Pick<Grinder, 'variableSpeed' | 'rpmMin' | 'rpmMax'> & Dial) | null;

export function emptyDraft(): BrewDraft {
  return { dose: '', water: '', ice: '', yieldGrams: '', vesselId: '', vesselGrams: null, tds: '', temp: '', grinderId: '', waterProfileId: '', toolIds: [], problemIds: [], forGuests: false, forMe: true, guestIds: [], unnamedGuests: 0, flavors: [], attributes: noAttributes(), firstDrop: '', grind: '', rpm: '', beanIn: '', groundOut: '', steepTemp: '', dilution: '', dilutedWith: '', jarWater: '', time: '', rating: null, notes: '', drinkRating: null, drinkNotes: '' };
}

// Brew again: the next brew keeps setup's choices, and not what the last one
// measured, how it tasted or who it was for.
const BREW_AGAIN: Record<keyof BrewDraft, 'keep' | 'clear'> = {
  dose: 'keep', water: 'keep', ice: 'keep', temp: 'keep', grinderId: 'keep', grind: 'keep', rpm: 'keep', waterProfileId: 'keep', toolIds: 'keep',
  vesselId: 'keep', vesselGrams: 'keep', steepTemp: 'keep', dilution: 'keep', dilutedWith: 'keep',
  beanIn: 'clear', groundOut: 'clear', yieldGrams: 'clear', tds: 'clear', jarWater: 'clear', time: 'clear', firstDrop: 'clear', problemIds: 'clear',
  forGuests: 'clear', forMe: 'clear', guestIds: 'clear', unnamedGuests: 'clear',
  flavors: 'clear', attributes: 'clear', rating: 'clear', notes: 'clear', drinkRating: 'clear', drinkNotes: 'clear',
};
export function clearForNextBrew(d: BrewDraft): void {
  Object.assign(d, Object.fromEntries(Object.entries(emptyDraft()).filter(([key]) => BREW_AGAIN[key as keyof BrewDraft] === 'clear')));
}

// temp is text in the person's unit (°C stored); see lib/units.ts.
export function draftFromLog(log: BrewLog, tempUnit: TemperatureUnit = 'c'): BrewDraft {
  const vessel = log.vesselId && log.vesselWeightGrams !== null ? { id: log.vesselId, weightGrams: log.vesselWeightGrams } : null;
  return {
    dose: formatGrams(log.actualDoseGrams),
    water: log.actualWaterGrams === null ? '' : formatGrams(log.actualWaterGrams),
    ice: log.actualIceGrams === null ? '' : formatGrams(log.actualIceGrams),
    // With a vessel, the total as weighed: the weight saved then, whatever
    // the vessel weighs now.
    yieldGrams: log.actualYieldGrams === null ? '' : formatGrams(vessel ? minusVessel(log.actualYieldGrams, -vessel.weightGrams) : log.actualYieldGrams),
    vesselId: vessel?.id ?? '',
    vesselGrams: vessel?.weightGrams ?? null,
    tds: log.tdsPercent === null ? '' : String(log.tdsPercent),
    temp: tempText(log.actualTempC, tempUnit),
    grinderId: log.grinderId ?? '',
    waterProfileId: log.waterProfileId ?? '',
    toolIds: log.tools.map((t) => t.id),
    problemIds: log.problems.map((p) => p.id),
    ...forWhoDraft(log),
    flavors: log.flavors.map((f) => f.key),
    attributes: { sweetness: log.sweetness, acidity: log.acidity, body: log.body, bitterness: log.bitterness, clarity: log.clarity },
    firstDrop: firstDropOf(log.marks),
    grind: log.actualGrindSetting === null ? '' : formatGrind(log.actualGrindSetting, log.grinder),
    rpm: log.grindRpm === null ? '' : String(log.grindRpm),
    beanIn: log.beanWeightInGrams === null ? '' : formatGrams(log.beanWeightInGrams),
    groundOut: log.groundWeightOutGrams === null ? '' : formatGrams(log.groundWeightOutGrams),
    steepTemp: log.steepTemp ?? '',
    dilution: log.dilutionRatio === null ? '' : String(log.dilutionRatio),
    dilutedWith: log.dilutedWith ?? '',
    jarWater: log.jarWaterGrams === null ? '' : formatGrams(log.jarWaterGrams),
    time: formatTime(log.actualTimeSec),
    rating: log.rating,
    notes: log.tastingNotes ?? '',
    drinkRating: log.drinkRating,
    drinkNotes: log.drinkTastingNotes ?? '',
  };
}

// kind: the method kind of the brew's recipe (null without one). Espresso
// records the shot weight instead of water.
function firstDropOf(marks: readonly Mark[] | undefined): string {
  const at = marks?.find((m) => m.kind === 'first_drop')?.atSec;
  return at === undefined ? '' : String(at);
}

// values: the API fields; firstDropSec: the first drop for the marks list
// (espresso; null = not recorded). drinkTasting: the brew's drink has
// ingredients, so the drink's own rating and notes are sent (else null).
// grinder: its dial reads the grind setting, and the RPM is only sent for a
// variable-speed one, within its range.
export function parseBrewDraft(
  d: BrewDraft,
  kind: MethodKind | null = null,
  drinkTasting = false,
  tempUnit: TemperatureUnit = 'c',
  grinder: DraftGrinder = null,
): { errors: BrewDraftErrors; values: BrewValues | null; firstDropSec: number | null } {
  const espresso = kind === 'espresso';
  const dose = parseDecimal(d.dose, { scale: 2, min: 0, max: 1000, exclusiveMin: true, exclusiveMax: true });
  const grams = { scale: 2, min: 0, max: 10000, exclusiveMin: true, exclusiveMax: true };
  const water = espresso ? ({ ok: true, value: null } as const) : parseDecimal(d.water, grams);
  const ice = !espresso && d.ice.trim() ? parseDecimal(d.ice, grams) : null;
  const yieldGrams = d.yieldGrams.trim()
    ? parseDecimal(d.yieldGrams, grams)
    : espresso
      ? ({ ok: false, error: 'Enter the shot weight' } as const)
      : null;
  // Weighed in a vessel: what was typed is the total (docs/api/brew-logs.md §6).
  const vessel = d.vesselId && d.vesselGrams !== null ? { id: d.vesselId, grams: d.vesselGrams } : null;
  const net = yieldGrams?.ok && vessel ? minusVessel(yieldGrams.value, vessel.grams) : (yieldGrams?.ok ? yieldGrams.value : null);
  // A brew made onto ice takes no TDS (docs/api/brew-logs.md §6).
  const tds = !ice && d.tds.trim() ? parseDecimal(d.tds, { scale: 2, min: 0, max: 30, exclusiveMin: true }) : null;
  const temp = d.temp.trim() ? parseTemp(d.temp, tempUnit) : null;
  const time = parseTime(d.time);
  const firstDrop = espresso ? parseMark(d.firstDrop) : null;
  const grind = d.grind.trim() ? parseGrind(d.grind, grinder) : null;
  const dilution = d.dilution.trim() ? parseDecimal(d.dilution, { scale: 1, min: 0, max: 10, exclusiveMin: true }) : null;
  const ground = parseGrinderWeights(d);
  const rpm = grinder?.variableSpeed && d.rpm.trim() ? parseDecimal(d.rpm, { scale: 0, min: 50, max: 5000 }) : null;

  const errors: BrewDraftErrors = {};
  if (!dose.ok) errors.dose = dose.error;
  if (!water.ok) errors.water = water.error;
  if (ice && !ice.ok) errors.ice = ice.error;
  if (yieldGrams && !yieldGrams.ok) errors.yieldGrams = yieldGrams.error;
  else if (vessel && net !== null && net <= 0) errors.yieldGrams = `Less than the vessel's ${formatGrams(vessel.grams)} g`;
  if (tds && !tds.ok) errors.tds = tds.error;
  if (temp && !temp.ok) errors.temp = temp.error;
  if (!time.ok) errors.time = time.error;
  if (firstDrop && !firstDrop.ok) errors.firstDrop = firstDrop.error;
  else if (firstDrop?.ok && time.ok && firstDrop.value > time.value) errors.firstDrop = 'After the end of the shot';
  if (grind && !grind.ok) errors.grind = grind.error;
  if (dilution && !dilution.ok) errors.dilution = dilution.error;
  const jarWater = d.jarWater.trim() ? parseDecimal(d.jarWater, { scale: 1, min: 0, max: 10000, exclusiveMax: true }) : null;
  if (jarWater && !jarWater.ok) errors.jarWater = jarWater.error;
  Object.assign(errors, ground.errors);
  const wrongFor = forWhoError(d);
  if (wrongFor) errors.forWho = wrongFor;
  if (rpm && !rpm.ok) errors.rpm = rpm.error;
  else if (rpm?.ok && grinder?.rpmMin != null && grinder.rpmMax != null && (rpm.value < grinder.rpmMin || rpm.value > grinder.rpmMax)) {
    errors.rpm = `Outside the grinder's range (${grinder.rpmMin}–${grinder.rpmMax})`;
  }
  if (Object.keys(errors).length > 0 || !dose.ok || !water.ok || (ice && !ice.ok) || (yieldGrams && !yieldGrams.ok) || !time.ok || (tds && !tds.ok) || (temp && !temp.ok) || (rpm && !rpm.ok) || (grind && !grind.ok) || (dilution && !dilution.ok) || (jarWater && !jarWater.ok)) {
    return { errors, values: null, firstDropSec: null };
  }

  return {
    errors,
    firstDropSec: firstDrop?.ok ? firstDrop.value : null,
    values: {
      actualDoseGrams: dose.value,
      actualWaterGrams: water.value,
      actualIceGrams: ice?.ok ? ice.value : null,
      actualYieldGrams: net,
      vesselId: vessel && net !== null ? vessel.id : null,
      vesselWeightGrams: vessel && net !== null ? vessel.grams : null,
      tdsPercent: tds?.ok ? tds.value : null,
      actualTempC: temp?.ok ? temp.value : null,
      grinderId: d.grinderId || null,
      waterProfileId: d.waterProfileId || null,
      toolIds: [...d.toolIds],
      problemIds: [...d.problemIds],
      ...forWhoValues(d),
      flavors: [...d.flavors],
      ...d.attributes,
      actualGrindSetting: grind?.ok ? grind.value : null,
      grindRpm: rpm?.ok ? rpm.value : null,
      beanWeightInGrams: ground.beanIn,
      groundWeightOutGrams: ground.groundOut,
      steepTemp: d.steepTemp || null,
      dilutionRatio: dilution?.ok ? dilution.value : null,
      dilutedWith: dilution?.ok ? d.dilutedWith || null : null,
      jarWaterGrams: jarWater?.ok ? jarWater.value : null,
      actualTimeSec: time.value,
      rating: d.rating,
      tastingNotes: d.notes.trim() || null,
      drinkRating: drinkTasting ? d.drinkRating : null,
      drinkTastingNotes: drinkTasting ? d.drinkNotes.trim() || null : null,
    },
  };
}

// The errors setup shows beside a box while it's typed in: not mid-number ("2.").
export function setupErrors(d: BrewDraft, errors: BrewDraftErrors): Pick<BrewDraftErrors, 'temp' | 'grind' | 'rpm' | 'beanIn' | 'groundOut'> {
  const shown = (key: 'temp' | 'grind' | 'rpm' | 'beanIn' | 'groundOut') => (/[.,]$/.test(d[key].trim()) ? undefined : errors[key]);
  return { temp: shown('temp'), grind: shown('grind'), rpm: shown('rpm'), beanIn: shown('beanIn'), groundOut: shown('groundOut') };
}

// Whether setup's amounts can be saved: the dose, and the water (espresso: the
// planned shot). Easy mode saves at Finish, so it checks them before the start.
export function amountsValid(d: BrewDraft, kind: MethodKind | null, shotGrams: number | null): boolean {
  const { errors } = parseBrewDraft({ ...d, vesselId: '', yieldGrams: shotGrams === null ? '' : formatGrams(shotGrams) }, kind);
  return !errors.dose && !errors.water && !errors.ice && !errors.yieldGrams;
}
