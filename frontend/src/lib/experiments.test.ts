import { describe, expect, it } from 'vitest';
import type { ExperimentBrew } from '../api/types';
import { type Dial, PLAIN_DIAL } from './grindDial';
import { blindOrder, emptyBaseline, needsGrind, optionResults, parseBaseline, parseOptionRows, stepGrind, variedBaseline } from './experiments';

const brew = (fields: Partial<ExperimentBrew>): ExperimentBrew => ({
  id: 'x', timestamp: '2026-11-30T08:00:00.000Z', userId: 'u', experimentOption: 'a', experimentCountsAsBrew: false, rating: null,
  sweetness: null, acidity: null, body: null, bitterness: null, clarity: null, tastingNotes: null, actualDoseGrams: 15,
  actualWaterGrams: 250, actualYieldGrams: null, actualTempC: null, actualTimeSec: 150, actualGrindSetting: null, grindRpm: null, grinderId: null, grinder: null, waterProfileId: null, recipeId: null, tdsPercent: null, ...fields,
});

describe('stepGrind', () => {
  it("moves by the grinder's usual adjustment, else its step, else 1", () => {
    expect(stepGrind('20', -1, { ...PLAIN_DIAL, usualAdjustment: 2, stepSize: 1 })).toBe('18');
    expect(stepGrind('2.5', 1, { ...PLAIN_DIAL, usualAdjustment: null, stepSize: 0.25 })).toBe('2.75');
    expect(stepGrind('20', 2, null)).toBe('22');
    expect(stepGrind('0.5', -1, null)).toBe('0'); // never below 0
    expect(stepGrind('', 1, null)).toBeNull();
    expect(stepGrind('fine', 1, null)).toBeNull();
  });
  it('GRIND-DIAL-15: moves a dial with turns by clicks, in its own style', () => {
    const k6 = { ...PLAIN_DIAL, dialStyle: 'turns' as const, clicksPerTurn: 60, stepSize: null };
    expect(stepGrind('2.58', 1, { ...k6, usualAdjustment: 3 })).toBe('3.01');
    expect(stepGrind('2.00', -1, { ...k6, usualAdjustment: null })).toBe('1.59');
    expect(stepGrind('166.38', 1, { ...k6, usualAdjustment: 5 })).toBe('166.39'); // capped at 9999 clicks
    expect(stepGrind('9999', 1, { ...PLAIN_DIAL, usualAdjustment: 5, stepSize: 1 })).toBe('9999.99');
  });
});

