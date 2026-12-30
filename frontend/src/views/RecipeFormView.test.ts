import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import type { Brewer, Grinder, MethodKind, Recipe, RecipeStep, StepFields } from '../api/types';
import type { RecipeInput } from '../api/recipes';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { type Dial, PLAIN_DIAL } from '../lib/grindDial';
import { useChatProposalStore } from '../stores/chatProposal';
import { useWorkspaceStore } from '../stores/workspace';
import RecipeFormView from './RecipeFormView.vue';

// The whole recipe form with a fake server: what it shows and what it saves.
const brewer = (kind: MethodKind, fields: Partial<Brewer> = {}) => ({ id: kind, name: kind, kind, archivedAt: null, finishOffsetSec: null, startTrigger: null, groundsRetention: null, ...fields }) as Brewer;
const step = (fields: Partial<StepFields>): StepFields => ({
  stepType: 'pour', label: null, durationSec: 30, advance: 'auto', targetWaterGrams: null, targetTempC: null,
  pressureBar: null, pressureEndBar: null, flowRate: null, flowEndRate: null, scalesWithBatch: false,
  kettleSetC: null, pourStyle: null, pourRateGs: null, noteBefore: null, noteAfter: null, records: null, tempOffsetC: null, kettleOffsetC: null, ...fields,
});
const STEPS = [
  step({ stepType: 'prep', label: 'Rinse', durationSec: null }),
  step({ stepType: 'bloom', targetWaterGrams: 45, noteBefore: 'Close switch' }),
  step({ targetWaterGrams: 250, durationSec: 60, pourStyle: 'spiral', scalesWithBatch: true }),
];
const recipe = (fields: Partial<Recipe> = {}) =>
  ({
    id: 'r1', name: 'House', brewer: brewer('filter'), parent: null, variants: [], style: null, steps: STEPS as RecipeStep[], prepToolIds: [], grindSettings: [], archivedAt: null,
    targetDoseGrams: 15, targetWaterGrams: 250, targetIceGrams: null, targetTempC: 94, expectedYieldGrams: 220, expectedFinishMinSec: null, expectedFinishMaxSec: null,
    firstDropMinSec: null, firstDropMaxSec: null, finishOffsetSec: null, startTrigger: null, steepMinHours: null, steepMaxHours: null, steepTemp: null, dilutionRatio: null, dilutionWith: null,
    flowUnit: 'g_s', stepTimeScaling: null, defaultGrinderId: null, defaultVesselId: null, ...fields,
  }) as Recipe;

let saved: RecipeInput | null;
beforeEach(() => {
  saved = null;
  localStorage.clear();
  setActivePinia(createPinia());
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
  workspaces.select('w1');
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

async function open(path: string, recipes: Recipe[], brewers: Brewer[] = [brewer('filter'), brewer('espresso')], grinders: Grinder[] = []) {
  const styles = [{ id: 'cold', kind: 'filter', name: 'Cold brew', position: 0, hidden: false, builtin: 'cold_brew', brewsLike: 'cold_brew' }];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method === 'GET' || !init.method) return Response.json({ recipes, brewers, styles, grinders, tools: [], vessels: [], brewLogs: [] });
    saved = JSON.parse(init.body as string);
    return Response.json({ recipe: recipes[0] });
  }));
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/recipes', name: 'recipes', component: { template: '<p />' } },
      { path: '/recipes/new', component: RecipeFormView },
      { path: '/recipes/:id', component: RecipeFormView, props: true },
    ],
  });
  await router.push(path);
  const page = mount(RouterView, { global: { plugins: [router], stubs: { AppHeader: true, RouterLink: true, DeleteSection: true, QuickEntryListDialog: true } }, attachTo: document.body });
  await flushPromises();
  const press = async (label: string) => {
    await page.findAll('button').find((b) => b.text() === label || b.attributes('aria-label') === label)!.trigger('click');
    await flushPromises();
  };
  const save = async () => {
    await page.get('form').trigger('submit');
    await flushPromises();
  };
  return { page, press, save };
}
const kinds = () => saved?.steps.map((s) => s.stepType);

it('recipe steps: saves them back as they were', async () => {
  const { page, save } = await open('/recipes/r1', [recipe()]);
  expect(page.findAll('.step')).toHaveLength(3);
  expect(page.get('.amount').text()).toBe('+45 g');
  await save();
  expect(saved?.steps).toEqual(STEPS);
});

