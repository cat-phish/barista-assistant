import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { DEFAULT_WORKSPACE_SETTINGS } from '../../composables/usePreferences';
import { provideStats } from '../../composables/useStats';
import { PLAIN_DIAL, type Dial } from '../../lib/grindDial';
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

const K6: Dial = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 };
const JX: Dial = { dialStyle: 'numbers', clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };

async function open(hiddenFields: string[] = [], dials: Record<string, Dial> = {}) {
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields }, createdAt: '' }];
  workspaces.select('w1');
  const grinders = ['A', 'B', 'C', 'D'].map((name) => ({ id: name.toLowerCase(), name, ...(dials[name] ?? PLAIN_DIAL) }));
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

type Format = (n: number, series?: number) => string;
const scatter = (card: Awaited<ReturnType<typeof open>>['card']) => {
  const found = card('Grind setting against retention')!;
  const chart = found.getComponent({ name: 'StatsChart' });
  return { rows: (found.props('table') as { rows: unknown[][] }).rows, points: chart.props('points') as unknown, x: chart.props('formatX') as Format, whole: chart.props('wholeX') as boolean, title: chart.props('xTitle') as string };
};

it('GRIND-DIAL-16: spaced by total clicks, with the axis in the dial\'s style and the clicks beside it in the table', async () => {
  brews.push(brew('a', 15, 14.8, 162), brew('b', 15, 14.7, 119));
  const { rows, points, x, whole, title } = scatter((await open([], { A: K6, B: K6 })).card);
  expect(points).toEqual([{ label: 'A', data: [{ x: 162, y: 0.2 }] }, { label: 'B', data: [{ x: 119, y: 0.3 }] }]);
  expect([x(120), x(162, 0), whole, title]).toEqual(['2.00', '2.42', true, 'Grind setting']);
  expect(rows).toEqual([['A', '2.42 (162 clicks)', 0.2], ['B', '1.59 (119 clicks)', 0.3]]);
});

it('GRIND-DIAL-16: grinders with different dials share an axis of stored numbers, and each point is in its own style', async () => {
  brews.push(brew('a', 15, 14.8, 162), brew('b', 15, 14.7, 34), brew('c', 15, 14.7, 18.5));
  const { rows, x, whole, title } = scatter((await open([], { A: K6, B: JX })).card);
  expect([x(150), x(162, 0), x(34, 1), x(18.5, 2)]).toEqual(['150', '2.42', '1.9.1', '18.5']);
  expect([whole, title]).toEqual([false, 'Grind setting (clicks from zero on a dial with turns)']);
  expect(rows.map((r) => r[1])).toEqual(['2.42 (162 clicks)', '1.9.1 (34 clicks)', 18.5]);
});

it('GRIND-DIAL-17: plain number grinders chart as before', async () => {
  brews.push(brew('a', 15, 14.8, 20.25));
  const { rows, x, whole, title } = scatter((await open()).card);
  expect([x(20.25, 0), x(20.5), whole, title, rows]).toEqual(['20.25', '20.5', false, 'Grind setting', [['A', 20.25, 0.2]]]);
});
