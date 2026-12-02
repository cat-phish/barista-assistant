// Repeat a brew (docs/features.md, Brewing): brew setup filled in from an
// earlier brew log. This works out the setup choices; BrewView applies them
// and fills dose, water, size, temperature and grind from the log itself.
// What's no longer available (archived or deleted) is skipped and named.
import type { Bean, BrewLog, Brewer, Drink, Grinder, Guest, Recipe, RepeatButtonGroup, RepeatKeep, Vessel, WaterProfile } from '../api/types';
import type { FieldKey } from './fields';
import { batchSuffix } from './beans';
import { encodeCategory, encodeDrink, encodeMethod, encodePlain, methodKey, NO_RECIPE } from './brewChoice';
import { formatAdded } from './format';
import type { Batch, Shot } from './scale';

// What a repeat can copy besides what → brewer and the prep checklist,
// which it always takes (Settings → Brew setup, docs/api/auth.md §1 repeatKeeps).
// The defaults are the backend's (DEFAULT_PREFERENCES).
export const REPEAT_OPTIONS: Array<{ key: RepeatKeep; label: string; hint?: string }> = [
  { key: 'bean', label: 'Bean', hint: 'The next bag of the same coffee if that one’s archived. Off: the bean setup starts with' },
  { key: 'recipe', label: 'Recipe', hint: 'Off: the brewer’s last recipe, as for a new brew' },
  { key: 'size', label: 'Drink size', hint: 'Off: the drink’s default size' },
  { key: 'doseWater', label: 'Dose, water and ice', hint: 'The amounts it aimed for, not what was poured. Off: the recipe’s. Espresso keeps the recipe’s ratio either way' },
  { key: 'temp', label: 'Water temperature', hint: 'Off: the recipe’s' },
  { key: 'grinder', label: 'Grinder', hint: 'Off: your last grinder, or the recipe’s default' },
  { key: 'grind', label: 'Grind setting and speed', hint: 'On the same grinder. Off: your last setting with it, as usual' },
  { key: 'waterProfile', label: 'Water profile', hint: 'Off: your default water' },
  { key: 'dilution', label: 'Dilution served (cold styles, concentrates)', hint: 'Off: the recipe’s' },
  { key: 'window', label: 'Steep or finish time', hint: 'Off: the recipe’s' },
  { key: 'grinderWeights', label: 'Beans in / grounds out' },
  { key: 'vessel', label: 'Vessel', hint: 'What the yield is weighed in. Off: as for a new brew (the recipe’s or brewer’s default vessel, or the last one if remembered)' },
  { key: 'notes', label: 'Tasting notes, as a reminder', hint: 'Shown on the log form, not copied into the new brew' },
  { key: 'forWho', label: 'Who it’s for', hint: 'The guests it was made for. Off: just you' },
];

// Parity with the brew form (docs/api/auth.md §1 repeatKeeps): every optional
// brew field in the field registry (lib/fields.ts) says what a repeat does
// with it. Either the REPEAT_OPTIONS key that copies it, 'always' for what
// it always copies, or 'result' for what's measured or tasted each time and
// never copied. Typed over every
// brew.* key, so a new brew field doesn't build until it's decided here.
type BrewFieldKey = Extract<FieldKey, `brew.${string}`>;
export const REPEAT_FOR_FIELD: Record<BrewFieldKey, RepeatKeep | 'always' | 'result'> = {
  'brew.scaleSlider': 'doseWater', // sets the dose and water; a repeat copies those
  'brew.ice': 'doseWater', // goes with the water it was brewed with
  'brew.yield': 'result',
  'brew.vessel': 'vessel',
  'brew.tds': 'result',
  'brew.temp': 'temp',
  'brew.stepTempsFollow': 'temp', // goes with the temperature it moved from
  'brew.grinder': 'grinder',
  'brew.grind': 'grind',
  'brew.rpm': 'grind',
  'brew.grinderWeights': 'grinderWeights',
  'brew.waterProfile': 'waterProfile',
  'brew.prepTools': 'always', // the earlier brew's ticks, whatever the recipe starts with
  'brew.problems': 'result', // what went wrong is noted each brew, never copied
  'brew.forWho': 'forWho',
  'brew.flavors': 'result', // tasted each brew, never copied
  'brew.attributes': 'result', // tasted each brew, never copied
  'brew.firstDrop': 'result',
  'brew.steepTemp': 'temp', // where it steeps goes with the temperature
  'brew.dilution': 'dilution',
  'brew.jarWater': 'result', // follows the batch's yield, so weighed each time
  'brew.window': 'window',
};

