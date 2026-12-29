import { describe, expect, it } from 'vitest';
import { grinderRetention, grinderRetentionText, retentionByGrinder } from './grinderRetention';

describe('grinder retention', () => {
  it('is beans in minus grounds out, in grams and % of what went in', () => {
    expect(grinderRetention(18.2, 17.9)).toEqual({ grams: 0.3, percent: 1.6 });
    expect(grinderRetention(18, 18)).toEqual({ grams: 0, percent: 0 });
    expect(grinderRetentionText(18.2, 17.9)).toBe('Grinder retention 0.3 g (1.6%)');
  });
  it('needs both weights, and out no more than in', () => {
    expect(grinderRetention(18, null)).toBeNull();
    expect(grinderRetention(null, 18)).toBeNull();
    expect(grinderRetention(18, 18.1)).toBeNull();
    expect(grinderRetentionText(18, null)).toBe('');
  });
});

describe('average by grinder (PREP-WEIGH-18)', () => {
  const brew = (grinderId: string | null, beanWeightInGrams: number | null, groundWeightOutGrams: number | null) => ({ grinderId, beanWeightInGrams, groundWeightOutGrams });
  it('is the mean of the brews with both weights, each counted once', () => {
    const brews = [brew('c40', 15, 14.8), brew('c40', 15, 14.7), brew('c40', 15, 14.6), brew('c40', 15, null), brew('c40', 15, 15.2), brew(null, 15, 14)];
    expect(retentionByGrinder(brews)).toEqual([{ key: 'c40', grams: 0.3, percent: 2, n: 3 }]);
  });
  it("averages the brews' percentages, whatever their dose, the most retained first", () => {
    // 0.5 of 10 g is 5%, 0.5 of 50 g is 1%: 3% on average, not 1 g of 60 (1.7%).
    expect(retentionByGrinder([brew('a', 18, 17.9), brew('b', 10, 9.5), brew('b', 50, 49.5)])).toEqual([
      { key: 'b', grams: 0.5, percent: 3, n: 2 },
      { key: 'a', grams: 0.1, percent: 0.6, n: 1 },
    ]);
  });
});
