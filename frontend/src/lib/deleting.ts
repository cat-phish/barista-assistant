// What a delete would take with it, as warning lines for the delete dialog
// (docs/api/README.md, "Archiving and deleting"). Unit-tested in deleting.test.ts.

export type Usage = Record<string, number>;
export type DeletableKind = 'brewer' | 'grinder' | 'water' | 'tool' | 'recipe' | 'drink' | 'ingredient' | 'process' | 'style' | 'method' | 'problem' | 'roaster' | 'green' | 'vessel' | 'guest' | 'note' | 'menuOtherItem' | 'experimentTemplate' | 'experiment' | 'container';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const be = (n: number) => (n === 1 ? 'is' : 'are');

// Each kind's counts, in the order to show them; zero counts are left out.
const WARNINGS: Record<DeletableKind, Record<string, (n: number) => string>> = {
  brewer: {
    recipeCount: (n) => `Its ${plural(n, 'recipe')} will be deleted too.`,
    brewLogCount: (n) => `${plural(n, 'brew')} will lose their brewer and recipe. Everything else in them stays.`,
    menuItemCount: (n) => `It will be taken off the public menu (${plural(n, 'item')}).`,
  },
  grinder: {
    brewLogCount: (n) => `${plural(n, 'brew')} will lose their grinder; the grind setting stays as text.`,
    recipeCount: (n) => `${plural(n, 'recipe')} will lose their grind starting point for it.`,
  },
  water: { brewLogCount: (n) => `${plural(n, 'brew')} will lose their water profile.` },
  guest: {
    brewLogCount: (n) => `${plural(n, 'brew')} made for them will count them as an unnamed guest.`,
    servingCount: (n) => `${plural(n, 'cold brew serving')} poured for them will say “a guest” instead.`,
  },
  vessel: {
    brewLogCount: (n) => `${plural(n, 'brew')} will no longer say what they were weighed in. Their yields stay.`,
    recipeCount: (n) => `${plural(n, 'recipe')} will no longer have it as their default vessel.`,
    brewerCount: (n) => `${plural(n, 'brewer')} will no longer have it as their default vessel.`,
  },
  container: {
    beanCount: (n) => `${plural(n, 'bean')} will lose their container.`,
    defaultCount: (n) => `${plural(n, 'workspace default')} will be cleared.`,
  },
  tool: {
    brewLogCount: (n) => `${plural(n, 'brew')} will no longer list this prep item.`,
    recipeCount: (n) => `${plural(n, 'recipe')} will no longer start with it ticked.`,
  },
  // docs/api/experiments.md §6d
  experimentTemplate: { experimentCount: (n) => `${plural(n, 'experiment')} ran it. They keep their own copy of its options.` },
  experiment: { brewLogCount: (n) => `${plural(n, 'brew')} will no longer be part of an experiment. They stay in the Journal, still kept apart from your normal brews unless ticked to count as one.` },
  problem: { brewLogCount: (n) => `${plural(n, 'brew')} will no longer list this problem.` },
  note: {}, // nothing uses a note (docs/api/notes.md §3h)
  menuOtherItem: { menuItemCount: (n) => `It will be taken off the menu (${plural(n, 'section')}).` }, // docs/api/menu.md §7b
  recipe: {
    brewLogCount: (n) => `${plural(n, 'brew')} will lose their recipe. Everything else in them stays.`,
    drinkCount: (n) => `${plural(n, 'drink')} will lose it as their default recipe.`,
    variantCount: (n) => `Its ${plural(n, 'variant')} ${be(n)} kept and move up a level.`,
  },
  drink: {
    brewLogCount: (n) => `${plural(n, 'brew')} will no longer say which drink they were for.`,
    variantCount: (n) => `Its ${plural(n, 'variant')} ${be(n)} kept and move up a level.`,
    menuItemCount: (n) => `It will be taken off the public menu (${plural(n, 'item')}).`,
  },
  ingredient: { drinkCount: (n) => `It will be removed from ${plural(n, 'drink')}.` },
  process: { beanCount: (n) => `${plural(n, 'bean')} will lose their process.` },
  style: { recipeCount: (n) => `${plural(n, 'recipe')} will lose their style.` },
  roaster: { roastCount: (n) => `${plural(n, 'roast')} will lose their roaster. Everything else in them stays.` },
  green: { roastCount: (n) => `${plural(n, 'roast')} will no longer say which green coffee they were. Their beans stay.` },
  method: { brewerCount: (n) => `${plural(n, 'brewer')} will move to the built-in method it works like. Their recipes and brews don't change.` },
};

export function usageWarnings(kind: DeletableKind, usage: Usage): string[] {
  return Object.entries(WARNINGS[kind]).flatMap(([key, line]) => ((usage[key] ?? 0) > 0 ? [line(usage[key]!)] : []));
}
