import { describe, expect, it } from 'vitest';
import { isFirstPour, nearTarget, steadyPeak } from './steady';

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

describe('the highest steady weight (F-BT-SCALE)', () => {
  // A scale sending 10 packets a second; hold() is a weight that stays.
  function scale() {
    const peak = steadyPeak();
    let at = 0;
    const read = (...weights: number[]) => weights.forEach((grams) => peak.add(grams, (at += 100)));
    const hold = (grams: number, seconds: number) => read(...Array<number>(Math.round(seconds * 10)).fill(grams));
    return { peak, read, hold };
  }

  it('BT-SCALE-24: counts a weight once it has held for 1 s', () => {
    const { peak, hold } = scale();
    hold(100, 1); // the first to the last is 0.9 s
    expect(peak.highest()).toBe(0);
    hold(100, 0.1);
    expect(peak.highest()).toBe(100);
  });
  it.each([
    [251.2, 251.5, 251.2],
    [251.2, 251.51, 0],
  ])('BT-SCALE-24: %s to %s g gives %s', (low, high, highest) => {
    const { peak, read } = scale();
    for (let i = 0; i < 10; i++) read(low, high);
    expect(peak.highest()).toBe(highest);
  });
  it('BT-SCALE-24: a pour counts only where it settles', () => {
    const { peak, read, hold } = scale();
    hold(50, 2);
    read(...Array.from({ length: 50 }, (_, i) => 50 + i * 4));
    expect(peak.highest()).toBe(50);
    hold(250.4, 2);
    expect(peak.highest()).toBe(250.4);
  });
  it('BT-SCALE-24: a short bump does not count', () => {
    const { peak, hold } = scale();
    hold(251.2, 2);
    hold(320, 0.5);
    hold(251.2, 2);
    expect(peak.highest()).toBe(251.2);
  });
  it('BT-SCALE-25: lifting the dripper off leaves it', () => {
    const { peak, hold } = scale();
    hold(251.2, 2);
    hold(-312.5, 5);
    expect(peak.highest()).toBe(251.2);
  });
  it('BT-SCALE-24: starts over from zero after a tare', () => {
    const { peak, hold } = scale();
    hold(612.4, 2);
    peak.restart();
    expect(peak.highest()).toBe(0);
    hold(612.4, 0.5); // what held before the tare is forgotten too
    expect(peak.highest()).toBe(0);
    hold(36.4, 2);
    expect(peak.highest()).toBe(36.4);
  });
  it('BT-SCALE-24: a gap in the readings keeps it, but no weight holds across one', () => {
    const { peak, hold } = scale();
    hold(150, 2);
    hold(200, 0.5);
    peak.gap();
    hold(200, 0.6);
    expect(peak.highest()).toBe(150);
    hold(200, 0.5);
    expect(peak.highest()).toBe(200);
  });
});

describe('the first pour (F-BT-SCALE)', () => {
  it.each([
    [-312.5, false],
    [0, false],
    [2, false],
    [2.01, true],
  ])('BT-SCALE-31: %s g after a tare is a pour: %s', (weight, pour) => {
    expect(isFirstPour(weight)).toBe(pour);
  });
});
