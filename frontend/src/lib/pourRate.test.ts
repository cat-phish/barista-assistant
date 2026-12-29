import { describe, expect, it } from 'vitest';
import type { StepFields } from '../api/types';
import { halfGrams, latestTarget, pourRateNote, pourTargets, rateColour, workedOutRate } from './pourRate';
import { isWaterStep, pourAmounts } from './steps';

// Read as text: the image's build type-checks this without the backend's files.
const starterText = Object.values(import.meta.glob('../../../backend/src/starter/starter.json', { query: '?raw', import: 'default', eager: true }))[0] as string;
interface Starter {
  recipes: { id: string }[];
  recipe_steps: { recipeId: string; stepOrder: number; stepType: StepFields['stepType']; durationSec?: number; targetWaterGrams?: number }[];
}
const step = (s: Partial<StepFields>) => ({ stepType: 'pour' as const, durationSec: 30, targetWaterGrams: null, pourRateGs: null, ...s });

describe('the worked-out rate in the form (F-POUR-RATE)', () => {
  it('POUR-RATE-1: an empty box shows the grams added over the time', () => {
    expect(pourRateNote(100, 30, null)).toEqual({ workedOut: '≈ 3.3', line: null });
    expect(pourRateNote(120, 30, null).workedOut).toBe('≈ 4');
    expect(pourRateNote(45, 12, null)).toEqual({ workedOut: '≈ 3.8', line: null });
  });
  it('POUR-RATE-2: warns about a typed rate that is too slow, compared at 0.1', () => {
    expect(pourRateNote(100, 30, 3).line).toBe('Too slow: +100 g in 0:30 needs at least 3.3 g/s');
    expect(pourRateNote(100, 30, 3.3).line).toBeNull(); // 3.33 needed, the same at 0.1
    expect(pourRateNote(100, 30, 5).line).toBeNull();
  });
  it('POUR-RATE-3: 2 g/s or slower, rounded to 0.1, includes waiting unless a rate is typed', () => {
    const waiting = { workedOut: null, line: 'Looks like this time includes waiting' };
    expect(pourRateNote(45, 40, null)).toEqual(waiting);
    expect(pourRateNote(61, 30, null)).toEqual(waiting); // 2.03
    expect(pourRateNote(62, 30, null)).toEqual({ workedOut: '≈ 2.1', line: null }); // 2.07
    expect(pourRateNote(45, 40, 1.5).line).toBeNull();
  });
  it('POUR-RATE-4: no time, 0:00 or no water added gives no rate and no line', () => {
    for (const [added, time] of [[100, null], [100, 0], [0, 30], [null, 30], [-20, 30]] as const) {
      expect(workedOutRate(added, time)).toBeNull();
      expect(pourRateNote(added, time, null)).toEqual({ workedOut: null, line: null });
      expect(pourRateNote(added, time, 3).line).toBeNull();
    }
  });
});

describe("a brew's target rates (F-POUR-RATE)", () => {
  // One step of that much water in that time, in the recipe and in the brew.
  const target = (own: [number, number], brew: [number, number], pourRateGs: number | null = null) => {
    const steps = ([water, time]: [number, number]) => [step({ targetWaterGrams: water, durationSec: time, pourRateGs })];
    return pourTargets(steps(own), steps(brew))[0];
  };
  it('POUR-RATE-5: follows the batch, unrounded', () => {
    expect(target([100, 30], [100, 30])).toBeCloseTo(3.333, 3);
    expect(target([100, 30], [200, 42])).toBeCloseTo(4.762, 3);
  });
  it('POUR-RATE-5: a typed rate stays, unless the batch needs a faster one', () => {
    expect(target([100, 30], [100, 30], 5)).toBe(5);
    expect(target([100, 30], [50, 30], 5)).toBe(5);
    expect(target([100, 30], [200, 30], 5)).toBeCloseTo(6.667, 3);
    expect(target([100, 30], [100, 30], 3.3)).toBe(3.3); // the same at 0.1
  });
  it("POUR-RATE-5: waiting is decided from the recipe's own numbers", () => {
    expect(target([100, 30], [50, 30])).toBeCloseTo(1.667, 3); // half a batch keeps its target
    expect(target([45, 40], [90, 40])).toBeNull(); // double doesn't give a bloom one
  });
  it('POUR-RATE-1, 4: counts what a step adds, only on bloom and pour steps', () => {
    const steps = [
      step({ stepType: 'bloom', targetWaterGrams: 50, durationSec: 10 }),
      step({ stepType: 'wait' }),
      step({ stepType: 'other', targetWaterGrams: 150 }),
      step({ targetWaterGrams: 250, durationSec: 20 }),
      step({ targetWaterGrams: 350, durationSec: null }),
    ];
    expect(pourTargets(steps, steps)).toEqual([5, null, null, 5, null]);
  });
});

