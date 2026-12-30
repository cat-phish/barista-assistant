import { describe, expect, it } from 'vitest';
import { PLAIN_DIAL } from './grindDial';
import { SUGGEST_ALTERNATIVES, SUGGEST_SOURCES, type ParameterSuggestion, type Recipe } from '../api/types';
import { ALTERNATIVE_LABELS, chooseGrind, findingTitles, keptOverSuggestion, RESEARCH_TITLES, withRoute, gramsAdvice, heldForRatio, filtersSummary, filtersToSource, matchesSummary, MATCH_LABELS, rpmAdvice, SUGGEST_SOURCE_LABELS, sourceNeeds, sourceToFilters, startingParameters, suggestionFitsGrinder } from './suggest';

const recipe = { targetTempC: 94, grindSettings: [{ grinderId: 'c40', grinderName: 'Comandante C40', setting: 19 }] } as unknown as Recipe;
const suggestion = (over: Partial<ParameterSuggestion> = {}): ParameterSuggestion => ({
  id: 's', beanId: 'bean', recipeId: 'r', brewerId: 'v60', grinderId: 'c40', source: 'beanRecipe', maxBrews: 5, requestedBy: 'u', note: null, alternativesAsked: [], onlyMine: true, brewCount: 3, matches: null, batchDoseGrams: 15, batchWaterGrams: 250, batchIceGrams: null, batchYieldGrams: null, status: 'done', error: null,
  recap: null, reasoning: 'The last cup was sour.', nextStep: 'Watch the drawdown.', confidence: 'medium', grindSetting: 22, grindRpm: null, tempC: 95, ratio: 16, routes: null, alternatives: [], feedback: null,
  model: 'm', promptVersion: 'v', hasRequest: false, createdAt: '', completedAt: '', ...over,
});

