import { describe, expect, it } from 'vitest';
import { steadyWindow, toleranceG } from './steady';
import { afterTare, type Act, startSteps, type WeighSteps, weighStep } from './weighSteps';

const VESSEL_G = 312.4;

// The steps on a scale sending 10 packets a second. Taring works at once.
function weighing(vesselG: number | null) {
  let steps: WeighSteps = startSteps();
  let recent = steadyWindow();
  let at = 0;
  const acts: Act[] = [];
  const read = (weightG: number) => {
    recent.add(weightG, (at += 100));
    const next = weighStep(steps, { weightG, steadyG: recent.steady(toleranceG(1)), atMs: at }, vesselG);
    steps = next.steps;
    if (next.act === null) return;
    acts.push(next.act);
    if (next.act === 'tare') tare();
  };
  const tare = () => {
    steps = afterTare(steps, vesselG);
    recent = steadyWindow();
  };
  const hold = (grams: number, seconds = 2) => {
    for (let i = 0; i < seconds * 10; i++) read(grams);
  };
  return { read, hold, tare, acts, now: () => steps };
}

describe('clearing the scale (F-SCALE-WEIGH)', () => {
  it('SCALE-WEIGH-9: moves on once the weight fell by more than 20 g and is steady', () => {
    const { hold, acts, now } = weighing(VESSEL_G);
    hold(544);
    expect(now().prompt).toBe('clear');
    hold(0, 1);
    expect(acts).toEqual([]);
    hold(0, 0.1);
    expect(acts).toEqual(['tare']);
    expect(now().prompt).toBe('vessel');
  });
  it.each([
    [544, 524, 'clear'], // exactly 20 g
    [544, 523.9, 'vessel'],
    [-161, -161, 'clear'], // cleared before the tap: It's empty is for that
    [0, 0, 'clear'],
  ] as const)('SCALE-WEIGH-9: from %s to %s g it is at: %s', (from, to, prompt) => {
    const { hold, now } = weighing(VESSEL_G);
    hold(from);
    hold(to);
    expect(now().prompt).toBe(prompt);
  });
  it('SCALE-WEIGH-9: a press on the scale is not a weight to fall from', () => {
    const { hold, now } = weighing(VESSEL_G);
    hold(544);
    hold(600, 0.5);
    hold(544);
    expect(now().prompt).toBe('clear');
  });
});

describe('with a vessel (F-SCALE-WEIGH)', () => {
  it('SCALE-WEIGH-10, 11: the first steady weight above the vessel fills in the total, and that is the end', () => {
    const { hold, tare, acts, now } = weighing(VESSEL_G);
    tare(); // It's empty
    expect(now().prompt).toBe('vessel');
    hold(0);
    hold(312.4); // the vessel without coffee
    hold(312.8);
    expect(acts).toEqual([]);
    hold(544.3);
    expect(acts).toEqual([{ fillG: 544.4 }]);
    expect(now()).toMatchObject({ prompt: 'end', filledG: 544.4 });
    hold(600);
    hold(0);
    expect(acts).toHaveLength(1);
  });
});

describe('weighed directly (F-SCALE-WEIGH)', () => {
  it('SCALE-WEIGH-12, 13: tares with the vessel on, then follows the steady weight, over a pause and down again', () => {
    const { read, hold, tare, acts, now } = weighing(null);
    tare(); // It's empty
    expect(now().prompt).toBe('empty');
    hold(2);
    expect(acts).toEqual([]);
    hold(280.3);
    expect(acts).toEqual(['tare']);
    expect(now().prompt).toBe('pour');
    hold(0);
    hold(0.5);
    expect(acts).toHaveLength(1);
    for (let grams = 0; grams < 120; grams += 4) read(grams);
    hold(120, 3); // a pause
    for (let grams = 120; grams < 231; grams += 4) read(grams);
    hold(231.7);
    expect(acts.slice(1)).toEqual([{ fillG: 120 }, { fillG: 232 }]);
    hold(-280); // the vessel is lifted off
    expect(now()).toMatchObject({ prompt: 'pour', filledG: 232 });
    hold(229.8);
    expect(acts.at(-1)).toEqual({ fillG: 230 });
  });
});

describe('a weight that does not settle (F-SCALE-WEIGH)', () => {
  const wobble = (read: (grams: number) => void, seconds: number, grams = 544) => {
    for (let i = 0; i < seconds * 5; i++) {
      read(grams);
      read(grams + 1);
    }
  };
  it('SCALE-WEIGH-18: says so after 10 seconds without a steady weight, and goes on', () => {
    const { read, hold, tare, acts, now } = weighing(VESSEL_G);
    tare();
    wobble(read, 10);
    expect(now().unsettled).toBe(false);
    wobble(read, 0.2);
    expect(now()).toMatchObject({ prompt: 'vessel', unsettled: true });
    hold(544.3);
    expect(now().unsettled).toBe(false);
    expect(acts).toEqual([{ fillG: 544.4 }]);
  });
  it('SCALE-WEIGH-18: nothing on the scale has no time limit, and a steady weight starts the 10 seconds again', () => {
    const { read, hold, tare, now } = weighing(VESSEL_G);
    tare();
    wobble(read, 20, -50);
    expect(now().unsettled).toBe(false);
    wobble(read, 6);
    hold(300);
    wobble(read, 6);
    expect(now().unsettled).toBe(false);
  });
});
