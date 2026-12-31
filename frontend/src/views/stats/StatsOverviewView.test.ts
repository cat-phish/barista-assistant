import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type Component, defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { InsightChart, InsightLayout, StatsBrew } from '../../api/types';
import ChartPicker from '../../components/ChartPicker.vue';
import StatsTabs from '../../components/StatsTabs.vue';
import { DEFAULT_PREFERENCES, DEFAULT_WORKSPACE_SETTINGS } from '../../composables/usePreferences';
import { provideStats, type StatsContext } from '../../composables/useStats';
import { router as appRouter } from '../../router';
import { useAuthStore } from '../../stores/auth';
import { useWorkspaceStore } from '../../stores/workspace';
import StatsBrewsView from './StatsBrewsView.vue';
import StatsOverviewView from './StatsOverviewView.vue';
import StatsRecipesView from './StatsRecipesView.vue';

// Insights in easy mode (docs/specs/features/F-EASY-MODE.md) with a fake server
// and the drawing left out.
const LAYOUT: InsightLayout = { overview: { order: ['tile.grinders', 'grinders.share', 'tile.brews'], hidden: ['tile.photos'] }, recipes: { order: ['recipes.finish'] } };
const PINS: InsightChart[] = [
  { id: 'p1', kind: 'chart', tab: 'overview', chart: 'brews.total' },
  { id: 'p2', kind: 'chart', tab: 'overview', chart: 'grinders.share' },
  { id: 'p3', kind: 'chart', tab: 'overview', chart: 'recipes.finish' },
  { id: 'p4', kind: 'explore', tab: 'overview', x: 'dose', y: 'rating' },
  { id: 'p5', kind: 'explore', tab: 'brews', x: 'dose', y: 'rating' },
];
let brews: Array<Partial<StatsBrew>>;
let pins: InsightChart[];
let requests: Array<{ url: string; method: string }>;
const brew = (fields: Partial<StatsBrew> = {}) =>
  brews.push({
    id: `b${brews.length}`, timestamp: '2026-12-20T08:00:00.000Z', utcOffsetMinutes: 0, beanId: 'bean', recipeId: null, brewerId: null, methodId: null, styleId: null, grinderId: null, toolIds: [],
    problemIds: [], doseGrams: 15, waterGrams: 250, timeSec: 150, rating: null, quickTastes: null, forMe: true, guestIds: [], unnamedGuests: 0, servings: [], flavors: [], ...fields,
  });

beforeEach(() => {
  brews = [];
  pins = PINS;
  requests = [];
  setActivePinia(createPinia());
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    requests.push({ url, method: init?.method ?? 'GET' });
    return Response.json(url.includes('/stats/') ? { charts: pins, layout: LAYOUT } : { brews, beans: [], experimentCups: [], lookups: { grinders: [], brewers: [], recipes: [], guests: [] } });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function signIn(easyMode: boolean) {
  const auth = useAuthStore();
  auth.user = { id: 'u', email: 'a@example.com', displayName: 'A', isAdmin: false, preferences: { ...DEFAULT_PREFERENCES, easyMode } } as unknown as typeof auth.user;
  auth.checked = true;
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
  workspaces.select('w1');
  vi.spyOn(workspaces, 'ensureLoaded').mockResolvedValue(undefined);
}

async function open(view: Component, name: string, easyMode: boolean, query = '') {
  signIn(easyMode);
  const names = ['stats-overview', 'stats-brews', 'stats-beans', 'stats-methods', 'stats-recipes', 'stats-tools', 'stats-grinders', 'stats-explore', 'stats-recap', 'stats-experiments', 'stats-chat'];
  const router = createRouter({ history: createMemoryHistory(), routes: names.map((n) => ({ path: `/${n}`, name: n, component: view })) });
  await router.push(`/${name}${query}`);
  let stats!: StatsContext;
  const Page = defineComponent({ setup: () => ((stats = provideStats()), () => (stats.data.value ? h(view) : null)) });
  const page = mount(Page, { global: { plugins: [router], stubs: { StatsChart: true, ExploreChart: true, StatsFilters: true } } });
  await flushPromises();
  await vi.dynamicImportSettled();
  await flushPromises();
  const cards = () => page.findAll('.chart-card h2').map((t) => t.text());
  return { page, stats, cards };
}

it('EASY-MODE-35: the tabs in easy mode, and all of them in normal mode', async () => {
  const tabs = async (easy: boolean) => (await open(StatsTabs, 'stats-overview', easy)).page.findAll('a').map((a) => a.text());
  expect(await tabs(true)).toEqual(['Overview', 'Brews', 'Beans', 'Methods', 'Recipes', 'Recap', 'Chat']);
  expect(await tabs(false)).toEqual(['Overview', 'Brews', 'Beans', 'Methods', 'Recipes', 'Prep', 'Grinders', 'Explore', 'Recap', 'Experiments', 'Chat']);
});

it('EASY-MODE-35: the Overview leaves out what the hidden tabs put there', async () => {
  brew({ grinderId: 'g' });
  const tiles = (page: Awaited<ReturnType<typeof open>>['page']) => page.findAll('.tile h2').map((t) => t.text());
  const easy = await open(StatsOverviewView, 'stats-overview', true);
  expect(easy.cards()).toEqual(['Brews over time']);
  expect(easy.page.findAllComponents({ name: 'ExploreChart' })).toHaveLength(0);
  expect(tiles(easy.page)).not.toContain('Grinders used');
  expect(tiles(easy.page)).not.toContain('Prep tools used');
  const normal = await open(StatsOverviewView, 'stats-overview', false);
  expect(normal.cards()).toHaveLength(3);
  expect(normal.page.findAllComponents({ name: 'ExploreChart' })).toHaveLength(1);
  expect(tiles(normal.page)).toEqual(expect.arrayContaining(['Grinders used', 'Prep tools used']));
});

it('EASY-MODE-35: with only hidden charts added, the Overview says how to add one, without Explore', async () => {
  pins = PINS.slice(1, 4);
  const { page } = await open(StatsOverviewView, 'stats-overview', true);
  expect(page.get('.hint').text()).toBe('Add charts here with the pin on any chart.');
});

it('EASY-MODE-35: the Recipes tab leaves out the finish window; Explore charts added to a tab that stays do too', async () => {
  expect((await open(StatsRecipesView, 'stats-recipes', true)).cards()).not.toContain('Finish time against the window');
  expect((await open(StatsRecipesView, 'stats-recipes', false)).cards()).toContain('Finish time against the window');
  expect((await open(StatsBrewsView, 'stats-brews', true)).page.findAllComponents({ name: 'ExploreChart' })).toHaveLength(1);
});

it('EASY-MODE-35: the chat\'s chart picker offers no charts of hidden tabs', async () => {
  const groups = async (easy: boolean) => (await open(defineComponent({ setup: () => () => h(ChartPicker, { selected: [], full: false }) }), 'stats-chat', easy)).page.findAll('.group h3').map((g) => g.text());
  expect(await groups(true)).toEqual(['Overview', 'Brews', 'Beans', 'Methods', 'Recipes']);
  expect(await groups(false)).toEqual(expect.arrayContaining(['Prep', 'Grinders']));
});

it('EASY-MODE-35: hiding never writes the saved charts or layout', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  for (const [view, name] of [[StatsOverviewView, 'stats-overview'], [StatsRecipesView, 'stats-recipes'], [StatsBrewsView, 'stats-brews']] as const) {
    const { page, stats } = await open(view, name, true);
    await vi.advanceTimersByTimeAsync(1000); // past the layout's save delay
    expect(stats.layout.value).toEqual(LAYOUT);
    expect(stats.pinned.value).toEqual(PINS);
    page.unmount();
  }
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.filter((r) => r.method !== 'GET')).toEqual([]);
});