describe('blindOrder', () => {
  it('shuffles the same way every time, and differently per experiment', () => {
    const cups = ['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => ({ id }));
    const once = blindOrder('exp1', cups).map((c) => c.id);
    expect(blindOrder('exp1', [...cups].reverse()).map((c) => c.id)).toEqual(once);
    expect([...once].sort()).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']);
    const others = ['exp2', 'exp3', 'exp4'].map((s) => blindOrder(s, cups).map((c) => c.id).join());
    expect(others.some((o) => o !== once.join())).toBe(true);
  });
});

describe('optionResults', () => {
  it('counts and averages each option, skipping what was left blank', () => {
    const options = [{ key: 'a', label: '88 °C', tempC: 88 }, { key: 'b', label: '93 °C', tempC: 93 }, { key: 'c', label: '96 °C', tempC: 96 }];
    const results = optionResults(options, [
      brew({ id: '1', experimentOption: 'a', rating: 3, sweetness: 2, acidity: 4, actualTempC: 88, tdsPercent: 1.3 }),
      brew({ id: '2', experimentOption: 'a', rating: 4, sweetness: 3, actualTempC: 89, actualWaterGrams: 240, actualTimeSec: 170 }),
      brew({ id: '3', experimentOption: 'b', rating: null, body: 5 }),
    ]);
    expect(results.map((r) => [r.option.key, r.brews, r.rating])).toEqual([['a', 2, 3.5], ['b', 1, null], ['c', 0, null]]);
    expect(results[0]!.attributes).toEqual({ sweetness: 2.5, acidity: 4, body: null, bitterness: null, clarity: null });
    expect(results[1]!.attributes.body).toBe(5);
    // As brewed: 250 and 240 g on 15 g; the TDS only where measured.
    expect(results[0]).toMatchObject({ tempC: 88.5, timeSec: 160, tds: 1.3 });
    expect(results[0]!.ratio).toBeCloseTo(16.33, 2);
    expect(results[2]).toMatchObject({ tempC: null, ratio: null, timeSec: null, tds: null });
  });
});

describe('parseOptionRows', () => {
  it('reads numbers in the person\'s unit, names blank labels, and checks each row', () => {
    const rows = [{ label: '', field: '' as const, value: '200' }, { label: 'Hot', field: '' as const, value: '199.4' }];
    const f = parseOptionRows('temperature', rows, 'f', false);
    expect(f.options).toEqual([{ key: 'a', label: '200 °F', tempC: 93.3 }, { key: 'b', label: 'Hot', tempC: 93 }]);
    expect(parseOptionRows('grind', [{ label: '', field: '', value: '-1' }, { label: '', field: '', value: '2' }], 'c', false).options!.map((o) => o.label)).toEqual(['One step finer', '2 steps coarser']);
    expect(parseOptionRows('ratio', [{ label: '', field: '', value: '15' }, { label: '', field: '', value: '15' }], 'c', false).errors).toEqual(['', 'Same name as another option']);
    expect(parseOptionRows('ratio', [{ label: '', field: '', value: 'x' }, { label: '', field: '', value: '16' }], 'c', false).errors[0]).toBe('Enter a number');
    expect(parseOptionRows('mixed', [{ label: '', field: 'ratio', value: '15' }, { label: '', field: '', value: '' }], 'c', false).errors[1]).toBe('Pick what it changes');
    expect(parseOptionRows('ratio', [{ label: '', field: '', value: '15' }], 'c', false).options).toBeNull();
  });

  it('recipe options name their recipe only for a run', () => {
    const rows = [{ label: '', field: '' as const, value: 'r1' }, { label: 'Long bloom', field: '' as const, value: '' }];
    // A template's recipe options carry only a name.
    expect(parseOptionRows('recipe', rows, 'c', false).errors).toEqual(['Give it a name', '']);
    const run = parseOptionRows('recipe', rows, 'c', true, (id) => (id === 'r1' ? 'House' : null));
    expect(run.errors).toEqual(['', 'Pick a recipe']);
    const named = parseOptionRows('recipe', [rows[0]!, { ...rows[1]!, value: 'r2' }], 'c', true, (id) => (id === 'r1' ? 'House' : 'Other'));
    expect(named.options).toEqual([{ key: 'a', label: 'House', recipeId: 'r1' }, { key: 'b', label: 'Long bloom', recipeId: 'r2' }]);
  });
});

describe('baseline', () => {
  it('drops what the options vary, keeps the base grind, and needs a grinder for grind steps', () => {
    const steps = [{ field: '' as const }, { field: '' as const }];
    expect([...variedBaseline('temperature', steps)]).toEqual(['temp']);
    expect([...variedBaseline('grind', steps)]).toEqual([]);
    expect([...variedBaseline('mixed', [{ field: 'ratio' }, { field: 'grindSteps' }])]).toEqual(['ratio']);
    expect(needsGrind('mixed', [{ field: 'ratio' }, { field: 'grindSteps' }])).toBe(true);
    expect(needsGrind('temperature', steps)).toBe(false);

    const f = { ...emptyBaseline(), temp: '200', ratio: '16', dose: '15', grind: '20' };
    expect(parseBaseline(f, 'f', new Set(['temp']), false, null).values).toEqual({ grinderId: null, baseline: { tempC: null, ratio: 16, doseGrams: 15, grindSetting: 20, waterProfileId: null } });
    expect(parseBaseline(f, 'f', new Set(), false, null).values!.baseline.tempC).toBe(93.3);
    expect(parseBaseline({ ...f, grind: '' }, 'f', new Set(), true, null).errors).toEqual({ grinderId: 'Pick the grinder the steps are on', grind: 'The grind the steps move from' });
    expect(parseBaseline({ ...f, ratio: 'x' }, 'f', new Set(), false, null).errors.ratio).toBe('Enter a number');
    expect(parseBaseline(emptyBaseline(), 'c', new Set(), false, null).values!.baseline).toEqual({ tempC: null, ratio: null, doseGrams: null, grindSetting: null, waterProfileId: null });
  });
  it("GRIND-DIAL-11, 13: reads the base grind on the grinder's dial", () => {
    const k6 = { ...PLAIN_DIAL, dialStyle: 'turns' as const, clicksPerTurn: 60 };
    const read = (grind: string, dial: Dial | null) => parseBaseline({ ...emptyBaseline(), grind }, 'c', new Set(), false, dial);
    expect(read('2,42', k6).values!.baseline.grindSetting).toBe(162);
    expect(read('2.75', k6).errors.grind).toBe('Clicks go from 0 to 59');
    for (const plain of [PLAIN_DIAL, null]) expect(read('2.42', plain).values!.baseline.grindSetting).toBe(2.42);
  });
});
