import { describe, expect, it } from 'vitest';
import type { StatsBean, StatsBrew, StatsData } from '../api/types';
import { completeFigures, latestYear, type YearFigures } from './yearInCoffee';
import { shared } from './yearShared.testing';
// The counting is the server's (@barista/shared/yearInCoffee), loaded as it is.
const Y2026 = { start: '2026-01-01', end: '2026-12-31' };

const brew = (fields: Partial<StatsBrew> = {}): StatsBrew => ({
  id: 'b', timestamp: '2026-03-03T08:00:00.000Z', utcOffsetMinutes: 0, userId: 'u', beanId: 'kenya', recipeId: null, brewerId: null,
  methodId: null, styleId: null, brewsLike: null, grinderId: null, drinkId: null, toolIds: [], problemIds: [], doseGrams: 20,
  waterGrams: 300, iceGrams: null, yieldGrams: null, servingSize: null, servingUnit: null, drinkServingSize: null, drinkServingUnit: null,
  dilutionRatio: null, timeSec: 150, expectedFinishMinSec: null, expectedFinishMaxSec: null, grindSetting: null, beanWeightInGrams: null, groundWeightOutGrams: null, tempC: null,
  tdsPercent: null, rating: null, drinkRating: null, quickTastes: null, forMe: true, guestIds: [], unnamedGuests: 0, servings: [], flavors: [], ...fields,
});
const bean = (fields: Partial<StatsBean> = {}): StatsBean => ({
  id: 'kenya', roasterName: 'House', beanName: 'Kenya Nyeri', batchNumber: null, country: 'Kenya', originArea: null, altitudeMasl: null, processId: 'washed',
  roastLevel: 'medium_light', roastDate: null, varieties: ['SL28'], species: null, decaf: false, priceAmount: null, priceCurrency: null, bagWeightGrams: null,
  inventoryWeightGrams: 100, purchaseDate: null, createdAt: '2026-01-01T09:00:00.000Z', archivedAt: null, freezes: [], photoCount: 0, ...fields,
});
const data = (brews: StatsBrew[]): StatsData => ({
  brews,
  beans: [bean(), bean({ id: 'blend', roasterName: 'Atlas', beanName: 'Blend', country: 'Ethiopia, Colombia', processId: 'natural', varieties: ['Heirloom', 'SL28'] })],
  lookups: {
    brewers: [],
    methods: [],
    styles: [],
    recipes: [{ id: 'v60', name: 'V60 Daily', expectedFinishMinSec: null, expectedFinishMaxSec: null, createdAt: '2026-01-01T00:00:00.000Z' }],
    grinders: [],
    tools: [],
    problems: [],
    processes: [{ id: 'washed', name: 'Washed' }, { id: 'natural', name: 'Natural' }],
    drinks: [],
    guests: [],
  },
});
const at = (day: string, hour = 8) => `${day}T${String(hour).padStart(2, '0')}:00:00.000Z`;