it('EASY-MODE-35: a link to a hidden tab opens the Overview with its filters, only in easy mode', async () => {
  signIn(true);
  for (const tab of ['explore', 'experiments', 'prep', 'grinders']) {
    await appRouter.push(`/insights/${tab}?mine=0`);
    expect(appRouter.currentRoute.value.fullPath).toBe('/insights/overview?mine=0');
  }
  await appRouter.push('/insights/recap');
  expect(appRouter.currentRoute.value.name).toBe('stats-recap');
  signIn(false);
  await appRouter.push('/insights/grinders');
  expect(appRouter.currentRoute.value.name).toBe('stats-grinders');
});

const TASTED = 'How your coffee tasted';
const rows = (page: Awaited<ReturnType<typeof open>>['page']) => (page.findAllComponents({ name: 'ChartCard' }).find((c) => c.props('title') === TASTED)?.props('table') as { rows: unknown[][] } | undefined)?.rows;

it('EASY-MODE-36: brews per quick taste, in both modes, for the page\'s period', async () => {
  brew({ quickTastes: ['too_sour', 'too_weak'] });
  brew({ quickTastes: ['too_weak'] });
  brew();
  brew({ quickTastes: ['just_right'], timestamp: '2026-11-02T08:00:00.000Z' });
  for (const easy of [true, false]) {
    expect(rows((await open(StatsBrewsView, 'stats-brews', easy)).page)).toEqual([['Too weak', 2], ['Just right', 1], ['Too sour / acidic', 1]]);
    // A chart's own longer period widens what's fetched; this one keeps to the page's.
    expect(rows((await open(StatsBrewsView, 'stats-brews', easy, '?range=custom&from=2026-12-01&to=2026-12-31&p.total=all')).page)).toEqual([['Too weak', 2], ['Too sour / acidic', 1]]);
  }
});

it('EASY-MODE-36: it asks the server for the filters and Only mine', async () => {
  const asked = async (query: string) => {
    requests = [];
    (await open(StatsBrewsView, 'stats-brews', true, query)).page.unmount();
    return new URL(requests.find((r) => /\/stats(\?|$)/.test(r.url))!.url, 'http://x').searchParams;
  };
  expect((await asked('?bean=bean1')).get('beanId')).toBe('bean1');
  expect((await asked('')).get('mine')).toBe('1');
  expect((await asked('?mine=0')).get('mine')).toBeNull();
});

it('EASY-MODE-36: without quick tastes in the period, normal mode leaves it out and easy mode says so', async () => {
  brew();
  expect((await open(StatsBrewsView, 'stats-brews', false)).cards()).not.toContain(TASTED);
  const easy = await open(StatsBrewsView, 'stats-brews', true);
  expect(easy.cards()).toContain(TASTED);
  expect(easy.page.text()).toContain('No quick tastes in this period.');
});
