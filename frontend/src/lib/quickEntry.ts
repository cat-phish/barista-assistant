// Quick entry (docs/api/auth.md §1 quickEntry): after the timer's Finish, a
// pop-up asks for a few fields one at a time. Which ones, and in what order:
// the recipe's own list, else its brewer's, else the person's; less what the
// workspace hides (Settings → Fields) or the brew can't have. Pure, tested in
// quickEntry.test.ts.
import type { NudgeKey, QuickEntry, QuickKey } from '../api/types';

// In Settings → Brew setup's order. field: what hides it (lib/fields.ts).
export const QUICK_OPTIONS: readonly { key: QuickKey; label: string; field?: string; nudge?: NudgeKey }[] = [
  { key: 'water', label: 'Water', nudge: 'water' },
  { key: 'yield', label: 'Yield / shot weight', field: 'brew.yield', nudge: 'yield' },
  { key: 'brix', label: 'Brix', field: 'brew.tds', nudge: 'brix' },
  { key: 'tds', label: 'TDS', field: 'brew.tds', nudge: 'tds' },
  { key: 'time', label: 'Time', nudge: 'time' },
  { key: 'temp', label: 'Water temp', field: 'brew.temp', nudge: 'temp' },
  { key: 'grind', label: 'Grind setting', field: 'brew.grind', nudge: 'grind' },
  { key: 'grinderWeights', label: 'Beans in / grounds out', field: 'brew.grinderWeights' },
  { key: 'firstDrop', label: 'First drop (espresso)', field: 'brew.firstDrop' },
  { key: 'rating', label: 'Rating' },
  { key: 'notes', label: 'Tasting notes' },
  { key: 'drinkRating', label: 'Drink rating (drinks with ingredients)' },
  { key: 'forWho', label: 'Who it’s for', field: 'brew.forWho' },
];
const OPTION = new Map(QUICK_OPTIONS.map((o) => [o.key, o]));
export const quickLabel = (key: QuickKey): string => OPTION.get(key)!.label;
export const quickNudge = (key: QuickKey): NudgeKey | undefined => OPTION.get(key)!.nudge;

export interface QuickBrew {
  brewerId: string | null;
  recipeId: string | null;
  espresso: boolean;
  drinkTasting: boolean; // a drink with ingredients: tasted twice
  show: (field: string) => boolean; // the field registry's
}

// The list that applies: the recipe's, else the brewer's, else your own.
export function quickList(q: QuickEntry, brew: Pick<QuickBrew, 'brewerId' | 'recipeId'>): QuickKey[] {
  return (brew.recipeId ? q.recipes[brew.recipeId] : undefined) ?? (brew.brewerId ? q.brewers[brew.brewerId] : undefined) ?? q.fields;
}

// The steps for this brew, in order; [] = straight to the log form.
export function quickSteps(q: QuickEntry, brew: QuickBrew): QuickKey[] {
  return quickList(q, brew).filter((key) => {
    const o = OPTION.get(key);
    if (!o || (o.field && !brew.show(o.field))) return false;
    if (key === 'firstDrop') return brew.espresso;
    if (key === 'drinkRating') return brew.drinkTasting;
    return true;
  });
}

// A list with one key moved up (-1) or down (+1), or added at the end / taken out.
export function moveQuick(list: readonly QuickKey[], key: QuickKey, by: -1 | 1): QuickKey[] {
  const out = [...list];
  const i = out.indexOf(key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}
export const toggleQuick = (list: readonly QuickKey[], key: QuickKey, on: boolean): QuickKey[] =>
  on ? (list.includes(key) ? [...list] : [...list, key]) : list.filter((k) => k !== key);
