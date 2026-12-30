import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { ExperimentInput } from '../api/experiments';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { type Dial, PLAIN_DIAL } from '../lib/grindDial';
import { useWorkspaceStore } from '../stores/workspace';
import ExperimentNewView from './ExperimentNewView.vue';
import ExperimentView from './ExperimentView.vue';

// A run's page and the page that starts one, with a fake server: grind
// settings in the dial's style (docs/specs/features/F-GRIND-DIAL.md).
const K6: Dial = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 };
const JX: Dial = { dialStyle: 'numbers', clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
const V60 = { id: 'v60', name: 'V60', kind: 'filter' };
const RECIPE = { id: 'r1', name: 'House', brewer: V60, archivedAt: null, targetDoseGrams: 15, targetWaterGrams: 250, targetTempC: 94, expectedYieldGrams: null, defaultGrinderId: null };
const GRINDERS = [{ id: 'k6', name: 'K6', ...K6 }, { id: 'jx', name: 'JX', ...JX }, { id: 'c40', name: 'C40', ...PLAIN_DIAL }].map((g) => ({ ...g, archivedAt: null }));
const TEMPLATE = { key: 'grind', name: 'Grind', variable: 'grind', modes: ['sideBySide'], evidence: 'expert', expect: '', hold: '', researchKeys: [], options: [{ key: 'a', label: 'One step finer', grindSteps: -1 }, { key: 'b', label: 'Base grind', grindSteps: 0 }] };
const RUN = {
  id: 'e1', userId: 'u1', templateKey: 'grind', templateId: null, name: 'Grind', variable: 'grind', mode: 'sideBySide', blind: false, status: 'open', preferredOption: null, note: null, concludedAt: null,
  createdAt: '2026-12-01T08:00:00.000Z', bean: { id: 'b1', roasterName: 'Onyx', beanName: 'Geometry', roastDate: null }, brewer: V60, recipe: null, grinder: { id: 'k6', name: 'K6', ...K6 },
  baseline: { tempC: null, ratio: null, doseGrams: null, grindSetting: 162, waterProfile: null }, variationOf: null, options: TEMPLATE.options, brewCount: 2,
};
const cup = (id: string, experimentOption: string, actualGrindSetting: number, grinder: object | null) => ({
  id, timestamp: '2026-12-01T09:00:00.000Z', userId: 'u1', experimentOption, experimentCountsAsBrew: false, rating: null, sweetness: null, acidity: null, body: null, bitterness: null, clarity: null, tastingNotes: null,
  actualDoseGrams: 15, actualWaterGrams: 250, actualYieldGrams: null, actualTempC: null, actualTimeSec: 150, actualGrindSetting, grindRpm: null, grinderId: null, grinder, waterProfileId: null, recipeId: null, tdsPercent: null,
});

let sent: ExperimentInput | null;
let lastSetting: { grindSetting: number } | null;
beforeEach(() => {
  sent = null;
  lastSetting = null;
  localStorage.clear();
  setActivePinia(createPinia());
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
  workspaces.select('w1');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      sent = JSON.parse(init.body as string);
      return Response.json({ experiment: RUN });
    }
    if (url.includes('last-setting')) return Response.json({ lastSetting });
    return Response.json({
      recipes: [RECIPE], brewers: [{ ...V60, archivedAt: null }], grinders: GRINDERS, beans: [{ ...RUN.bean, archivedAt: null }], waterProfiles: [], builtIn: [TEMPLATE], templates: [],
      experiment: RUN, experiments: [], brews: [cup('c1', 'a', 161, { id: 'k6', name: 'K6', ...K6 }), cup('c2', 'b', 20.5, null)],
    });
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function open(view: Component, path = '/', props = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: view }, { path: '/run/:id', name: 'experiment', component: view }] });
  await router.push(path);
  const page = mount(view, { props, global: { plugins: [router], stubs: { AppHeader: true, RouterLink: true, DeleteSection: true } } });
  await flushPromises();
  return page;
}

it("GRIND-DIAL-10: a run writes its base grind and each cup's on that grinder's dial", async () => {
  const text = (await open(ExperimentView, '/', { id: 'e1' })).text();
  expect(text).toContain('grind 2.42 on K6');
  expect(text).toContain('grind 2.41');
  expect(text).toContain('grind 20.5');
});

it("GRIND-DIAL-11 to 13: the base grind is typed on the grinder's dial, and never read on another", async () => {
  const page = await open(ExperimentNewView, '/?template=grind');
  const grind = () => (page.get('#base-grind').element as HTMLInputElement).value;
  const start = async () => {
    await page.get('form').trigger('submit');
    await flushPromises();
  };
  await page.get('#exp-bean').setValue('b1');
  await page.get('#base-grinder').setValue('k6');
  expect(page.get('#base-grind').attributes('aria-required')).toBe('true');
  await page.get('#base-grind').setValue('2.75');
  await start();
  expect(sent).toBeNull();
  expect(page.findAll('.field-error').map((e) => e.text())).toEqual(['Clicks go from 0 to 59']);
  await page.get('#base-grind').setValue('2,42');
  expect(page.get('#base-grind-reading').text()).toBe('2 turns, 42 clicks');
  await page.get('#base-grinder').setValue('c40');
  expect(grind()).toBe('');
  await page.get('#base-grinder').setValue('k6');
  expect(grind()).toBe('2,42');
  await start();
  expect(sent).toMatchObject({ grinderId: 'k6', baseline: { grindSetting: 162 } });
});

it('GRIND-DIAL-10: the last setting, and a variation, fill in the base grind on the dial', async () => {
  lastSetting = { grindSetting: 34 };
  const page = await open(ExperimentNewView, '/?template=grind');
  await page.get('#exp-recipe').setValue('r1');
  await page.get('#base-grinder').setValue('jx');
  await flushPromises();
  expect((page.get('#base-grind').element as HTMLInputElement).value).toBe('1.9.1');

  const variation = await open(ExperimentNewView, '/?from=e1');
  expect((variation.get('#base-grind').element as HTMLInputElement).value).toBe('2.42');
  await variation.get('form').trigger('submit');
  await flushPromises();
  expect(sent).toMatchObject({ variationOfId: 'e1', grinderId: 'k6', baseline: { grindSetting: 162 } });
});
