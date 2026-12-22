import { describe, expect, it } from 'vitest';
import type { BrewerMethod } from '../api/types';
import { SETUP_STEPS, STARTER_BREWERS, STARTER_DRINK_CATEGORIES, STARTER_NAMED_RECIPES, STARTER_WATER_PROFILES, setupBody, setupMethods, starterRecipes } from './setup';

// The bundled starter file, read as text: the frontend build doesn't include backend/.
const starterText = Object.values(import.meta.glob('../../../backend/src/starter/starter.json', { query: '?raw', import: 'default', eager: true }))[0] as string;
const starter = JSON.parse(starterText) as {
  tables: { brewers: Array<{ id: string; name: string; kind: string }>; recipes: Array<{ id: string; name: string; brewerId: string }>;
    water_profiles: Array<{ name: string }>; drink_categories: Array<{ name: string }> };
};

const method = (id: string, behaviour: BrewerMethod['behaviour'], builtin: BrewerMethod['builtin'] = behaviour): BrewerMethod =>
  ({ id, name: id, position: 1, hidden: false, builtin, behaviour });
const methods = [method('m-filter', 'filter'), method('m-espresso', 'espresso'), method('m-stove', 'stovetop'), method('m-siphon', 'filter', null)];

describe('setup wizard', () => {
  it('SETUP-2: lists the brewers and recipes of the bundled starter file', () => {
    expect(STARTER_BREWERS).toEqual(starter.tables.brewers.map((b) => ({
      name: b.name,
      kind: b.kind,
      recipe: starter.tables.recipes.find((r) => r.brewerId === b.id)?.name,
    })));
  });

  it('STARTER-EXTRAS-1/9/11: offers the named recipes and extras of the bundled starter file', () => {
    expect(STARTER_NAMED_RECIPES.map(({ brewer, name }) => ({ brewer, name }))).toEqual(starter.tables.recipes
      .filter((r) => r.id !== r.brewerId)
      .map((r) => ({ brewer: starter.tables.brewers.find((b) => b.id === r.brewerId)?.name, name: r.name })));
    expect(STARTER_WATER_PROFILES.map((w) => w.name)).toEqual(starter.tables.water_profiles.map((w) => w.name));
    expect(STARTER_DRINK_CATEGORIES).toEqual(starter.tables.drink_categories.map((c) => c.name));
  });

  it('SETUP-2/3/4: brewers, grinder, then review', () => {
    expect(SETUP_STEPS).toEqual(['brewers', 'grinder', 'review']);
  });

  it('SETUP-4/6: review lists one recipe per ticked listed brewer, none for custom ones', () => {
    expect(starterRecipes(['AeroPress', 'V60'])).toEqual(['V60, 15 g to 250 g', 'AeroPress standard']);
    expect(starterRecipes([])).toEqual([]);
  });

  it('SETUP-3: one starting point per brew kind of the selected brewers', () => {
    const picked = setupMethods({ brewers: ['V60', 'Chemex', 'Moka pot'], customBrewers: [{ name: 'Siphon', methodId: 'm-siphon' }] }, methods);
    expect(picked.map((m) => m.id)).toEqual(['m-filter', 'm-stove']);
    expect(setupMethods({ brewers: [], customBrewers: [{ name: 'Siphon', methodId: 'm-siphon' }] }, methods).map((m) => m.id)).toEqual(['m-siphon']);
  });

  it('SETUP-3: grinder name is required unless the step is skipped', () => {
    const state = { brewers: ['V60'], customBrewers: [] };
    expect(setupBody({ ...state, grinder: { name: '  ', settings: {} } }, methods)).toEqual({ ok: false, error: 'Name your grinder, or skip this step.' });
    expect(setupBody({ ...state, grinder: null }, methods)).toEqual({ ok: true, body: { brewers: ['V60'], customBrewers: [] } });
  });

  it('SETUP-3: sends filled starting settings for selected kinds only', () => {
    const result = setupBody({
      brewers: ['V60', 'Espresso machine'],
      customBrewers: [],
      grinder: { name: ' Comandante C40 ', settings: { filter: '21', espresso: ' ', stovetop: '9' } },
    }, methods);
    expect(result).toEqual({ ok: true, body: {
      brewers: ['V60', 'Espresso machine'],
      customBrewers: [],
      grinder: { name: 'Comandante C40', startingPoints: [{ methodId: 'm-filter', setting: 21 }] },
    } });
  });

  it('SETUP-3: refuses a setting that is not a number', () => {
    const result = setupBody({ brewers: ['V60'], customBrewers: [], grinder: { name: 'C40', settings: { filter: 'fine' } } }, methods);
    expect(result).toEqual({ ok: false, error: 'm-filter: Enter a number' });
  });
});
