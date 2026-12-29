import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import type { Brewer, MethodKind, Recipe, RecipeStep, StepFields } from '../api/types';
import type { RecipeInput } from '../api/recipes';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { useWorkspaceStore } from '../stores/workspace';
import RecipeFormView from './RecipeFormView.vue';

// The whole recipe form with a fake server: what it shows and what it saves.
const brewer = (kind: MethodKind, fields: Partial<Brewer> = {}) => ({ id: kind, name: kind, kind, archivedAt: null, finishOffsetSec: null, groundsRetention: null, ...fields }) as Brewer;
const step = (fields: Partial<StepFields>): StepFields => ({
  stepType: 'pour', label: null, durationSec: 30, advance: 'auto', targetWaterGrams: null, targetTempC: null,
  pressureBar: null, pressureEndBar: null, flowRate: null, flowEndRate: null, scalesWithBatch: false,
  kettleSetC: null, pourStyle: null, pourRateGs: null, noteBefore: null, noteAfter: null, ...fields,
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
    firstDropMinSec: null, firstDropMaxSec: null, finishOffsetSec: null, steepMinHours: null, steepMaxHours: null, steepTemp: null, dilutionRatio: null, dilutionWith: null,
    flowUnit: 'g_s', stepTimeScaling: null, stepTempsFollowBrew: false, defaultGrinderId: null, defaultVesselId: null, ...fields,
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

async function open(path: string, recipes: Recipe[], brewers: Brewer[] = [brewer('filter'), brewer('espresso')]) {
  const styles = [{ id: 'cold', kind: 'filter', name: 'Cold brew', position: 0, hidden: false, builtin: 'cold_brew', brewsLike: 'cold_brew' }];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method === 'GET' || !init.method) return Response.json({ recipes, brewers, styles, grinders: [], tools: [], vessels: [], brewLogs: [] });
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
