import { describe, expect, it } from 'vitest';
import { nearTarget } from './steady';

describe('near and over the target (F-BT-SCALE)', () => {
  it.each([
    [139, 150, null],
    [139.9, 150, null],
    [140, 150, 'near'],
    [150, 150, 'near'],
    [150.1, 150, 'over'],
    // Under 100 g it's 10% of the target, not 10 g.
    [32.3, 36, null],
    [32.4, 36, 'near'],
    [36.1, 36, 'over'],
    [26.9, 29.9, null], // 26.91
    [27, 29.9, 'near'],
  ] as const)('BT-SCALE-22: %s g of %s g is %s', (weight, target, state) => {
    expect(nearTarget(weight, target)).toBe(state);
  });
});
