// Brew-log fields that get -/+ nudge buttons (Settings → Brew setup,
// docs/api/auth.md §1 nudgeButtons).
export const NUDGE_KEYS = ["dose", "water", "yield", "brix", "tds", "time", "temp", "grind"] as const;
export type NudgeKey = (typeof NUDGE_KEYS)[number];
// Quick entry (docs/api/auth.md §1 quickEntry): the fields the pop-up after
// the timer's Finish asks for, one at a time.
export const QUICK_KEYS = ["water", "yield", "brix", "tds", "time", "temp", "grind", "grinderWeights", "firstDrop", "rating", "notes", "drinkRating", "forWho"] as const;
export type QuickKey = (typeof QUICK_KEYS)[number];
export const MAX_QUICK_OVERRIDES = 50;
export interface QuickEntry {
  fields: QuickKey[]; // the person's own list, in order; [] = off
  nudges: NudgeKey[]; // the steps with -/+ buttons
  brewers: Record<string, QuickKey[]>; // a brewer's own list (by id)
  recipes: Record<string, QuickKey[]>; // a recipe's, which beats its brewer's
}
