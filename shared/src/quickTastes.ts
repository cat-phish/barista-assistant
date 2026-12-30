// The quick tastes of a brew (docs/specs/features/F-EASY-MODE.md, EASY-MODE-24):
// one-tap verdicts, stored on the brew log as a list of these keys.
// No imports: the frontend uses this file as source (frontend/src/lib/quickTastes.ts).
export const QUICK_TASTES = ["just_right", "too_sour", "not_sour_enough", "too_bitter", "not_bitter_enough", "too_sweet", "not_sweet_enough", "too_weak", "too_strong"] as const;
export type QuickTaste = (typeof QUICK_TASTES)[number];

export const QUICK_TASTE_LABELS: Record<QuickTaste, string> = {
  just_right: "Just right",
  too_sour: "Too sour / acidic",
  not_sour_enough: "Not acidic enough",
  too_bitter: "Too bitter",
  not_bitter_enough: "Not bitter enough",
  too_sweet: "Too sweet",
  not_sweet_enough: "Not sweet enough",
  too_weak: "Too weak",
  too_strong: "Too strong",
};

// As the AI reads them (docs/api/llm-contract.md §9): "too sour / acidic".
export const quickTasteWords = (tastes: readonly QuickTaste[] | null): string[] => (tastes ?? []).map((t) => QUICK_TASTE_LABELS[t].toLowerCase());

// Opposites, too much first: a brew has at most one side of each.
export const QUICK_TASTE_PAIRS: ReadonlyArray<readonly [QuickTaste, QuickTaste]> = [
  ["too_sour", "not_sour_enough"],
  ["too_bitter", "not_bitter_enough"],
  ["too_sweet", "not_sweet_enough"],
  ["too_strong", "too_weak"],
];

// Why a brew can't have these together, or null.
export function quickTastesError(tastes: readonly QuickTaste[]): string | null {
  if (new Set(tastes).size !== tastes.length) return "each quick taste once";
  if (tastes.includes("just_right") && tastes.length > 1) return "just_right goes alone";
  const both = QUICK_TASTE_PAIRS.find((pair) => pair.every((t) => tastes.includes(t)));
  return both ? `${both[0]} and ${both[1]} are opposites` : null;
}
