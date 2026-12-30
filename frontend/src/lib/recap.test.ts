import { describe, expect, it } from 'vitest';
import type { StatsBean, StatsBrew, StatsData } from '../api/types';
import { bannerFor, markSeen, recapFigures, recapsDue, type RecapBannerPrefs, type RecapDue } from './recap';

const brew = (fields: Partial<StatsBrew> = {}): StatsBrew => ({
  id: 'b', timestamp: '2026-11-03T15:00:00.000Z', utcOffsetMinutes: null, userId: 'u', beanId: 'kenya', recipeId: null, brewerId: null,
  methodId: null, styleId: null, brewsLike: null, grinderId: null, drinkId: null, toolIds: [], problemIds: [], doseGrams: 20,
  waterGrams: 300, iceGrams: null, yieldGrams: null, servingSize: null, servingUnit: null, drinkServingSize: null, drinkServingUnit: null,
  dilutionRatio: null, timeSec: 150, expectedFinishMinSec: null, expectedFinishMaxSec: null, grindSetting: null, beanWeightInGrams: null, groundWeightOutGrams: null, tempC: null,
  tdsPercent: null, rating: null, drinkRating: null, quickTastes: null, forMe: true, guestIds: [], unnamedGuests: 0, servings: [], flavors: [], ...fields,
});
const bean = (fields: Partial<StatsBean> = {}): StatsBean => ({
  id: 'kenya', roasterName: 'House', beanName: 'Kenya Nyeri', batchNumber: null, country: null, originArea: null, altitudeMasl: null, processId: null,
  roastLevel: 'medium_light', roastDate: null, varieties: null, species: null, decaf: false, priceAmount: null, priceCurrency: null, bagWeightGrams: null,
  inventoryWeightGrams: 100, purchaseDate: null, createdAt: '2026-10-01T09:00:00.000Z', archivedAt: null, freezes: [], photoCount: 0, ...fields,
});
const lookups = (): StatsData['lookups'] => ({
  brewers: [{ id: 'v60', name: 'V60', methodId: null, groundsRetention: null, measured: [] }, { id: 'oxo', name: 'OXO', methodId: null, groundsRetention: null, measured: [] }],
  methods: [],
  styles: [],
  recipes: [
    { id: 'ramped', name: 'Ramped Bloom', expectedFinishMinSec: 140, expectedFinishMaxSec: 170, createdAt: '2026-09-01T00:00:00.000Z' },
    { id: 'soup', name: 'Soup', expectedFinishMinSec: 45, expectedFinishMaxSec: 60, createdAt: '2026-11-06T21:00:00.000Z' },
  ],
  grinders: [],
  tools: [],
  problems: [],
  processes: [],
  drinks: [],
  guests: [{ id: 'sam', name: 'Sam' }],
});
const week = { start: '2026-11-02', end: '2026-11-08' };