describe('the live rate (F-POUR-RATE)', () => {
  it.each([
    [10 / 3, 2.7, 'good'],
    [10 / 3, 3.9, 'good'],
    [10 / 3, 2.6, 'off'],
    [10 / 3, 2.05, 'off'],
    [10 / 3, 4.6, 'off'],
    [10 / 3, 1.9, 'wrong'],
    [10 / 3, 4.7, 'wrong'],
    // Exactly 20% and 40%.
    [5, 4, 'good'],
    [3, 3.6, 'good'],
    [5, 3, 'off'],
    [3, 4.2, 'off'],
  ] as const)('POUR-RATE-8: for a target of %s g/s, %s g/s is %s', (target, live, colour) => {
    expect(rateColour(live, target)).toBe(colour);
  });
  it('POUR-RATE-9: has no colour below 0.5 g/s', () => {
    expect(rateColour(0, 3)).toBeNull();
    expect(rateColour(0.49, 3)).toBeNull();
    expect(rateColour(0.5, 3)).toBe('wrong');
  });
  it('POUR-RATE-12: shows in steps of 0.5 g/s', () => {
    expect([0, 0.2, 10 / 3, 3.9, 4.3].map(halfGrams)).toEqual(['0.0', '0.0', '3.5', '4.0', '4.5']);
  });
});

it('POUR-RATE-3: on the starter recipes, 2.0 g/s or slower gets no target and 3.1 or faster does', () => {
  const rates = new Map<number, boolean>(); // rounded rate → has a target
  const { tables } = JSON.parse(starterText) as { tables: Starter };
  for (const recipe of tables.recipes) {
    const steps = tables.recipe_steps
      .filter((s) => s.recipeId === recipe.id)
      .sort((a, b) => a.stepOrder - b.stepOrder)
      .map((s) => step({ stepType: s.stepType, durationSec: s.durationSec ?? null, targetWaterGrams: s.targetWaterGrams ?? null }));
    const targets = pourTargets(steps, steps);
    pourAmounts(steps).forEach((added, i) => {
      const rate = workedOutRate(added, steps[i]!.durationSec);
      if (rate !== null && isWaterStep(steps[i]!.stepType)) rates.set(Math.round(rate * 10) / 10, targets[i] !== null);
    });
  }
  const having = (target: boolean) => [...rates].filter(([, t]) => t === target).map(([rate]) => rate);
  expect(Math.max(...having(false))).toBeLessThanOrEqual(2);
  expect(Math.min(...having(true))).toBeGreaterThanOrEqual(3.1);
});

it('POUR-RATE-20: the latest pour-to weight up to a step, null before the first pour', () => {
  const steps = [step({ stepType: 'wait' }), step({ targetWaterGrams: 50 }), step({ stepType: 'wait' }), step({ targetWaterGrams: 150 })];
  expect(steps.map((_, i) => latestTarget(steps, i))).toEqual([null, 50, 50, 150]);
});
