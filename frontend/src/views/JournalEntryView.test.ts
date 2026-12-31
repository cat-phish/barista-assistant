import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { BrewLog, User } from '../api/types';
import { DEFAULT_PREFERENCES, DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { useAuthStore } from '../stores/auth';
import { useWorkspaceStore } from '../stores/workspace';
import JournalEntryView from './JournalEntryView.vue';

afterEach(() => vi.unstubAllGlobals());

const brew = {
  id: 'log1', timestamp: '2026-12-20T08:00:00.000Z', utcOffsetMinutes: 0, bean: { id: 'b', roasterName: 'Onyx', beanName: 'Guji', batchNumber: null, decaf: false, species: null, roastLevel: null },
  recipe: null, brewer: null, style: null, drink: null, grinder: null, vessel: null, waterProfile: null, tools: [], problems: [], flavors: [], guests: [], marks: [], forMe: true, unnamedGuests: 0,
  actualDoseGrams: 15, actualWaterGrams: 250, actualIceGrams: null, actualYieldGrams: null, actualTempC: null, actualGrindSetting: null, actualTimeSec: 150, tdsPercent: null, dilutionRatio: null, grindRpm: null,
  beanWeightInGrams: null, groundWeightOutGrams: null, steepMinHours: null, steepMaxHours: null, expectedFinishMinSec: null, expectedFinishMaxSec: null, steeping: false, servingCount: 0,
  sweetness: null, acidity: null, body: null, bitterness: null, clarity: null, rating: null, tastingNotes: null, drinkRating: null, drinkTastingNotes: null, quickTastes: null,
  jarWaterGrams: null, dilutedWith: null, steepTemp: null, vesselId: null, vesselWeightGrams: null, experimentId: null, experimentOption: null, analyzed: false, analysisDueAt: null, analysisError: null, brewedBy: null, latestAnalysis: null,
};

async function details(over: Partial<BrewLog>): Promise<string> {
  setActivePinia(createPinia());
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'viewer', settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
  workspaces.select('w1');
  const lists = { grinders: [], waterProfiles: [], tools: [], problems: [], vessels: [], guests: [] };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('/brew-logs/log1') ? { brewLog: { ...brew, ...over } } : lists)));
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)*', component: { template: '<div />' } }] });
  const page = mount(JournalEntryView, { props: { id: 'log1' }, global: { plugins: [router], stubs: { AppHeader: true, RouterLink: true } } });
  await flushPromises();
  const text = page.get('dl.details').text();
  page.unmount();
  return text;
}

it("EASY-MODE-42: a brew's details show its quick tastes, and no line without any", async () => {
  expect(await details({ quickTastes: ['too_sour', 'too_weak'] })).toContain('Quick tastesToo sour / acidic · Too weak');
  expect(await details({})).not.toContain('Quick tastes');
});

it('EASY-MODE-53: Edit entry opens the edit form, and only for someone who can edit the brew', async () => {
  for (const role of ['owner', 'viewer'] as const) {
    setActivePinia(createPinia());
    const workspaces = useWorkspaceStore();
    workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role, settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
    workspaces.select('w1');
    const lists = { grinders: [], waterProfiles: [], tools: [], problems: [], vessels: [], guests: [] };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('/brew-logs/log1') ? { brewLog: brew } : lists)));
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)*', component: { template: '<div />' } }] });
    await router.push('/journal/log1?edit=1');
    const page = mount(JournalEntryView, { props: { id: 'log1' }, global: { plugins: [router], stubs: { AppHeader: true, RouterLink: true } } });
    await flushPromises();
    expect(page.find('#brew-grind').exists(), role).toBe(role === 'owner');
    page.unmount();
  }
});

it("EASY-MODE-31, 44: easy mode's form is for your own unrated brew, except an experiment's cup", async () => {
  const mine = { brewedBy: { id: 'u1' } } as Partial<BrewLog>;
  const form = async (easyMode: boolean, over: Partial<BrewLog>) => {
    setActivePinia(createPinia());
    useAuthStore().user = { id: 'u1', preferences: { ...DEFAULT_PREFERENCES, easyMode } } as User;
    const workspaces = useWorkspaceStore();
    workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
    workspaces.select('w1');
    const lists = { grinders: [], waterProfiles: [], tools: [], problems: [], vessels: [], guests: [] };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('/brew-logs/log1') ? { brewLog: { ...brew, ...over } } : lists)));
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)*', component: { template: '<div />' } }] });
    const page = mount(JournalEntryView, { props: { id: 'log1' }, global: { plugins: [router], stubs: { AppHeader: true, RouterLink: true } } });
    await flushPromises();
    const headings = page.findAll('h2').map((h) => h.text());
    page.unmount();
    return ['How did it taste?', 'Rate this brew'].filter((h) => headings.includes(h));
  };
  expect(await form(true, mine)).toEqual(['How did it taste?']);
  expect(await form(true, { ...mine, quickTastes: ['too_weak'] })).toEqual(['How did it taste?']);
  expect(await form(false, mine)).toEqual(['Rate this brew']);
  expect(await form(true, { brewedBy: { id: 'u2' } as BrewLog['brewedBy'] })).toEqual(['Rate this brew']);
  expect(await form(true, { ...mine, experimentOption: 'a' })).toEqual(['Rate this brew']);
  expect(await form(true, { ...mine, rating: 4 })).toEqual([]);
});
