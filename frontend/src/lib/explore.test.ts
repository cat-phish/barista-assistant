import { describe, expect, it } from 'vitest';
import type { StatsBean, StatsBrew } from '../api/types';
import { builtIn, COLOR_BY, fieldLabel, GROUPS, linearFit, NUMBERS, pickAxes, strength, visible, type ExploreContext } from './explore';

const brew = (fields: Partial<StatsBrew> = {}): StatsBrew => ({
  id: 'b', timestamp: '2026-10-20T15:00:00.000Z', utcOffsetMinutes: null, userId: 'u', beanId: 'bean', recipeId: null, brewerId: null,
  methodId: null, styleId: null, brewsLike: null, grinderId: null, drinkId: null, toolIds: [], problemIds: [], doseGrams: 15,
  waterGrams: 250, iceGrams: null, yieldGrams: null, servingSize: null, servingUnit: null, drinkServingSize: null, drinkServingUnit: null,
  dilutionRatio: null, timeSec: 150, expectedFinishMinSec: null, expectedFinishMaxSec: null, grindSetting: null, beanWeightInGrams: null, groundWeightOutGrams: null, tempC: null,
  tdsPercent: null, rating: null, drinkRating: null, quickTastes: null, forMe: true, guestIds: [], unnamedGuests: 0, servings: [], flavors: [], ...fields,
});
const bean = { id: 'bean', roasterName: ' Onyx ', country: 'Kenya, Rwanda', processId: 'p1', roastLevel: 'light', altitudeMasl: 1800, roastDate: '2026-10-10T00:00:00.000Z', freezes: [] } as unknown as StatsBean;
const ctx: ExploreContext = {
  bean: (id) => (id === 'bean' ? bean : undefined),
  name: (id) => (id === 'p1' ? 'Washed' : null),
  volume: () => ({ ml: 300, source: 'measured' }),
  volumeIn: (ml) => ml,
  volumeLabel: 'ml',
};
const input = (key: string) => [...NUMBERS, ...GROUPS].find((f) => f.key === key)!;
const result = (key: string) => NUMBERS.find((f) => f.key === key)!;

describe('explore fields', () => {
  it('reads the brew and its bean', () => {
    const b = brew({ waterGrams: 200, iceGrams: 50, toolIds: ['wdt'] });
    expect(input('ratio').value(b, ctx)).toBe(16.7);
    expect(input('ratio').value(brew({ waterGrams: null, yieldGrams: 36, doseGrams: 18 }), ctx)).toBe(2);
    expect(input('roastAge').value(b, ctx)).toBe(10);
    expect(input('altitude').value(b, ctx)).toBe(1800);
    expect(input('country').value(b, ctx)).toEqual(['Kenya', 'Rwanda']);
    expect(input('roaster').value(b, ctx)).toBe('Onyx');
    expect(input('tool').value(b, ctx)).toEqual(['wdt']);
    expect(input('weekday').value(b, ctx)).toBe('Tue');
    const process = input('process');
    expect(process.kind === 'category' && process.name('p1', ctx)).toBe('Washed');
    expect(result('ey').value(brew({ tdsPercent: 1.4, yieldGrams: 220 }), ctx)).toBe(20.5);
    expect(result('volume').value(b, ctx)).toBe(300);
    expect(result('time').value(brew({ timeSec: 0 }), ctx)).toBeNull();
  });
  it('PREP-WEIGH-21: grinder retention in grams, hidden with the grinder weights', () => {
    const retention = input('grinderRetention');
    expect(fieldLabel(retention, ctx)).toBe('Grinder retention (g)');
    expect(retention.value(brew({ beanWeightInGrams: 18.2, groundWeightOutGrams: 17.9 }), ctx)).toBe(0.3);
    expect(retention.value(brew({ beanWeightInGrams: 18.2 }), ctx)).toBeNull();
    expect(visible(NUMBERS, new Set(['brew.grinderWeights'])).map((f) => f.key)).not.toContain('grinderRetention');
  });
  it('leaves out fields the workspace hides, and multi-valued ones from colour by', () => {
    const keys = visible(NUMBERS, new Set(['brew.tds'])).map((f) => f.key);
    expect(keys).not.toContain('ey');
    expect(keys).not.toContain('tds');
    expect(visible(GROUPS, new Set(['brew.grinder'])).map((f) => f.key)).not.toContain('grinder');
    expect(COLOR_BY.map((f) => f.key)).not.toContain('tool');
    expect(COLOR_BY.map((f) => f.key)).toContain('grinder');
  });
});

describe('picking the two sides', () => {
  it('lists each field once', () => {
    const keys = [...NUMBERS, ...GROUPS].map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('takes the picks, numbers on either side', () => {
    const { x, y } = pickAxes('rating', 'tds', NUMBERS, GROUPS);
    expect([x.key, y.key]).toEqual(['rating', 'tds']);
    expect(pickAxes('process', 'time', NUMBERS, GROUPS).x.key).toBe('process');
  });
  it('never puts a field against itself, and falls back on unknown keys', () => {
    expect(pickAxes('rating', 'rating', NUMBERS, GROUPS).y.key).not.toBe('rating');
    expect(pickAxes('time', 'time', NUMBERS, GROUPS).y.key).toBe('rating');
    const d = pickAxes('', 'process', NUMBERS, GROUPS);
    expect([d.x.key, d.y.key]).toEqual(['roastAge', 'rating']);
  });
  it('names volume in the chosen unit', () => {
    expect(fieldLabel(result('volume'), { ...ctx, volumeLabel: 'fl oz' })).toBe('Volume drunk (fl oz)');
    expect(fieldLabel(result('rating'), ctx)).toBe('Rating');
  });
  it('knows when one is worked out from the other', () => {
    expect(builtIn(result('ey'), result('tds'))).toBe(true);
    expect(builtIn(result('dose'), result('ratio'))).toBe(true);
    expect(builtIn(result('rating'), result('tds'))).toBe(false);
  });
});

describe('linearFit', () => {
  it('fits a line and gives r', () => {
    const fit = linearFit([{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }]);
    expect(fit).toEqual({ slope: 2, intercept: 0, r: 1, n: 3 });
    expect(linearFit([{ x: 1, y: 3 }, { x: 2, y: 2 }, { x: 3, y: 1 }])?.r).toBeCloseTo(-1);
  });
  it('is null with too few points or no spread in x', () => {
    expect(linearFit([{ x: 1, y: 1 }, { x: 2, y: 2 }])).toBeNull();
    expect(linearFit([{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 1, y: 3 }])).toBeNull();
  });
  it('puts r in words', () => {
    expect(strength(0.05)).toBe('no clear link');
    expect(strength(0.45)).toBe('a moderate positive link');
    expect(strength(-0.8)).toBe('a strong negative link');
  });
});