it('recipe steps: adds, inserts, moves and removes them', async () => {
  const { page, press, save } = await open('/recipes/r1', [recipe()]);
  await press('Add step');
  expect((page.get('#step-water-3').element as HTMLInputElement).value).toBe('250'); // from the last pour
  await press('Add prep step');
  expect(document.activeElement?.id).toBe('step-label-1'); // after the other prep steps
  await page.get('#step-label-1').setValue('Preheat');
  await press('Add a step between steps 3 and 4');
  expect(page.get('[aria-live="polite"].visually-hidden').text()).toBe('Step added at position 4 of 6');
  await page.get('#step-type-3').setValue('wait');
  await page.get('#step-time-3').setValue('0:20');
  await press('Remove step 6');
  await page.get('[data-handle-index="1"]').trigger('keydown', { key: 'ArrowUp' });
  await flushPromises();
  expect(page.get('[aria-live="polite"].visually-hidden').text()).toBe('Step moved to position 1 of 5');
  expect((document.activeElement as HTMLElement).dataset.handleIndex).toBe('0');
  await save();
  expect(kinds()).toEqual(['prep', 'prep', 'bloom', 'wait', 'pour']);
  expect(saved?.steps[0]?.label).toBe('Preheat');
});

it('POUR-RATE-1 to 3, 6: works out a pour rate, warns about a typed one that is too slow, and still saves it', async () => {
  const { page, save } = await open('/recipes/r1', [recipe()]);
  const rate = page.get('#step-pour-rate-2');
  const line = (i: number) => page.find(`#step-pour-rate-note-${i}`);
  expect(rate.attributes('placeholder')).toBe('≈ 3.4'); // +205 g in 1:00
  expect(line(2).exists()).toBe(false);
  expect(line(1).text()).toBe('Looks like this time includes waiting'); // +45 g in 0:30
  await rate.setValue('3');
  expect(line(2).text()).toBe('Too slow: +205 g in 1:00 needs at least 3.4 g/s');
  await page.get('#step-pour-rate-1').setValue('x');
  expect(line(1).exists()).toBe(false);
  await page.get('#step-pour-rate-1').setValue('');
  expect(page.get('#step-type-1').findAll('option').map((o) => o.text())).toContain('Bloom pour');
  expect(page.get('#step-time-note-1').text()).toBe('Just the pour. Add a Wait step for the rest of the bloom.');
  await save();
  expect(saved?.steps[2]?.pourRateGs).toBe(3);
});

it('PREP-WEIGH-1, 2: a prep step can record Beans in or Grounds out, each once, and a duplicate keeps it', async () => {
  const weighed = [step({ stepType: 'prep', label: 'Weigh', records: 'beans_in' }), ...STEPS];
  const { page, save } = await open('/recipes/new?from=r1', [recipe({ steps: weighed as RecipeStep[] })]);
  const select = page.get('#step-records-0');
  expect((select.element as HTMLSelectElement).value).toBe('beans_in');
  expect(select.findAll('option').map((o) => o.text())).toEqual(['Nothing', 'Beans in', 'Grounds out']);
  expect(page.find('#step-records-2').exists()).toBe(false); // the bloom
  await page.get('#step-records-1').setValue('beans_in');
  expect(page.findAll('.step')[1]!.text()).toContain('Only one step can record Beans in');
  await save();
  expect(saved).toBeNull();
  await page.get('#step-records-1').setValue('grounds_out');
  await save();
  expect(saved?.steps.map((s) => s.records)).toEqual(['beans_in', 'grounds_out', null, null]);
});

it('PREP-WEIGH-1: Records can be hidden, but shows on a recipe that uses it', async () => {
  useWorkspaceStore().workspaces[0]!.settings = { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields: ['recipe.stepRecords'] };
  for (const [records, shows] of [[null, false], ['grounds_out', true]] as const) {
    const { page } = await open('/recipes/r1', [recipe({ steps: [step({ stepType: 'prep', label: 'Weigh', records })] as RecipeStep[] })]);
    expect(page.find('#step-records-0').exists(), `${records}`).toBe(shows);
    page.unmount();
  }
});

it('recipe steps: the first one of a new recipe is a bloom of 3 times the dose, or full pressure for espresso', async () => {
  for (const [kind, first] of [['filter', { stepType: 'bloom', targetWaterGrams: 45 }], ['espresso', { stepType: 'pressure', advance: 'first_drop' }]] as const) {
    const { page, press, save } = await open('/recipes/new', []);
    await page.get('#name').setValue('New');
    await page.get('#method').setValue(kind);
    await page.get('#dose').setValue('15');
    await page.get(kind === 'filter' ? '#water' : '#expected-yield').setValue(kind === 'filter' ? '250' : '36');
    await press('Add step');
    await save();
    expect(saved?.steps, kind).toMatchObject([first]);
    page.unmount();
  }
});

