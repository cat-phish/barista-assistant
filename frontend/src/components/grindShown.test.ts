import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it, vi } from 'vitest';
import { suggestionsApi } from '../api/brews';
import type { BrewHistory, BrewLog } from '../api/types';
import { formatGrind, parseGrind } from '../lib/format';
import { PLAIN_DIAL, type Dial } from '../lib/grindDial';
import BrewLogRow from './BrewLogRow.vue';
import SuggestHistory from './SuggestHistory.vue';

// Places that only show a grind setting write it as the grinder's dial does (GRIND-DIAL-10, 17).
const K6: Dial = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 };
beforeEach(() => setActivePinia(createPinia()));

it('GRIND-DIAL-10: a setting can\'t be written without saying which dial it is on', () => {
  // @ts-expect-error the dial is required: null for a brew without a grinder
  expect(formatGrind(162)).toBe('162');
  expect([formatGrind(162, K6), formatGrind(4.25, PLAIN_DIAL), formatGrind(20, null)]).toEqual(['2.42', '4.25', '20']);
});

it('GRIND-DIAL-24: a setting from before the dial that it can\'t read says so', () => {
  expect([formatGrind(2.75, K6), formatGrind(2.75, PLAIN_DIAL)]).toEqual(['2.75 (old setting)', '2.75']);
  expect(parseGrind(formatGrind(2.4, K6), K6).ok).toBe(false); // in a box it isn't read as 2 turns, 4 clicks
});

it('GRIND-DIAL-10: an earlier brew\'s row', () => {
  const log = (grinder: BrewLog['grinder']) => ({ id: 'b', timestamp: '2026-12-20T08:00:00.000Z', bean: { roasterName: 'Onyx', beanName: 'Guji' }, recipe: null, actualDoseGrams: 15, actualWaterGrams: 250, actualYieldGrams: null, actualIceGrams: null, actualGrindSetting: 162, grinder, rating: null, drinkRating: null }) as unknown as BrewLog;
  expect(mount(BrewLogRow, { props: { log: log({ id: 'k6', name: 'K6', ...K6 }) } }).text()).toContain('grind 2.42');
  expect(mount(BrewLogRow, { props: { log: log(null) } }).text()).toContain('grind 162');
});

it('GRIND-DIAL-10: the coffee\'s history', async () => {
  const best = { grindSetting: 162, grinder: 'K6', grinderDial: K6, tempC: null, rating: 4.5, at: '2026-12-20T08:00:00.000Z' };
  const history: BrewHistory = { brews: 1, firstAt: best.at, lastAt: best.at, brewers: [], recipes: [{ id: 'r', name: 'House', brews: 1, lastAt: best.at, bestRating: 4.5, current: true, best }] };
  vi.spyOn(suggestionsApi, 'history').mockResolvedValue({ history });
  const panel = mount(SuggestHistory, { props: { workspaceId: 'w', beanId: 'b', recipeId: 'r', brewerId: null, mine: true } });
  await flushPromises();
  expect(panel.text()).toContain('best 4.5★ at 2.42 (K6)');
});