export interface RepeatPlan {
  beanId: string; // '' = pick one (see missing)
  what: string; // encodeMethod / encodeCategory / NO_RECIPE
  item: string; // encodePlain / encodeDrink, '' without a recipe
  brewerId: string;
  recipeId: string;
  grinderId: string; // '' = none
  waterProfileId: string | null; // null = keep setup's (the default)
  vessel: Vessel | null; // null = none, or it's archived or gone
  guestIds: string[]; // its named guests that aren't archived
  missing: RepeatNote[]; // what couldn't be filled
}

// One sentence on what couldn't be filled, and the options it's about: it's
// only worth saying if one of them is kept (none = always said).
export interface RepeatNote {
  text: string;
  about: RepeatKeep[];
}

// The notes worth showing when the repeat copies what's kept.
export function repeatMissing(plan: Pick<RepeatPlan, 'missing'>, kept: ReadonlySet<RepeatKeep>): string[] {
  return plan.missing.filter((n) => n.about.length === 0 || n.about.some((k) => kept.has(k))).map((n) => n.text);
}

export interface RepeatSources {
  beans: Bean[]; // active ones (what can be brewed)
  brewers: Brewer[];
  drinks: Drink[];
  recipes: Recipe[];
  grinders: Grinder[];
  waterProfiles: WaterProfile[];
  vessels: Vessel[];
  guests: Guest[];
}

const sameCoffee = (a: Pick<Bean, 'roasterName' | 'beanName'>, b: Pick<Bean, 'roasterName' | 'beanName'>) =>
  a.roasterName.trim().toLowerCase() === b.roasterName.trim().toLowerCase() && a.beanName.trim().toLowerCase() === b.beanName.trim().toLowerCase();

