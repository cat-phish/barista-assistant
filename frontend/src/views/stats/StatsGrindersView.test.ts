import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { DEFAULT_WORKSPACE_SETTINGS } from '../../composables/usePreferences';
import { provideStats } from '../../composables/useStats';
import { useWorkspaceStore } from '../../stores/workspace';
import StatsGrindersView from './StatsGrindersView.vue';

// The Grinders tab with a fake server and the drawing left out: which cards
// there are, and what each one plots.
let brews: Array<Record<string, unknown>>;
const brew = (grinderId: string | null, beanWeightInGrams: number | null, groundWeightOutGrams: number | null, grindSetting: number | null = 20) => ({
  id: `b${brews.length}`, timestamp: '2026-12-20T08:00:00.000Z', utcOffsetMinutes: 0, grinderId, beanWeightInGrams, groundWeightOutGrams, grindSetting, doseGrams: 15, rating: null,
});
beforeEach(() => {
  brews = [];
  setActivePinia(createPinia());
});
afterEach(() => vi.unstubAllGlobals());

async function open(hiddenFields: string[] = []) {
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields }, createdAt: '' }];
  workspaces.select('w1');
  const grinders = ['A', 'B', 'C', 'D'].map((name) => ({ id: name.toLowerCase(), name }));
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('charts') ? { charts: [], layout: {} } : { brews, beans: [], experimentCups: [], lookups: { grinders, brewers: [] } })));
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', name: 'stats-grinders', component: StatsGrindersView }] });
  await router.push('/');
  const Page = defineComponent({ setup: () => (provideStats(), () => h(StatsGrindersView)) });
  const page = mount(Page, { global: { plugins: [router], stubs: { StatsChart: true } } });
  await flushPromises();
  const card = (title: string) => page.findAllComponents({ name: 'ChartCard' }).find((c) => c.props('title') === title);
  return { card };
}

it('PREP-WEIGH-17, 18: a bar per grinder with its average grams and brews, the percentage in the table', async () => {
  brews.push(brew('a', 15, 14.8), brew('a', 15, 14.7), brew('a', 15, 14.6), brew('a', 15, null), brew('b', 18, 17.9), brew(null, 18, 17));
  const card = (await open()).card('Grinder retention')!;
  const chart = card.getComponent({ name: 'StatsChart' });
  expect(chart.props('labels')).toEqual(['A (3)', 'B (1)']);
  expect(chart.props('series')).toMatchObject([{ data: [0.3, 0.1] }]);
  expect(card.props('table')).toMatchObject({ rows: [['A', 0.3, 2, 3], ['B', 0.1, 0.6, 1]] });
});

it('PREP-WEIGH-19: grind setting against retention, a series for each of the three most used grinders', async () => {
  brews.push(brew('a', 15, 14.8, 20), brew('a', 15, 14.7, 22), brew('a', 15, 14.7, null), brew('b', 15, 14.9, 5), brew('b', 15, 14.9, 5), brew('c', 15, 14.5, 9), brew('c', 15, null, 9), brew('d', 15, 14.5, 9));
  const card = (await open()).card('Grind setting against retention')!;
  expect(card.getComponent({ name: 'StatsChart' }).props('points')).toEqual([
    { label: 'A', data: [{ x: 20, y: 0.2 }, { x: 22, y: 0.3 }] },
    { label: 'B', data: [{ x: 5, y: 0.1 }, { x: 5, y: 0.1 }] },
    { label: 'C', data: [{ x: 9, y: 0.5 }] },
  ]);
});

it('PREP-WEIGH-20: both hide with the grinder weights, the scatter with the grind setting too, and say when nothing counts', async () => {
  brews.push(brew('a', 15, null));
  const all = await open();
  expect(all.card('Grinder retention')!.text()).toContain('No brews with a grinder, beans in and grounds out yet.');
  expect(all.card('Grind setting against retention')!.text()).toContain('No brews with a grind setting');
  const noWeights = await open(['brew.grinderWeights']);
  expect([noWeights.card('Grinder retention'), noWeights.card('Grind setting against retention')]).toEqual([undefined, undefined]);
  const noGrind = await open(['brew.grind']);
  expect(noGrind.card('Grinder retention')).toBeDefined();
  expect(noGrind.card('Grind setting against retention')).toBeUndefined();
});
