import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { type Dial, PLAIN_DIAL } from '../lib/grindDial';
import { useWorkspaceStore } from '../stores/workspace';
import RecipesView from './RecipesView.vue';

const K6: Dial = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 };
const JX: Dial = { dialStyle: 'numbers', clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
const RECIPE = {
  id: 'r1', name: 'House', brewer: { id: 'v60', name: 'V60', kind: 'filter' }, parent: null, variants: [], style: null, steps: [], prepToolIds: [], archivedAt: null, createdAt: '2026-12-01T08:00:00.000Z',
  targetDoseGrams: 15, targetWaterGrams: 250, targetIceGrams: null, targetTempC: 94, expectedYieldGrams: null, expectedFinishMinSec: null, expectedFinishMaxSec: null, defaultGrinderId: null,
  grindSettings: [{ grinderId: 'jx', grinderName: 'JX', setting: 34, ...JX }, { grinderId: 'k6', grinderName: 'K6', setting: 162, ...K6 }, { grinderId: 'c40', grinderName: 'C40', setting: 20.5, ...PLAIN_DIAL }],
};

afterEach(() => vi.unstubAllGlobals());

it("GRIND-DIAL-10: the recipe list writes each starting point on its grinder's dial", async () => {
  localStorage.clear();
  setActivePinia(createPinia());
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
  workspaces.select('w1');
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ recipes: [RECIPE], brewers: [] })));
  const page = mount(RecipesView, { global: { stubs: { AppHeader: true, RouterLink: true, MenuTabs: true, ListDataBar: true } } });
  await flushPromises();
  await page.get('button.data-row').trigger('click'); // its details
  expect(page.text()).toContain('Grind ≈ 1.9.1 on JX · 2.42 on K6 · 20.5 on C40');
});
