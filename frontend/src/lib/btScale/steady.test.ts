import { describe, expect, it } from 'vitest';
import { flowAverage, isFirstPour, isLift, liftWatch, nearTarget, roundWeight, steadyPeak, steadyWindow } from './steady';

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

describe('the live pour rate (F-POUR-RATE)', () => {
  it('POUR-RATE-7: averages every packet of the last second', () => {
    const flow = flowAverage();
    expect(flow.average()).toBeNull();
    flow.add(9, 0);
    flow.add(2, 100);
    flow.add(4, 999);
    expect(flow.average()).toBe(5);
    flow.add(6, 1000); // the first one is a second old
    expect(flow.average()).toBe(4);
    flow.clear();
    expect(flow.average()).toBeNull();
  });
  it('POUR-RATE-7: is never below 0', () => {
    const flow = flowAverage();
    flow.add(-3, 0);
    flow.add(1, 100);
    expect(flow.average()).toBe(0);
  });
});

describe('the steady weight (F-SCALE-WEIGH)', () => {
  // Ten readings a second, repeating these weights for 1.5 s.
  const over = (...weights: number[]) => {
    const recent = steadyWindow();
    for (let i = 0; i <= 15; i++) recent.add(weights[i % weights.length]!, i * 100);
    return recent;
  };
  it.each([
    [[14.9, 15, 15, 15.1], 0.3, 15],
    [[14.8, 15, 15.2], 0.3, null],
    [[14.8, 15, 15.2], 0.5, 15],
    [[251.2, 251.5], 0.3, 251.5],
    [[251.2, 251.51], 0.3, null],
    [[231.5, 232], 0.5, 232],
    [[231.5, 232.01], 0.5, null],
  ])('SCALE-WEIGH-1: readings of %s g within %s g give the middle one: %s', (weights, tolerance, steady) => {
    expect(over(...weights).steady(tolerance)).toBe(steady);
  });
  it('SCALE-WEIGH-1: one odd reading does not become the weight', () => {
    expect(over(15, 15, 15, 15, 15, 15, 15.3).steady(0.3)).toBe(15);
  });
  it('SCALE-WEIGH-2: takes a full second, again after it is cleared', () => {
    const recent = steadyWindow();
    for (let at = 0; at < 1000; at += 100) recent.add(15, at);
    expect(recent.steady(0.3)).toBeNull();
    recent.add(15, 1000);
    expect(recent.steady(0.3)).toBe(15);
    recent.clear();
    for (let at = 1100; at < 2100; at += 100) recent.add(15, at);
    expect(recent.steady(0.3)).toBeNull();
    recent.add(15, 2100);
    expect(recent.steady(0.3)).toBe(15);
  });
  it.each([
    [544.3, 1, 312.4, 544.4], // a yield of 232 g
    [544.3, 0.1, 312.4, 544.3],
    [231.7, 1, 0, 232],
    [232.5, 1, 0, 233],
    [18.26, 0.1, 0, 18.3],
    [36.35, 0.1, 0, 36.4],
    [0.4, 1, 0, 0],
  ] as const)('SCALE-WEIGH-1, 3: %s g to %s g, in a vessel of %s g, is %s', (weight, to, vessel, rounded) => {
    expect(roundWeight(weight, to, vessel)).toBe(rounded);
  });
});

describe('the highest steady weight (F-BT-SCALE)', () => {
  // A scale sending 10 packets a second; hold() is a weight that stays.
  function scale(toleranceG = 0.3) {
    const peak = steadyPeak(toleranceG);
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
    [251.2, 251.5, 0.3, 251.5],
    [251.2, 251.51, 0.3, 0],
    [251.2, 251.7, 0.5, 251.7],
  ])('BT-SCALE-24, SCALE-WEIGH-6: %s to %s g within %s g gives %s', (low, high, tolerance, highest) => {
    const { peak, read } = scale(tolerance);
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

describe('lifting the brewer (F-SCALE-START)', () => {
  it.each([
    [-412, true],
    [-20.01, true],
    [-20, false],
    [0, false],
  ])('SCALE-START-7: %s g after a tare is a lift: %s', (weight, lift) => {
    expect(isLift(weight)).toBe(lift);
  });

  function scale() {
    const lift = liftWatch();
    let at = 0;
    const read = (grams: number, brewing = true) => lift.add(grams, (at += 100), brewing);
    const hold = (grams: number, brewing = true) => {
      let lifted = false;
      for (let i = 0; i < 20; i++) lifted = read(grams, brewing);
      return lifted;
    };
    return { lift, read, hold };
  }

  it('SCALE-START-22: lifted from more than 20 g below the last steady weight, until back within 20 g of it', () => {
    const { read, hold } = scale();
    hold(150.3);
    expect(read(130.3)).toBe(false);
    expect(read(130.29)).toBe(true);
    expect(hold(-262)).toBe(true); // a steady weight in the air isn't one to come back to
    expect(read(130.29)).toBe(true);
    expect(read(130.3)).toBe(false);
  });
  it('SCALE-START-22: back above it with what was poured in the air, and a later lift counts', () => {
    const { lift, read, hold } = scale();
    lift.restart(); // the tare
    expect(read(-412)).toBe(true);
    expect(hold(-412)).toBe(true);
    expect(hold(125)).toBe(false);
    expect(read(-287)).toBe(true);
    expect(read(180)).toBe(false);
  });
  it('SCALE-START-22: a slow loss is not a lift', () => {
    const { hold } = scale();
    for (const grams of [150, 135, 120, 105]) expect(hold(grams)).toBe(false);
  });
  it('SCALE-START-22: only while brewing: before it, the weight to compare with follows along', () => {
    const { read, hold } = scale();
    hold(412, false);
    expect(hold(0, false)).toBe(false);
    expect(read(0)).toBe(false);
    expect(read(-21)).toBe(true);
  });
  it('SCALE-START-5, 22: a connection lost before the brew forgets the weight, one lost during it does not', () => {
    const { lift, read, hold } = scale();
    hold(412, false);
    lift.gap(false);
    expect(read(0)).toBe(false); // the scale was switched off and on
    hold(150);
    lift.gap(true);
    expect(read(-262)).toBe(true);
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
