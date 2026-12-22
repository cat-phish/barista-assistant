// First-time setup wizard (docs/specs/features/F-SETUP.md, docs/api/workspaces.md
// "POST /api/workspaces/:workspaceId/setup"). The brewers and recipe names
// mirror backend/src/starter/starter.json; setup.test.ts checks they match.
import type { BrewerMethod, MethodKind } from '../api/types';
import { GRIND_SETTING, parseDecimal } from './format';

export interface StarterBrewer {
  name: string;
  kind: MethodKind;
  recipe: string;
}

export const STARTER_BREWERS: StarterBrewer[] = [
  { name: 'V60', kind: 'filter', recipe: 'V60, 15 g to 250 g' },
  { name: 'Kalita Wave', kind: 'filter', recipe: 'Kalita Wave, 16 g to 260 g' },
  { name: 'Chemex', kind: 'filter', recipe: 'Chemex, 30 g to 500 g' },
  { name: 'AeroPress', kind: 'filter', recipe: 'AeroPress standard' },
  { name: 'French press', kind: 'filter', recipe: 'French press, 30 g to 500 g' },
  { name: 'Moka pot', kind: 'stovetop', recipe: 'Moka pot standard' },
  { name: 'Espresso machine', kind: 'espresso', recipe: 'Espresso 1:2' },
];

// Named recipes and extras offered on every run (F-STARTER-EXTRAS); names
// mirror starter.json, setup.test.ts checks they match.
export interface StarterOffer {
  name: string;
  summary: string;
}

export const STARTER_NAMED_RECIPES: Array<StarterOffer & { brewer: string }> = [
  { brewer: 'V60', name: '4:6 method (Tetsu Kasuya), 20 g to 300 g', summary: '5 pours of 60 g, 92 °C, coarse' },
  { brewer: 'V60', name: 'Ultimate V60 (James Hoffmann), 30 g to 500 g', summary: 'Bloom, 2 pours and a swirl, boiling water' },
  { brewer: 'French press', name: 'French press (James Hoffmann), 30 g to 500 g', summary: 'Steep 4 min, skim, wait, pour' },
  { brewer: 'AeroPress', name: 'AeroPress (James Hoffmann), 11 g to 200 g', summary: 'Steep 2 min, swirl, press gently' },
  { brewer: 'AeroPress', name: 'AeroPress (Tim Wendelboe), 14 g to 200 g', summary: 'Stir, steep 1 min, stir, press, 95 °C' },
  { brewer: 'V60', name: 'V60 (Scott Rao), 20 g to 330 g', summary: 'Bloom and spin, 2 pours, 97 °C' },
];

export const STARTER_WATER_PROFILES: StarterOffer[] = [
  { name: 'Third Wave Water', summary: 'Classic profile, about 150 TDS' },
  { name: 'SCA target water', summary: 'Target values of the SCA standard' },
];

export const STARTER_DRINK_CATEGORIES = ['Espresso drinks', 'Filter', 'Iced'];

export const SETUP_STEPS = ['brewers', 'grinder', 'extras', 'review'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export interface SetupState {
  brewers: string[]; // ticked STARTER_BREWERS names
  customBrewers: Array<{ name: string; methodId: string }>;
  namedRecipes: string[]; // ticked STARTER_NAMED_RECIPES names
  waterProfiles: string[];
  drinkCategories: string[];
  grinder: { name: string; settings: Partial<Record<MethodKind, string>> } | null; // null = grinder step skipped
}

export interface SetupBody {
  brewers: string[];
  customBrewers: Array<{ name: string; methodId: string }>;
  namedRecipes: string[];
  waterProfiles: string[];
  drinkCategories: string[];
  grinder?: { name: string; startingPoints: Array<{ methodId: string; setting: number }> };
}

// One workspace method per brew kind the selected brewers use: the grinder
// step asks for one starting setting per kind (the server takes one per kind).
export function setupMethods(state: Pick<SetupState, 'brewers' | 'customBrewers'>, methods: BrewerMethod[]): BrewerMethod[] {
  const picked = [
    ...STARTER_BREWERS.filter((b) => state.brewers.includes(b.name)).map((b) => methods.find((m) => m.builtin === b.kind)),
    ...state.customBrewers.map((b) => methods.find((m) => m.id === b.methodId)),
  ];
  const byKind = new Map<MethodKind, BrewerMethod>();
  for (const m of picked) if (m && !byKind.has(m.behaviour)) byKind.set(m.behaviour, m);
  return [...byKind.values()];
}

// The request body, or the first problem to show. Skipping the whole wizard
// sends nothing, so an empty selection is never needed here.
export function setupBody(state: SetupState, methods: BrewerMethod[]): { ok: true; body: SetupBody } | { ok: false; error: string } {
  const { brewers, customBrewers, namedRecipes, waterProfiles, drinkCategories } = state;
  const body: SetupBody = { brewers, customBrewers, namedRecipes, waterProfiles, drinkCategories };
  if (!state.grinder) return { ok: true, body };
  const name = state.grinder.name.trim();
  if (!name) return { ok: false, error: 'Name your grinder, or skip this step.' };
  const startingPoints: Array<{ methodId: string; setting: number }> = [];
  for (const m of setupMethods(state, methods)) {
    const text = state.grinder.settings[m.behaviour]?.trim();
    if (!text) continue;
    const parsed = parseDecimal(text, GRIND_SETTING);
    if (!parsed.ok) return { ok: false, error: `${m.name}: ${parsed.error}` };
    startingPoints.push({ methodId: m.id, setting: parsed.value });
  }
  return { ok: true, body: { ...body, grinder: { name, startingPoints } } };
}

// The recipes the review step lists: one per ticked listed brewer (SETUP-4,
// SETUP-6), then the ticked named recipes (STARTER-EXTRAS-12).
export const starterRecipes = (brewers: string[], namedRecipes: string[] = []): string[] => [
  ...STARTER_BREWERS.filter((b) => brewers.includes(b.name)).map((b) => b.recipe),
  ...namedRecipes,
];

type Ticks = Pick<SetupState, 'brewers' | 'namedRecipes'>;
const brewerOf = (recipe: string): string | undefined => STARTER_NAMED_RECIPES.find((r) => r.name === recipe)?.brewer;

// Ticking a named recipe ticks its brewer (STARTER-EXTRAS-6).
export function tickNamedRecipe(state: Ticks, name: string, on: boolean): void {
  state.namedRecipes = on ? [...new Set([...state.namedRecipes, name])] : state.namedRecipes.filter((n) => n !== name);
  const brewer = brewerOf(name);
  if (on && brewer && !state.brewers.includes(brewer)) state.brewers = [...state.brewers, brewer];
}

// Unticking a brewer unticks its named recipes (STARTER-EXTRAS-6).
export function tickBrewer(state: Ticks, name: string, on: boolean): void {
  if (on) {
    if (!state.brewers.includes(name)) state.brewers = [...state.brewers, name];
    return;
  }
  state.brewers = state.brewers.filter((b) => b !== name);
  state.namedRecipes = state.namedRecipes.filter((r) => brewerOf(r) !== name);
}