describe('recapFigures', () => {
  const data: StatsData = {
    brews: [
      brew({ id: 'last-week', timestamp: '2026-11-01T12:00:00.000Z', rating: 5 }), // outside the week
      brew({ id: 'b1', timestamp: '2026-11-02T08:00:00.000Z', recipeId: 'ramped', brewerId: 'v60', rating: 3.5, yieldGrams: 260 }),
      brew({ id: 'b2', timestamp: '2026-11-04T08:00:00.000Z', recipeId: 'ramped', brewerId: 'v60', rating: 4.5 }),
      brew({ id: 'b3', timestamp: '2026-11-04T18:00:00.000Z', recipeId: 'soup', brewerId: 'oxo', beanId: 'panama', doseGrams: 22, waterGrams: 100, yieldGrams: 79, rating: 4.5 }),
      brew({ id: 'b4', timestamp: '2026-11-07T08:00:00.000Z', recipeId: 'ramped', brewerId: 'v60' }), // unrated
    ],
    beans: [
      bean(),
      bean({ id: 'panama', roasterName: 'Proud Mary', beanName: 'Panama Elida', purchaseDate: '2026-11-03' }),
      bean({ id: 'old', beanName: 'Old Guji', archivedAt: '2026-11-05T10:00:00.000Z' }),
    ],
    lookups: lookups(),
  };
  const previous: StatsData = { brews: [brew({ id: 'p1', rating: 3 }), brew({ id: 'p2', rating: 4 })], beans: data.beans, lookups: lookups() };

  it('counts the week and compares it with the one before', () => {
    const r = recapFigures(data, previous, week, 'light', '2026-11-09');
    expect(r.brews).toBe(4);
    expect(r.previousBrews).toBe(2);
    expect(r.daysBrewed).toBe(3);
    expect(r.rating).toEqual({ mean: 12.5 / 3, n: 3 });
    expect(r.previousRating).toBe(3.5);
    expect(r.coffeeGrams).toBe(82);
  });

  it('keeps the tied best brews, newest first, with what they were', () => {
    const r = recapFigures(data, previous, week, 'light', '2026-11-09');
    expect(r.best).toEqual([
      { brewId: 'b3', rating: 4.5, day: '2026-11-04', bean: 'Proud Mary – Panama Elida', recipe: 'Soup', brewer: 'OXO' },
      { brewId: 'b2', rating: 4.5, day: '2026-11-04', bean: 'House – Kenya Nyeri', recipe: 'Ramped Bloom', brewer: 'V60' },
    ]);
  });

  it('adds up volume (marking estimates) and caffeine', () => {
    const r = recapFigures(data, previous, week, 'light', '2026-11-09');
    // 260 + 79 measured; two estimated at 300 − 2.05 × 20 = 259.
    expect(r.volume).toEqual({ ml: 260 + 79 + 259 + 259, estimated: true });
    expect(r.caffeineMg).toBeCloseTo(82 * 1000 * 0.012 * 0.9);
  });

  it('counts only your share of brews for guests, and what was brewed for them (backlog 67)', () => {
    const shared: StatsData = {
      ...data,
      brews: [
        brew({ id: 'g1', timestamp: '2026-11-02T08:00:00.000Z', yieldGrams: 300, guestIds: ['sam'] }), // half yours
        brew({ id: 'g2', timestamp: '2026-11-03T08:00:00.000Z', yieldGrams: 200, forMe: false, unnamedGuests: 2 }), // none yours
        brew({ id: 'g3', timestamp: '2026-11-04T08:00:00.000Z', yieldGrams: 100 }),
      ],
    };
    const r = recapFigures(shared, null, week, 'light', '2026-11-09');
    expect(r.brews).toBe(3);
    expect(r.volume).toEqual({ ml: 150 + 100, estimated: false });
    expect(r.caffeineMg).toBeCloseTo(30 * 1000 * 0.012 * 0.9);
    expect(r.forOthers).toEqual({ brews: 2, ml: 150 + 200, estimated: false, guests: [{ name: 'Sam', brews: 1 }, { name: 'Other guests', brews: 1 }] });
    expect(recapFigures(data, null, week, 'light', '2026-11-09').forOthers).toBeNull();
  });

  it('lists beans brewed, added and finished, new recipes and the most used', () => {
    const r = recapFigures(data, previous, week, 'light', '2026-11-09');
    expect(r.beansBrewed).toEqual([
      { id: 'kenya', label: 'House – Kenya Nyeri', brews: 3 },
      { id: 'panama', label: 'Proud Mary – Panama Elida', brews: 1 },
    ]);
    expect(r.beansAdded).toEqual([{ id: 'panama', label: 'Proud Mary – Panama Elida' }]);
    expect(r.beansFinished).toEqual([{ id: 'old', label: 'House – Old Guji' }]);
    expect(r.newRecipes).toEqual([{ id: 'soup', name: 'Soup' }]);
    expect(r.topRecipe).toEqual({ name: 'Ramped Bloom', brews: 3 });
    expect(r.topBrewer).toEqual({ name: 'V60', brews: 3 });
  });

  it('is empty, not broken, for a quiet week', () => {
    const r = recapFigures({ brews: [], beans: [], lookups: lookups() }, null, week, 'light', '2026-11-09');
    expect(r).toMatchObject({ brews: 0, previousBrews: 0, daysBrewed: 0, rating: null, previousRating: null, best: [], caffeineMg: null, volume: null, topRecipe: null });
  });
});

