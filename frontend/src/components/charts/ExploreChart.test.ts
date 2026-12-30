import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { DEFAULT_WORKSPACE_SETTINGS } from '../../composables/usePreferences';
import type { ExplorePicks } from '../../composables/useExplore';
import { provideStats } from '../../composables/useStats';
import { PLAIN_DIAL } from '../../lib/grindDial';
import { useWorkspaceStore } from '../../stores/workspace';
import ExploreChart from './ExploreChart.vue';

// Explore with a fake server and the drawing left out: what the grind is written as.
const GRINDERS = [{ id: 'k6', name: 'K6', ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 }, { id: 'c40', name: 'C40', ...PLAIN_DIAL }];
const brew = (grinderId: string, grindSetting: number, rating: number) => ({ id: `${grinderId}${grindSetting}`, timestamp: '2026-12-20T08:00:00.000Z', utcOffsetMinutes: 0, grinderId, grindSetting, doseGrams: 15, rating });
const BREWS = [brew('k6', 162, 4), brew('k6', 165, 3), brew('c40', 20.5, 5)];
beforeEach(() => setActivePinia(createPinia()));
afterEach(() => vi.unstubAllGlobals());

async function open(picks: ExplorePicks) {
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: { ...DEFAULT_WORKSPACE_SETTINGS }, createdAt: '' }];
  workspaces.select('w1');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('charts') ? { charts: [], layout: {} } : { brews: BREWS, beans: [], experimentCups: [], lookups: { grinders: GRINDERS, brewers: [] } })));
  const Page = defineComponent({ setup: () => (provideStats(), () => h(ExploreChart, { picks })) });
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', name: 'stats-explore', component: Page }] });
  await router.push('/');
  const page = mount(Page, { global: { plugins: [router], stubs: { StatsChart: true } } });
  await flushPromises();
  return { rows: (page.getComponent({ name: 'ChartCard' }).props('table') as { rows: unknown[][] }).rows, chart: page.getComponent({ name: 'StatsChart' }) };
}
type Format = (n: number) => string;

it('GRIND-DIAL-16: a dial with turns on either axis is spaced by clicks and written as the dial does', async () => {
  const onX = await open({ x: 'grind', y: 'rating', grinder: 'k6' });
  expect(onX.chart.props('points')).toEqual([{ label: 'Brews', data: [{ x: 162, y: 4 }, { x: 165, y: 3 }] }]);
  expect([(onX.chart.props('formatX') as Format)(120), onX.chart.props('wholeX'), onX.chart.props('whole')]).toEqual(['2.00', true, false]);
  expect(onX.rows).toEqual([['2.42 (162 clicks)', '4'], ['2.45 (165 clicks)', '3']]);
  const onY = await open({ x: 'rating', y: 'grind', grinder: 'k6' });
  expect([(onY.chart.props('format') as Format)(120), onY.chart.props('wholeX'), onY.chart.props('whole')]).toEqual(['2.00', false, true]);
});

it('GRIND-DIAL-16: an average setting is rounded to a whole click', async () => {
  const { rows } = await open({ x: 'grinder', y: 'grind', grinder: 'k6' });
  expect(rows).toEqual([['K6', '2.44 (164 clicks)', 2]]);
});

it('GRIND-DIAL-17: a plain number grinder is written as before', async () => {
  const { rows, chart } = await open({ x: 'grind', y: 'rating', grinder: 'c40' });
  expect([rows, (chart.props('formatX') as Format)(20.5), chart.props('wholeX')]).toEqual([[['20.5', '5']], '20.5', false]);
});