// The shared list, read as text: the frontend doesn't import @barista/shared.
const shared = Object.values(import.meta.glob('../../../shared/src/schema.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
const sharedSources = JSON.parse((/SUGGEST_SOURCES = (\[[^\]]*\])/.exec(shared)?.[1] ?? '[]')) as string[];

describe('Suggest parameters routes (docs/api/analysis.md §8b)', () => {
  const research = Object.values(import.meta.glob('../../../shared/src/research.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
  it("research titles match the worker's findings", () => {
    const found = [...research.matchAll(/key: "(\w+)",\s*title: "([^"]+)"/g)].map((m) => [m[1], m[2]]);
    expect(found.length).toBeGreaterThan(10);
    expect(Object.entries(RESEARCH_TITLES)).toEqual(found);
    expect(findingTitles(['sourStrong', 'fromANewerWorker', 'own.a1b2c3d4'], { mine: true })).toEqual(['Sour can mean too strong', 'Your research']);
  });
  it("names a workspace's own finding by its title, and doesn't call another's private one yours (SEC-04)", () => {
    const workspace = { ffffffff: 'Our kettle runs hot' };
    expect(findingTitles(['own.ffffffff', 'own.a1b2c3d4', 'own.private'], { workspace })).toEqual(['Our kettle runs hot', "The asker's research"]);
    expect(findingTitles(['own.ffffffff', 'own.private'], { workspace, mine: true })).toEqual(['Our kettle runs hot', 'Your research']);
  });
  it('one from before routes has its values as the only route; a route chosen takes the place of the first', () => {
    expect(startingParameters(suggestion())!.routes).toEqual([{ label: 'Suggested', why: '', findings: [], grindSetting: 22, grindRpm: null, tempC: 95, ratio: 16 }]);
    const route = { label: 'Longer ratio', why: 'Sour and heavy.', findings: ['sourStrong'], grindSetting: 22, grindRpm: null, tempC: 95, ratio: 17 };
    const p = startingParameters(suggestion({ routes: [{ ...route, label: 'Finer', ratio: 16 }, route] }))!;
    expect(withRoute(p, 1)).toMatchObject({ id: 's', ratio: 17, grindSetting: 22 });
    expect(withRoute(p, 5)).toBe(p);
  });
});

describe('Suggest parameters sources (docs/api/analysis.md §8b)', () => {
  it("match the worker's, each with a label", () => {
    expect([...SUGGEST_SOURCES]).toEqual(sharedSources);
    expect(Object.keys(SUGGEST_SOURCE_LABELS)).toEqual(sharedSources);
  });
  it("alternatives match the worker's, each with a label", () => {
    const kinds = JSON.parse((/SUGGEST_ALTERNATIVES = (\[[^\]]*\])/.exec(shared)?.[1] ?? '[]')) as string[];
    expect([...SUGGEST_ALTERNATIVES]).toEqual(kinds);
    expect(Object.keys(ALTERNATIVE_LABELS)).toEqual(kinds);
  });
  it('say what has to be chosen first', () => {
    expect(SUGGEST_SOURCES.map(sourceNeeds)).toEqual([null, null, 'recipe', 'brewer', null, 'recipe', 'brewer', 'brewer', 'recipe']);
  });
  it('filters: none is best match, each source one pair, there and back', () => {
    expect(filtersToSource({ bean: '', method: '' })).toBe('auto');
    expect(filtersToSource({ bean: '', method: 'recipe' })).toBe('recipe');
    expect(filtersToSource({ bean: 'bag', method: 'brewer' })).toBe('bagBrewer');
    for (const src of SUGGEST_SOURCES) expect(filtersToSource(sourceToFilters(src))).toBe(src);
    expect(new Set(SUGGEST_SOURCES.map((s) => JSON.stringify(sourceToFilters(s)))).size).toBe(SUGGEST_SOURCES.length);
    expect(filtersSummary({ bean: '', method: '' })).toBe('No filters: best match');
    expect(filtersSummary({ bean: 'bean', method: 'recipe' })).toBe('This bean, every bag · This recipe');
  });
  it("best match's tiers match the worker's, said nearest first", () => {
    const tiers = JSON.parse((/SUGGEST_MATCHES = (\[[^\]]*\])/.exec(shared)?.[1] ?? '[]')) as string[];
    expect(Object.keys(MATCH_LABELS)).toEqual(tiers);
    expect(matchesSummary({ similarBean: 2, beanRecipe: 1, bagRecipe: 3 })).toBe('3 of this bag on this recipe, 1 of other bags on this recipe, 2 of similar beans');
    expect(matchesSummary({})).toBeNull();
    expect(matchesSummary(null)).toBeNull();
  });
});

describe('startingParameters', () => {
  it("is the suggestion's values once it's done", () => {
    expect(startingParameters(suggestion())).toMatchObject({ grinderId: 'c40', grindSetting: 22, tempC: 95, ratio: 16, nextStep: 'Watch the drawdown.', confidence: 'medium', brewCount: 3, source: 'beanRecipe' });
  });
  it('is nothing while pending or after it failed', () => {
    expect(startingParameters(suggestion({ status: 'pending', reasoning: null }))).toBeNull();
    expect(startingParameters(suggestion({ status: 'failed', reasoning: null }))).toBeNull();
  });
  it('fits only the grinder it was asked for', () => {
    const p = startingParameters(suggestion())!;
    expect(suggestionFitsGrinder(p, 'c40')).toBe(true);
    expect(suggestionFitsGrinder(p, 'ode')).toBe(false);
    expect(suggestionFitsGrinder(startingParameters(suggestion({ grinderId: null }))!, '')).toBe(true);
  });
});

describe('heldForRatio: a suggested ratio keeps the batch size', () => {
  it('espresso keeps the dose, whatever was typed', () => {
    expect(heldForRatio({ espresso: true, scaled: true, lead: 'yield' })).toBe('dose');
    expect(heldForRatio({ espresso: true, scaled: false, lead: 'dose' })).toBe('dose');
  });
  it("an untouched filter batch keeps the recipe's water, so the cup stays its size", () => {
    expect(heldForRatio({ espresso: false, scaled: false, lead: 'dose' })).toBe('water');
  });
  it('a filter batch keeps what was typed last: a dose, the water (or a drink size), a cup', () => {
    expect(heldForRatio({ espresso: false, scaled: true, lead: 'dose' })).toBe('dose');
    expect(heldForRatio({ espresso: false, scaled: true, lead: 'water' })).toBe('water');
    expect(heldForRatio({ espresso: false, scaled: true, lead: 'yieldOz' })).toBe('yieldOz');
  });
});

describe('analysis advice', () => {
  it('words a change in grams', () => {
    expect(gramsAdvice('Dose', 0.5)).toBe('Dose +0.5 g');
    expect(gramsAdvice('Shot weight', -3)).toBe('Shot weight −3 g');
    expect(gramsAdvice('Dose', null)).toBeNull();
  });
  it('words a speed change, and nothing for none', () => {
    expect(rpmAdvice(150)).toBe('Raise the grinder speed by 150 RPM');
    expect(rpmAdvice(-50)).toBe('Lower the grinder speed by 50 RPM');
    expect(rpmAdvice(0)).toBeNull();
    expect(rpmAdvice(null)).toBeNull();
  });
});

describe('keptOverSuggestion: a used suggestion replaces a held grind', () => {
  const held = { grinderId: 'g1', grind: '67' };
  const p = (grinderId: string, grindSetting: number | null) => ({ grinderId, grindSetting }) as Parameters<typeof keptOverSuggestion>[1];

  it("drops a repeat's or proposal's grind for the same grinder", () => {
    expect(keptOverSuggestion(held, p('g1', 85))).toBeNull();
  });

  it('keeps it when the suggestion has no grind, or is for another grinder', () => {
    expect(keptOverSuggestion(held, p('g1', null))).toBe(held);
    expect(keptOverSuggestion(held, p('g2', 85))).toBe(held);
    expect(keptOverSuggestion(null, p('g1', 85))).toBeNull();
  });
});

describe('chooseGrind', () => {
  const params = startingParameters(suggestion())!; // 22 on the C40
  it('a suggestion asked for this grinder comes first', () => {
    expect(chooseGrind({ lastSetting: 20, suggestion: params, grinderId: 'c40', recipe })).toEqual({ value: '22', source: 'suggestion' });
  });
  it("then the last setting, when the suggestion is for another grinder or has none", () => {
    expect(chooseGrind({ lastSetting: 20, suggestion: params, grinderId: 'ode' })).toEqual({ value: '20', source: 'last' });
    const none = startingParameters(suggestion({ grindSetting: null }))!;
    expect(chooseGrind({ lastSetting: 20, suggestion: none, grinderId: 'c40' })).toEqual({ value: '20', source: 'last' });
    expect(chooseGrind({ lastSetting: null, suggestion: params, grinderId: '' })).toEqual({ value: '', source: 'none' });
  });
  it("then the recipe's approximate starting point for this grinder, else nothing", () => {
    expect(chooseGrind({ lastSetting: null, suggestion: null, grinderId: 'c40', recipe })).toEqual({ value: '19', source: 'recipe' });
    expect(chooseGrind({ lastSetting: null, suggestion: null, grinderId: 'ode', recipe })).toEqual({ value: '', source: 'none' });
    expect(chooseGrind({ lastSetting: null, suggestion: null, grinderId: '', recipe })).toEqual({ value: '', source: 'none' });
  });
  it("GRIND-DIAL-24: skips old settings the grinder's dial can't read", () => {
    const grinder = { ...PLAIN_DIAL, dialStyle: 'turns' as const, clicksPerTurn: 60, startingSetting: 162, startingPoints: [{ method: 'filter' as const, style: null, setting: 2.75 }] };
    const old = { ...recipe, grindSettings: recipe.grindSettings.map((g) => ({ ...g, setting: 2.75 })) };
    expect(chooseGrind({ lastSetting: null, suggestion: { ...params, grindSetting: 2.75 }, grinderId: 'c40', recipe: old, grinder, kind: 'filter' })).toEqual({ value: '2.42', source: 'grinder' });
  });
  it("falls back to the grinder's own starting point: its style's, its method's, then its general one", () => {
    const grinder = { ...PLAIN_DIAL, startingSetting: 20, startingPoints: [{ method: 'espresso' as const, style: null, setting: 8 }, { method: 'filter' as const, style: 'cold_brew' as const, setting: 30 }] };
    const pick = (kind: 'filter' | 'espresso', style: 'cold_brew' | 'pour_over' | 'standard' | null) =>
      chooseGrind({ lastSetting: null, suggestion: null, grinderId: 'ode', recipe, grinder, kind, style });
    expect(pick('filter', 'cold_brew')).toEqual({ value: '30', source: 'grinder' });
    expect(pick('filter', 'pour_over')).toEqual({ value: '20', source: 'grinder' });
    expect(pick('espresso', 'standard')).toEqual({ value: '8', source: 'grinder' });
    // The recipe's own starting point for the grinder comes first.
    expect(chooseGrind({ lastSetting: null, suggestion: null, grinderId: 'c40', recipe, grinder, kind: 'filter', style: null })).toEqual({ value: '19', source: 'recipe' });
    expect(chooseGrind({ lastSetting: null, suggestion: null, grinderId: 'ode', recipe, grinder: { ...PLAIN_DIAL, startingSetting: null, startingPoints: null }, kind: 'filter', style: null }).source).toBe('none');
  });
  it("GRIND-DIAL-10: every source is written the way the grinder's dial does", () => {
    const k6 = { ...PLAIN_DIAL, dialStyle: 'turns' as const, clicksPerTurn: 60, startingSetting: 125, startingPoints: null };
    const pick = (over: Partial<Parameters<typeof chooseGrind>[0]>) => chooseGrind({ lastSetting: null, suggestion: null, grinderId: 'c40', grinder: k6, ...over });
    expect(pick({ suggestion: startingParameters(suggestion({ grindSetting: 162 }))! })).toEqual({ value: '2.42', source: 'suggestion' });
    expect(pick({ lastSetting: 124 })).toEqual({ value: '2.04', source: 'last' });
    expect(pick({ recipe })).toEqual({ value: '0.19', source: 'recipe' });
    expect(pick({})).toEqual({ value: '2.05', source: 'grinder' });
  });
  it('keeps a setting of 0 and decimals', () => {
    expect(chooseGrind({ lastSetting: 0, suggestion: null, grinderId: 'c40' })).toEqual({ value: '0', source: 'last' });
    expect(chooseGrind({ lastSetting: 4.25, suggestion: null, grinderId: 'c40' }).value).toBe('4.25');
  });
});