describe('recap banner', () => {
  const on = { weekly: true, monthly: true, yearly: true, yearInCoffee: true };
  const prefs: RecapBannerPrefs = { weekStartsOn: 1, recapBanners: on, recapBannerDays: 3, recapSeen: {} };
  const lastWeek: RecapDue = { kind: 'weekly', period: { start: '2026-11-02', end: '2026-11-08' } };
  const october: RecapDue = { kind: 'monthly', period: { start: '2026-10-01', end: '2026-10-31' } };

  it('offers the week and month just ended, for the days chosen', () => {
    expect(recapsDue(prefs, '2026-11-09')).toEqual([lastWeek]); // October ended 9 days ago
    expect(recapsDue(prefs, '2026-11-02')).toEqual([{ kind: 'weekly', period: { start: '2026-10-26', end: '2026-11-01' } }, october]);
    expect(recapsDue(prefs, '2026-11-11')).toEqual([lastWeek]); // day 3
    expect(recapsDue(prefs, '2026-11-12')).toEqual([]); // day 4
    expect(recapsDue({ ...prefs, recapBannerDays: 10 }, '2026-11-09')).toEqual([lastWeek, october]);
    expect(recapsDue({ ...prefs, recapBanners: { ...on, weekly: false }, recapBannerDays: 10 }, '2026-11-09')).toEqual([october]);
  });

  it('follows the week start', () => {
    // Sunday weeks: the week of 1–7 Nov ended on Saturday.
    expect(recapsDue({ ...prefs, weekStartsOn: 0 }, '2026-11-09')).toEqual([{ kind: 'weekly', period: { start: '2026-11-01', end: '2026-11-07' } }]);
  });

  it('is off with that kind\'s banner off, and once seen', () => {
    expect(recapsDue({ ...prefs, recapBanners: { ...on, weekly: false, monthly: false } }, '2026-11-09')).toEqual([]);
    expect(recapsDue({ ...prefs, recapBanners: { ...on, weekly: false } }, '2026-11-09')).toEqual([]); // only a week just ended
    expect(recapsDue({ ...prefs, recapSeen: { weekly: '2026-11-02' } }, '2026-11-09')).toEqual([]);
    expect(recapsDue({ ...prefs, recapSeen: { weekly: '2026-10-26' } }, '2026-11-09')).toEqual([lastWeek]);
  });

  it('says which are ready, skipping periods without brews', () => {
    expect(bannerFor(prefs, '2026-11-02', () => true)?.text).toBe('Your weekly and monthly recaps are ready.');
    expect(bannerFor(prefs, '2026-11-02', (d) => d.kind === 'monthly')).toEqual({ due: [october], text: 'Your monthly recap is ready.' });
    expect(bannerFor(prefs, '2026-11-09', () => true)?.text).toBe('Your weekly recap is ready.');
    expect(bannerFor(prefs, '2026-11-09', () => false)).toBeNull();
  });

  it('offers the year on 1 January, with the month', () => {
    const year2025: RecapDue = { kind: 'yearly', period: { start: '2025-01-01', end: '2025-12-31' } };
    const due = recapsDue(prefs, '2026-01-01');
    expect(due.map((d) => d.kind)).toEqual(['monthly', 'yearly']); // 29 Dec–4 Jan hasn't ended
    expect(due[1]).toEqual(year2025);
    expect(bannerFor(prefs, '2026-01-01', () => true)?.text).toBe('Your monthly and yearly recaps are ready.');
    expect(recapsDue({ ...prefs, recapBanners: { ...on, yearly: false } }, '2026-01-01').map((d) => d.kind)).toEqual(['monthly']);
    expect(recapsDue({ ...prefs, recapSeen: { yearly: '2025-01-01' } }, '2026-01-02').map((d) => d.kind)).toEqual(['monthly']);
  });

  it('offers Your Year in Coffee from 7 December to the year\'s end, until seen', () => {
    const p = { ...prefs, recapBanners: { ...on, weekly: false } }; // 7 Dec 2026 is a Monday
    const year: RecapDue = { kind: 'yearInCoffee', period: { start: '2026-01-01', end: '2026-12-06' } };
    expect(recapsDue(p, '2026-12-06')).toEqual([]);
    expect(recapsDue(p, '2026-12-07')).toEqual([year]);
    expect(recapsDue(p, '2026-12-31')).toEqual([year]); // past recapBannerDays: it stays through December
    expect(recapsDue(p, '2027-01-02').some((d) => d.kind === 'yearInCoffee')).toBe(false);
    expect(recapsDue({ ...p, recapSeen: { yearInCoffee: '2026-01-01' } }, '2026-12-08')).toEqual([]);
    expect(recapsDue({ ...p, recapSeen: { yearInCoffee: '2025-01-01' } }, '2026-12-08')).toEqual([year]);
    expect(recapsDue({ ...p, recapBanners: { ...on, weekly: false, yearInCoffee: false } }, '2026-12-08')).toEqual([]);
    expect(bannerFor(p, '2026-12-08', () => true)?.text).toBe('Your 2026 in coffee is ready.');
    // With the week just ended (Monday 14 Dec), weekly on.
    expect(bannerFor(prefs, '2026-12-14', () => true)?.text).toBe('Your weekly recap and 2026 in coffee are ready.');
    expect(markSeen({}, [year])).toEqual({ yearInCoffee: '2026-01-01' });
  });

  it('marks periods seen without going back', () => {
    expect(markSeen({ monthly: '2026-10-01' }, [lastWeek])).toEqual({ weekly: '2026-11-02', monthly: '2026-10-01' });
    expect(markSeen({ weekly: '2026-11-09' }, [lastWeek])).toEqual({ weekly: '2026-11-09' });
  });
});