describe('Your Year in Coffee figures (backlog 65)', () => {
  const brews = [
    brew({ id: 'a', timestamp: at('2026-03-02'), recipeId: 'v60', rating: 3, flavors: ['Lemon', 'Sweet'] }),
    brew({ id: 'b', timestamp: at('2026-03-03'), recipeId: 'v60', rating: 3, flavors: ['Lemon'] }),
    brew({ id: 'c', timestamp: at('2026-03-04', 9), recipeId: 'v60', rating: 4.5, beanId: 'blend', userId: 'v' }),
    brew({ id: 'd', timestamp: at('2026-07-10'), recipeId: 'v60', rating: 4.5, beanId: 'blend', flavors: ['Sweet', 'Jasmine'] }),
    brew({ id: 'e', timestamp: at('2026-07-11', 17), beanId: 'blend', flavors: ['Sweet'] }),
    brew({ id: 'last-year', timestamp: at('2025-12-31'), rating: 5 }),
  ];
  const f = shared.yearFigures(data(brews), data([brew({ id: 'x', timestamp: at('2025-05-01') })]), Y2026, 'medium', '2026-12-31');

  it('counts the year as a recap does, next to the year before', () => {
    expect(f.recap.brews).toBe(5);
    expect(f.recap.previousBrews).toBe(1);
    expect(f.recap.coffeeGrams).toBe(100);
    expect(f.months).toEqual([0, 0, 3, 0, 0, 0, 2, 0, 0, 0, 0, 0]);
  });

  it('finds the longest streak and the busiest times', () => {
    expect(f.streak).toEqual({ days: 3, start: '2026-03-02', end: '2026-03-04' });
    expect(f.busiestMonth).toEqual({ month: 2, brews: 3 });
    expect(f.favouriteHour).toEqual({ hour: 8, brews: 3 });
    expect(f.busiestWeekday).toEqual({ weekday: 0, brews: 1 }); // a tie: Monday first
  });

  it('ranks origins, roasters, processes, varieties and flavors', () => {
    expect(f.origins).toEqual([
      { name: 'Colombia', brews: 3 },
      { name: 'Ethiopia', brews: 3 },
      { name: 'Kenya', brews: 2 },
    ]);
    expect(f.roasters.map((r) => r.name)).toEqual(['Atlas', 'House']);
    expect(f.processes[0]).toEqual({ name: 'Natural', brews: 3 });
    expect(f.varieties[0]).toEqual({ name: 'SL28', brews: 5 });
    expect(f.flavors).toEqual([
      { name: 'Sweet', brews: 3 },
      { name: 'Lemon', brews: 2 },
      { name: 'Jasmine', brews: 1 },
    ]);
  });

  it('finds the most improved recipe, early brews against late', () => {
    expect(f.mostImproved).toEqual({ kind: 'recipe', name: 'V60 Daily', from: 3, to: 4.5, brews: 4 });
  });

  it("names who brewed on the bar's year, and counts the top-rated cups", () => {
    expect(f.people).toEqual([
      { userId: 'u', brews: 4 },
      { userId: 'v', brews: 1 },
    ]);
    // c and d are the 4.5s (last year's 5 is outside the year): both the blend on V60 Daily, one each by v and u, so nobody brewed most
    expect(f.topCups).toEqual({ rating: 4.5, brews: 2, bean: { name: 'Atlas – Blend', brews: 2 }, recipe: { name: 'V60 Daily', brews: 2 }, by: null });
  });

  it('names who brewed most of the top-rated cups only when one person did', () => {
    const cups = [brew({ id: 'a', rating: 5, userId: 'v' }), brew({ id: 'b', rating: 5, userId: 'v' }), brew({ id: 'c', rating: 5, userId: 'u', beanId: 'blend' }), brew({ id: 'd', rating: 3, userId: 'u' })];
    const g = shared.yearFigures(data(cups), null, Y2026, 'medium', '2026-12-31');
    expect(g.topCups).toEqual({ rating: 5, brews: 3, bean: { name: 'House – Kenya Nyeri', brews: 2 }, recipe: null, by: 'v' });
  });

  it('skips a figure without enough behind it', () => {
    const small = shared.yearFigures(data([brew({ id: 'a', rating: 4 }), brew({ id: 'b', timestamp: at('2026-03-05'), rating: 5 })]), null, Y2026, 'medium', '2026-12-31');
    expect(small.streak).toBeNull();
    expect(small.busiestMonth).toBeNull();
    expect(small.favouriteHour).toBeNull();
    expect(small.origins).toEqual([]); // one origin isn't a ranking
    expect(small.mostImproved).toBeNull();
    expect(small.people).toEqual([]); // only one person brewed
    expect(small.topCups).toEqual({ rating: 5, brews: 1, bean: null, recipe: null, by: null }); // one cup: nothing behind most of them
  });
});

describe('longestStreak', () => {
  it('keeps the first of equal runs, and counts a day once', () => {
    expect(shared.longestStreak(['2026-01-05', '2026-01-01', '2026-01-02', '2026-01-02', '2026-01-06'])).toEqual({ days: 2, start: '2026-01-01', end: '2026-01-02' });
    expect(shared.longestStreak(['2026-12-31'])).toBeNull();
    expect(shared.longestStreak([])).toBeNull();
  });
});

describe('latestYear', () => {
  it('offers this year from 7 December, else the one before, as the server does', () => {
    for (const [today, year] of [['2026-12-06', 2025], ['2026-12-07', 2026], ['2027-01-01', 2026]] as const) {
      expect(latestYear(today)).toBe(year);
      expect(shared.latestYearInCoffee(today)).toBe(year);
    }
  });
});

describe('a frozen copy from before a figure was added', () => {
  it('reads the missing figures as empty, so their cards are skipped', () => {
    const old = { year: 2026, recap: { brews: 3 } } as unknown as YearFigures;
    const f = completeFigures(old);
    expect(f.origins).toEqual([]);
    expect(f.streak).toBeNull();
    expect(f.recap).toMatchObject({ brews: 3, best: [], forOthers: null });
  });
});