it('SCALE-START-7: the start trigger is saved, and "Use default" as null', async () => {
  const { page, save } = await open('/recipes/r1', [recipe({ startTrigger: 'lift' })]);
  const select = page.get('#start-trigger');
  expect((select.element as HTMLSelectElement).value).toBe('lift');
  expect(select.findAll('option').map((o) => o.text())).toEqual(['Use default', 'Start button', 'Weight rises', 'Weight drops', 'Either']);
  await select.setValue('either');
  await save();
  expect(saved?.startTrigger).toBe('either');
  page.unmount();
  const again = await open('/recipes/r1', [recipe({ startTrigger: 'lift' })]);
  await again.page.get('#start-trigger').setValue('');
  await again.save();
  expect(saved?.startTrigger).toBeNull();
});

it('SCALE-START-7: a duplicate, a variant of its original, keeps the start trigger', async () => {
  const { save } = await open('/recipes/new?from=r1', [recipe({ startTrigger: 'lift' })]);
  await save();
  expect(saved).toMatchObject({ name: 'House (copy)', parentRecipeId: 'r1', startTrigger: 'lift' });
});

it('SCALE-START-10: only filter recipes that use the timer have a start trigger', async () => {
  const { page, save } = await open('/recipes/r1', [recipe({ startTrigger: 'lift' })]);
  await page.get('#method').setValue('espresso');
  expect(page.find('#start-trigger').exists()).toBe(false);
  await page.get('#method').setValue('filter');
  expect(page.find('#start-trigger').exists()).toBe(true);
  await page.get('#style').setValue('cold');
  expect(page.find('#start-trigger').exists()).toBe(false);
  await save();
  expect(saved?.startTrigger).toBeNull();
});

it('the start trigger can be hidden, but shows on a recipe that has one', async () => {
  useWorkspaceStore().workspaces[0]!.settings = { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields: ['recipe.startTrigger'] };
  for (const [startTrigger, shows] of [[null, false], ['button', true]] as const) {
    const { page } = await open('/recipes/r1', [recipe({ startTrigger })]);
    expect(page.find('#start-trigger').exists(), `${startTrigger}`).toBe(shows);
    page.unmount();
  }
});

it("STEP-TEMPS-14, 16: a step that doesn't pour has no Pour temp, and changing to one leaves the value out", async () => {
  const { page, save } = await open('/recipes/r1', [recipe()]);
  expect(page.find('#step-temp-0').exists()).toBe(false); // prep
  await page.get('#step-temp-2').setValue('93');
  await page.get('#step-type-2').setValue('wait');
  expect(page.find('#step-temp-2').exists()).toBe(false);
  expect(page.find('#step-kettle-2').exists()).toBe(true);
  await page.get('#step-type-2').setValue('other');
  expect((page.get('#step-temp-2').element as HTMLInputElement).value).toBe('93'); // back again
  await page.get('#step-type-2').setValue('wait');
  await save();
  expect(saved?.steps[2]).toMatchObject({ stepType: 'wait', targetTempC: null, kettleSetC: null });
});

const FOLLOWING = [step({ stepType: 'bloom', targetWaterGrams: 45, tempOffsetC: -6 }), step({ stepType: 'wait', kettleOffsetC: 0 }), step({ targetWaterGrams: 250, targetTempC: 80 })] as RecipeStep[];
const valueOf = (page: Awaited<ReturnType<typeof open>>['page'], id: string) => (page.get(id).element as HTMLInputElement).value;

