// Drinks and ingredients (docs/api/README.md §5b–§5d): labels, summaries, and
// arranging drinks into category sections with variants under their parent.
import type { IngredientType, Drink, DrinkCategory, DrinkIngredient } from '../api/types';
import { formatAmount } from './servings';
import { nestVariants } from './variants';

export { selfAndDescendants } from './variants';

export const INGREDIENT_TYPES: Record<IngredientType, string> = {
  milk: 'Milk',
  foam: 'Foam',
  syrup: 'Syrup',
  ice: 'Ice',
  water: 'Water',
  other: 'Other',
};

// "Orange cold foam · 40 g · spooned on top", with the amount scaled by
// `factor` for a bigger or smaller drink (lib/servings.ts).
export function ingredientLine(c: DrinkIngredient, factor = 1): string {
  return [c.name, formatAmount(c.amountValue, c.amountUnit, factor), c.note].filter(Boolean).join(' · ');
}

export interface NestedDrink {
  drink: Drink;
  depth: number; // 0 = top level, 1 = a variant, 2 = a variant's variant...
}

// Each drink followed by its variants (nestVariants).
export function nestDrinks(drinks: Drink[], descending = false): NestedDrink[] {
  return nestVariants(drinks, descending).map(({ item, depth }) => ({ drink: item, depth }));
}

export interface DrinkSection {
  category: DrinkCategory | null; // null = uncategorised, always last
  drinks: NestedDrink[];
}

// Sections in the categories' order; empty ones are left out. Variants nest
// under their parent within a section.
export function drinkSections(drinks: Drink[], categories: DrinkCategory[]): DrinkSection[] {
  const ordered = [...categories].sort((a, b) => a.position - b.position);
  return [...ordered, null]
    .map((category) => ({
      category,
      drinks: nestDrinks(drinks.filter((d) => (d.category?.id ?? null) === (category?.id ?? null))),
    }))
    .filter((s) => s.drinks.length > 0);
}

export interface IngredientUsage {
  drinks: Array<{ id: string; name: string }>; // by name
  units: string[]; // the units its amounts use ("pump", "fl oz"), deduplicated
}

// For each ingredient: the drinks it finishes and the units it's measured in.
export function ingredientUsage(drinks: Drink[]): Map<string, IngredientUsage> {
  const out = new Map<string, IngredientUsage>();
  for (const d of [...drinks].sort((a, b) => a.name.localeCompare(b.name))) {
    for (const i of d.ingredients) {
      const u = out.get(i.ingredientId) ?? { drinks: [], units: [] };
      if (!u.drinks.some((x) => x.id === d.id)) u.drinks.push({ id: d.id, name: d.name });
      const unit = i.amountUnit?.trim();
      if (unit && !u.units.some((x) => x.toLowerCase() === unit.toLowerCase())) u.units.push(unit);
      out.set(i.ingredientId, u);
    }
  }
  return out;
}