// The log's bean if it can still be brewed; else the newest active bean of
// the same coffee (the next bag or batch).
function repeatBean(log: BrewLog, beans: Bean[]): { id: string; note: string | null } {
  if (beans.some((b) => b.id === log.beanId)) return { id: log.beanId, note: null };
  const name = `${log.bean.roasterName} ${log.bean.beanName}${batchSuffix(log.bean)}`;
  const next = beans.filter((b) => sameCoffee(b, log.bean)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (next) return { id: next.id, note: `${name} is archived, so the newest bag of it${next.batchNumber ? ` (Batch ${next.batchNumber})` : ''} was picked.` };
  return { id: '', note: `${name} is archived and there's no other bag of it: pick a bean.` };
}

export function repeatPlan(log: BrewLog, s: RepeatSources): RepeatPlan {
  const missing: RepeatNote[] = [];
  const note = (text: string, ...about: RepeatKeep[]) => missing.push({ text, about });
  const bean = repeatBean(log, s.beans);
  if (bean.note) note(bean.note, 'bean');

  const brewer = s.brewers.find((b) => b.id === log.brewerId && !b.archivedAt) ?? null;
  if (log.brewer && !brewer) note(`The brewer ${log.brewer.name} is archived, so the recipe wasn't filled.`);
  const drink = log.drinkId ? (s.drinks.find((d) => d.id === log.drinkId && !d.archivedAt) ?? null) : null;
  if (log.drink && !drink) note(`${log.drink.name} is archived or deleted, so it's brewed as a plain brew.`);
  const recipe = brewer && log.recipeId ? (s.recipes.find((r) => r.id === log.recipeId && !r.archivedAt && r.brewer.id === brewer.id) ?? null) : null;
  if (brewer && log.recipe && !recipe) note(`The recipe ${log.recipe.name} is archived or moved, so another of ${brewer.name}'s recipes was picked.`, 'recipe');

  let what = NO_RECIPE;
  let item = '';
  if (brewer && drink && drink.kind === brewer.kind) {
    what = encodeCategory(drink.category?.id ?? null);
    item = encodeDrink(drink.id);
  } else if (brewer) {
    what = encodeMethod(methodKey(brewer));
    item = encodePlain(methodKey(brewer));
  }

  const grinder = log.grinderId ? s.grinders.find((g) => g.id === log.grinderId && !g.archivedAt) : undefined;
  if (log.grinder && !grinder) note(`The grinder ${log.grinder.name} is archived, so the grind wasn't filled.`, 'grinder', 'grind');
  const water = log.waterProfileId ? s.waterProfiles.find((w) => w.id === log.waterProfileId && !w.archivedAt) : undefined;
  if (log.waterProfile && !water) note(`The water ${log.waterProfile.name} is archived.`, 'waterProfile');
  const vessel = log.vesselId ? s.vessels.find((v) => v.id === log.vesselId && !v.archivedAt) : undefined;
  if (log.vessel && !vessel) note(`The vessel ${log.vessel.name} is archived.`, 'vessel');
  const active = new Set(s.guests.filter((g) => !g.archivedAt).map((g) => g.id));
  const gone = log.guests.filter((g) => !active.has(g.id)).map((g) => g.name);
  if (gone.length) note(`${gone.join(' and ')} ${gone.length === 1 ? 'is' : 'are'} archived, so left out of who it's for.`, 'forWho');

  return {
    beanId: bean.id,
    what,
    item,
    brewerId: brewer?.id ?? '',
    recipeId: recipe?.id ?? '',
    grinderId: grinder?.id ?? '',
    waterProfileId: water?.id ?? null,
    vessel: vessel ?? null,
    guestIds: log.guests.filter((g) => active.has(g.id)).map((g) => g.id),
    missing,
  };
}

// What the brew page's quick repeat buttons tell apart (Settings → Brew
// setup, docs/api/auth.md §1 repeatButtonsBy). The server picks the brews
// (docs/api/brew-logs.md, GET …/brew-logs/repeats).
export const REPEAT_GROUP_OPTIONS: Array<{ key: RepeatButtonGroup; label: string; hint: string }> = [
  { key: 'made', label: 'Each drink or brew method', hint: 'A Latte, a straight shot and a pour-over each get a button.' },
  { key: 'brewer', label: 'Each brewer', hint: 'A V60 and a Kalita each get a button.' },
  { key: 'recipe', label: 'Each brewer and recipe', hint: 'Two recipes on the V60 each get a button.' },
  { key: 'coffee', label: 'Each brewer, recipe and coffee', hint: 'Batches of one coffee count as one.' },
];

// "The Atlas" / "V60" / "No recipe", its recipe ("House V60", or null),
// "Guji · Batch 3", "Oct 21".
export function repeatLabel(log: BrewLog, now: Date = new Date()): { made: string; recipe: string | null; bean: string; when: string } {
  return {
    made: log.drink?.name ?? log.brewer?.name ?? 'No recipe',
    recipe: log.recipe?.name ?? null,
    bean: `${log.bean.beanName}${batchSuffix(log.bean)}`,
    when: formatAdded(log.timestamp, now),
  };
}

// What a brew aimed for, saved with it (docs/api/brew-logs.md §6): the batch
// the recipe or scale slider set (filter), or the shot's dose (espresso),
// before any overshoot. Without a recipe, `plain`: the amounts a repeat
// filled in (the earlier brew's target, so a 252 g pour doesn't become the
// next aim), else the ones typed. null `plain`: nothing to aim from.
export interface Amounts {
  dose: number | null;
  water: number | null;
  ice: number | null;
}
export function brewTargets(
  batch: Batch | null,
  shot: Shot | null,
  plain: Amounts | null = null,
): { targetDoseGrams: number | null; targetWaterGrams: number | null; targetIceGrams: number | null } {
  if (batch) return { targetDoseGrams: batch.dose, targetWaterGrams: batch.water, targetIceGrams: batch.ice };
  if (shot) return { targetDoseGrams: shot.dose, targetWaterGrams: null, targetIceGrams: null };
  if (plain && plain.dose !== null) return { targetDoseGrams: plain.dose, targetWaterGrams: plain.water, targetIceGrams: plain.ice };
  return { targetDoseGrams: null, targetWaterGrams: null, targetIceGrams: null };
}

// The dose, water and ice a repeat starts from (repeatKeeps doseWater,
// docs/api/auth.md §1): the brew's targets, so a 252 g pour for a 250 g
// target isn't copied and overshot again. Brews saved before targets were
// (or with no recipe) fall back to what was logged.
export function repeatAmounts(
  log: Pick<BrewLog, 'actualDoseGrams' | 'actualWaterGrams' | 'actualIceGrams' | 'targetDoseGrams' | 'targetWaterGrams' | 'targetIceGrams'>,
): { dose: number; water: number | null; ice: number | null } {
  if (log.targetDoseGrams !== null) return { dose: log.targetDoseGrams, water: log.targetWaterGrams, ice: log.targetIceGrams };
  return { dose: log.actualDoseGrams, water: log.actualWaterGrams, ice: log.actualIceGrams };
}