it('STEP-TEMPS-1, 2, 6, 11: signed numbers follow the target, with the result under the box', async () => {
  const { page, save } = await open('/recipes/r1', [recipe({ targetTempC: 92, steps: FOLLOWING })]);
  expect([valueOf(page, '#step-temp-0'), valueOf(page, '#step-kettle-1'), valueOf(page, '#step-temp-2')]).toEqual(['−6', '+0', '80']);
  expect([page.get('#step-temp-note-0').text(), page.get('#step-kettle-note-1').text()]).toEqual(['= 86 °C', '= 92 °C']);
  expect(page.find('#step-temp-note-2').exists()).toBe(false);
  expect(page.get('#step-temp-0').attributes('inputmode')).toBeUndefined();
  expect(page.get('#step-kettle-0').attributes('inputmode')).toBeUndefined();
  expect(page.text()).not.toContain('Step temps follow');
  await page.get('#temp').setValue('89');
  expect(page.get('#step-temp-note-0').text()).toBe('= 83 °C');
  await page.get('#step-temp-2').setValue('+2');
  await save();
  expect(saved).toMatchObject({ targetTempC: 89 });
  expect(saved).not.toHaveProperty('stepTempsFollowBrew');
  expect(saved?.steps.map((s) => [s.targetTempC, s.tempOffsetC, s.kettleSetC, s.kettleOffsetC])).toEqual([[null, -6, null, null], [null, null, null, 0], [null, 2, null, null]]);
});

it('STEP-TEMPS-3: clearing the target while steps follow it is an error, and a hidden target shows', async () => {
  useWorkspaceStore().workspaces[0]!.settings = { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields: ['recipe.temp'] };
  const { page, save } = await open('/recipes/r1', [recipe({ targetTempC: null, steps: [step({ stepType: 'bloom', targetWaterGrams: 45 })] as RecipeStep[] })]);
  expect(page.find('#temp').exists()).toBe(false);
  await page.get('#step-temp-0').setValue('-6');
  expect(page.text()).toContain("Enter the recipe's water temp first");
  await save();
  expect(saved).toBeNull();
  await page.get('#temp').setValue('92');
  await save();
  expect(saved).toMatchObject({ targetTempC: 92, steps: [{ targetTempC: null, tempOffsetC: -6 }] });
});

it('STEP-TEMPS-3: a cold brew style, which has no water temp, asks for a fixed temperature', async () => {
  const { page, save } = await open('/recipes/r1', [recipe({ steps: FOLLOWING })]);
  await page.get('#style').setValue('cold');
  expect(page.find('#temp').exists()).toBe(false);
  expect(page.text()).toContain('This style has no water temp');
  await save();
  expect(saved).toBeNull();
});

it('STEP-TEMPS-13: the link turns fixed step temps into offsets, and only shows when there are any', async () => {
  const LINK = 'Make step temps follow the target';
  const { page, press, save } = await open('/recipes/r1', [recipe({ targetTempC: 94, steps: [step({ stepType: 'bloom', targetWaterGrams: 45, targetTempC: 85 }), step({ stepType: 'wait', kettleSetC: 94 })] as RecipeStep[] })]);
  await page.get('#temp').setValue('');
  expect(page.text()).not.toContain(LINK);
  await page.get('#temp').setValue('94');
  await press(LINK);
  expect(saved).toBeNull();
  expect([valueOf(page, '#step-temp-0'), valueOf(page, '#step-kettle-1')]).toEqual(['−9', '+0']);
  expect(page.text()).not.toContain(LINK);
  await save();
  expect(saved?.steps.map((s) => [s.tempOffsetC, s.kettleOffsetC])).toEqual([[-9, null], [null, 0]]);
});

it('STEP-TEMPS-23: a proposal keeps following steps following, or fixes them when it removes the target', async () => {
  const change = (changes: object) => useChatProposalStore().give({ kind: 'recipeChange', title: 'Cooler', why: 'w', state: 'open', recipeId: 'r1', recipeLabel: 'House', changes });
  const bloom = { stepType: 'bloom' as const, label: null, durationSec: 30, targetWaterGrams: 45, targetTempC: 85, pressureBar: null, flowRate: null };
  change({ targetTempC: 90, steps: [bloom] });
  const first = await open('/recipes/r1?proposal', [recipe({ targetTempC: 92, steps: FOLLOWING })]);
  expect(valueOf(first.page, '#step-temp-0')).toBe('−5');
  expect(first.page.get('#step-temp-note-0').text()).toBe('= 85 °C');
  first.page.unmount();
  change({ targetTempC: null });
  const { page, save } = await open('/recipes/r1?proposal', [recipe({ targetTempC: 92, steps: FOLLOWING })]);
  expect([valueOf(page, '#step-temp-0'), valueOf(page, '#step-kettle-1'), valueOf(page, '#step-temp-2')]).toEqual(['86', '92', '80']);
  await save();
  expect(saved).toMatchObject({ targetTempC: null, steps: [{ targetTempC: 86, tempOffsetC: null }, { kettleSetC: 92 }, { targetTempC: 80 }] });
});

it('STEP-TEMPS-15, 24: Set kettle to can be hidden, but shows on a recipe or a proposal that has one', async () => {
  useWorkspaceStore().workspaces[0]!.settings = { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields: ['recipe.stepKettleSet', 'recipe.stepTemp'] };
  for (const [kettleSetC, shows] of [[null, false], [90, true]] as const) {
    const { page } = await open('/recipes/r1', [recipe({ steps: [step({ stepType: 'wait', kettleSetC })] as RecipeStep[] })]);
    expect(page.find('#step-kettle-0').exists(), `${kettleSetC}`).toBe(shows);
    page.unmount();
  }
  const proposed = { stepType: 'wait' as const, label: null, durationSec: 20, targetWaterGrams: null, targetTempC: 90, pressureBar: null, flowRate: null };
  useChatProposalStore().give({ kind: 'recipeChange', title: 'Cooler', why: 'w', state: 'open', recipeId: 'r1', recipeLabel: 'House', changes: { steps: [proposed] } });
  const { page } = await open('/recipes/r1?proposal', [recipe()]);
  expect((page.get('#step-kettle-0').element as HTMLInputElement).value).toBe('90');
  expect(page.find('#step-temp-0').exists()).toBe(false);
});

const K6: Dial = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 };
const JX: Dial = { dialStyle: 'numbers', clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
const grinder = (id: string, dial: Dial, startingSetting: number | null = null) => ({ id, name: id, archivedAt: null, unavailableMethods: null, startingSetting, startingPoints: null, ...dial }) as unknown as Grinder;
const GRINDERS = [grinder('k6', K6), grinder('jx', JX, 34), grinder('c40', PLAIN_DIAL), grinder('ode', PLAIN_DIAL)];
const onGrinder = (id: string, dial: Dial, setting: number) => ({ grinderId: id, grinderName: id, setting, ...dial });
const setting = (page: Awaited<ReturnType<typeof open>>['page'], i = 0) => (page.get(`#grind-setting-${i}`).element as HTMLInputElement).value;

it("GRIND-DIAL-10 to 13: a starting point is shown, typed and saved on the grinder's dial", async () => {
  const house = recipe({ grindSettings: [onGrinder('c40', PLAIN_DIAL, 20.5), onGrinder('k6', K6, 162)] });
  const untouched = await open('/recipes/r1', [house], undefined, GRINDERS);
  await untouched.save();
  expect(saved?.grindSettings).toEqual([{ grinderId: 'c40', setting: 20.5 }, { grinderId: 'k6', setting: 162 }]);

  saved = null;
  const { page, press, save } = await open('/recipes/r1', [house], undefined, GRINDERS);
  expect([setting(page, 0), setting(page, 1)]).toEqual(['20.5', '2.42']);
  expect(page.find('#grind-setting-0-reading').exists()).toBe(false); // GRIND-DIAL-17
  expect(page.get('#grind-setting-1-reading').text()).toBe('2 turns, 42 clicks');
  await page.get('#grind-setting-1').setValue('2.75');
  await save();
  expect(saved).toBeNull();
  expect(page.findAll('.grind-row .field-error').map((e) => e.text())).toEqual(['Clicks go from 0 to 59']); // once
  await page.get('#grind-setting-1').setValue('2,4');
  await press('Add starting point'); // the JX, at its own starting point
  expect(setting(page, 2)).toBe('1.9.1');
  await save();
  expect(saved!.grindSettings).toEqual([{ grinderId: 'c40', setting: 20.5 }, { grinderId: 'k6', setting: 124 }, { grinderId: 'jx', setting: 34 }]);
});

it("GRIND-DIAL-11: another grinder in a row never reads the typed setting on its own dial", async () => {
  const { page, save } = await open('/recipes/r1', [recipe({ grindSettings: [onGrinder('k6', K6, 162)] })], undefined, GRINDERS);
  const pick = (id: string) => page.get('#grind-grinder-0').setValue(id);
  await pick('c40');
  expect(setting(page)).toBe('');
  await save();
  expect(saved).toBeNull();
  expect(page.get('.grind-row .field-error').text()).toBe('Enter a setting');
  await pick('jx'); // its own starting point
  expect(setting(page)).toBe('1.9.1');
  await pick('k6'); // a wrong pick undone brings it back
  expect(setting(page)).toBe('2.42');
  await pick('c40');
  await page.get('#grind-setting-0').setValue('20');
  await pick('ode'); // GRIND-DIAL-17: between plain numbers it stays, as before
  expect(setting(page)).toBe('20');
});
