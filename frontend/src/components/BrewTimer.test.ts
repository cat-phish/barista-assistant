import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StepFields } from '../api/types';
import { fakeBluetooth, fakeScale, hex, weighing } from '../lib/btScale/fakeScale.testing';
import { useAuthStore } from '../stores/auth';
import { useScaleStore } from '../stores/scale';
import { DEFAULT_PREFERENCES } from '../composables/usePreferences';
import BrewTimer from './BrewTimer.vue';

const START = hex('03 0A 04 00 00 0D');
const STOP = hex('03 0A 05 00 00 0C');
const RESET = hex('03 0A 06 00 00 0F');

const step = (fields: Partial<StepFields>): StepFields => ({
  stepType: 'pour', label: null, durationSec: 30, advance: 'auto', targetWaterGrams: null, targetTempC: null,
  pressureBar: null, pressureEndBar: null, flowRate: null, flowEndRate: null, scalesWithBatch: false,
  kettleSetC: null, pourStyle: null, pourRateGs: null, noteBefore: null, noteAfter: null, ...fields,
});
const open = (props: Partial<InstanceType<typeof BrewTimer>['$props']> = {}) =>
  mount(BrewTimer, {
    props: {
      recipeName: 'V60', subtitle: '', steps: [step({ targetWaterGrams: 150 }), step({ stepType: 'wait' })], espresso: false, methodKind: 'filter', flowUnit: 'g_s',
      expectedFinishMinSec: null, expectedFinishMaxSec: null, firstDropWindow: null, machine: null, waterTempC: null, plannedShotGrams: null, ...props,
    },
  });

let scale: ReturnType<typeof fakeScale>;
const sent = () => scale.command.writeValueWithResponse.mock.calls.map(([bytes]) => bytes);
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
async function weigh(grams: number): Promise<void> {
  scale.send(weighing(grams));
  await seconds(0.05); // the next frame
}

beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  setActivePinia(createPinia());
  scale = fakeScale();
  Object.defineProperty(navigator, 'bluetooth', { value: fakeBluetooth(scale), configurable: true });
  useScaleStore().setSwitch(true);
  await useScaleStore().connect();
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'bluetooth');
});

describe('the weight on the timer (F-BT-SCALE)', () => {
  it('BT-SCALE-3, 21: shows nothing without a scale', () => {
    useScaleStore().setSwitch(false);
    expect(open().find('.timer-weight').exists()).toBe(false);
  });
  it("BT-SCALE-21: shows the weight, the step's target and the flow", async () => {
    const timer = open();
    await weigh(142);
    expect(timer.get('.current .timer-weight').text()).toBe('142.0 / 150 g · 4.3 g/s');
  });
  it('BT-SCALE-21: a step without a target shows the weight and flow only', async () => {
    const timer = open({ steps: [step({ stepType: 'wait' })] });
    await weigh(142);
    expect(timer.get('.current .timer-weight').text()).toBe('142.0 g · 4.3 g/s');
  });
  it('BT-SCALE-21: takes the place of the step name, which goes in the label', async () => {
    const timer = open({ steps: [step({ label: 'Main pour', targetWaterGrams: 150 })] });
    expect(timer.get('.current .label').text()).toBe('Step 1 of 1 · Main pour');
    useScaleStore().setSwitch(false);
    await seconds(0);
    expect(timer.get('.current .label').text()).toBe('Step 1 of 1 · Pour');
    expect(timer.get('.current .sub-row').text()).toContain('Main pour');
  });
  it.each([
    ['without a target on the step', [step({ stepType: 'preinfusion' })]],
    ['without steps', []],
  ])('BT-SCALE-21: an espresso %s uses the planned shot weight', async (_name, steps) => {
    const timer = open({ espresso: true, methodKind: 'espresso', steps, plannedShotGrams: 36 });
    await weigh(20.4);
    expect(timer.get('.timer-weight').text()).toBe('20.4 / 36 g · 4.3 g/s');
  });
  it('BT-SCALE-21: a flow below zero shows as 0.0', async () => {
    const timer = open();
    const lifted = hex(weighing(142));
    lifted[10] = 0x2d;
    lifted[19] = lifted[19]! ^ 0x2b ^ 0x2d;
    scale.send([...lifted].map((b) => b.toString(16)).join(' '));
    await seconds(0.05);
    expect(timer.get('.timer-weight').text()).toContain('· 0.0 g/s');
  });
  it('BT-SCALE-11: a lost connection shows no weight', async () => {
    const timer = open();
    await weigh(142);
    scale.drop();
    await seconds(0);
    expect(timer.get('.timer-weight').text()).toBe('– / 150 g');
  });
  it('BT-SCALE-22: changes colour near and over the target, unless the setting is off', async () => {
    const timer = open();
    const classes = () => timer.get('.timer-weight .live').classes();
    await weigh(139);
    expect(classes()).toEqual(['live']);
    await weigh(140);
    expect(classes()).toContain('near');
    await weigh(150.1);
    expect(classes()).toContain('over');
    useScaleStore().setColour(false);
    await seconds(0);
    expect(classes()).toEqual(['live']);
  });
  it('BT-SCALE-23: going over the target stays on the step', async () => {
    const timer = open();
    await timer.get('.btn.primary').trigger('click');
    await weigh(200);
    expect(timer.get('.current').text()).toContain('Step 1 of 2');
  });
});

describe("the scale's own timer (F-BT-SCALE)", () => {
  it('BT-SCALE-29: starts when the clock does, after the start delay', async () => {
    useAuthStore().user = { preferences: { ...DEFAULT_PREFERENCES, startDelays: { filter: 3 } } } as never;
    const timer = open();
    await timer.get('.btn.primary').trigger('click');
    await seconds(2.9);
    expect(sent()).toEqual([]);
    await seconds(0.2);
    expect(sent()).toEqual([STOP, RESET, START]);
  });
  it('BT-SCALE-29: Finish & Save stops it, and leaving after that sends nothing more', async () => {
    const timer = open();
    await timer.get('.btn.primary').trigger('click');
    await seconds(10);
    await timer.get('.btn.success').trigger('click');
    timer.unmount();
    await seconds(0);
    expect(sent()).toEqual([STOP, RESET, START, STOP]);
  });
  it('BT-SCALE-29: leaving the timer stops it', async () => {
    const timer = open();
    await timer.get('.btn.primary').trigger('click');
    await seconds(10);
    timer.unmount();
    await seconds(0);
    expect(sent()).toEqual([STOP, RESET, START, STOP]);
  });
  it('BT-SCALE-29: a scale that refuses every command never blocks the brew', async () => {
    scale.command.writeValueWithResponse.mockRejectedValue(new Error('refused'));
    const timer = open();
    await timer.get('.btn.primary').trigger('click');
    await seconds(10);
    await timer.get('.btn.success').trigger('click');
    await seconds(0);
    expect(timer.emitted('complete')).toEqual([[10, [], null]]);
  });
  it('BT-SCALE-25: Finish & Save gives the highest steady weight, whatever is on the scale then', async () => {
    const timer = open();
    await weigh(0);
    await timer.get('.btn.primary').trigger('click');
    for (const grams of [251.2, -312.5]) for (let i = 0; i < 40; i++) await weigh(grams);
    await timer.get('.btn.success').trigger('click');
    await seconds(0);
    expect(timer.emitted('complete')).toEqual([[4, [], 251.2]]);
  });
  it('BT-SCALE-27: a zero read on an earlier timer page does not count', async () => {
    open().unmount();
    await weigh(0);
    const timer = open();
    await timer.get('.btn.primary').trigger('click');
    for (let i = 0; i < 40; i++) await weigh(251.2);
    await timer.get('.btn.success').trigger('click');
    await seconds(0);
    expect(timer.emitted('complete')).toEqual([[2, [], null]]);
  });
  it('BT-SCALE-30: hints at timing mode when its time does not move', async () => {
    const timer = open();
    await timer.get('.btn.primary').trigger('click');
    await weigh(0);
    expect(timer.text()).not.toContain('timing mode');
    await seconds(2);
    expect(timer.text()).toContain('timing mode');
  });
});

describe('start on first pour (F-BT-SCALE)', () => {
  const WAITING = 'Waiting for the first pour';
  const lock = { request: vi.fn(), release: vi.fn(async () => undefined) };
  beforeEach(() => {
    useScaleStore().setFirstPour(true);
    lock.release.mockClear();
    lock.request.mockReset().mockImplementation(async () => Object.assign(new EventTarget(), { release: lock.release }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request: lock.request }, configurable: true });
  });
  afterEach(() => Reflect.deleteProperty(navigator, 'wakeLock'));
  async function tare(): Promise<void> {
    void useScaleStore().tare();
    await weigh(0);
  }

  it('BT-SCALE-31, 32: waits after Tare with the screen awake, then pouring starts the clock', async () => {
    const timer = open();
    expect(timer.text()).not.toContain(WAITING);
    await tare();
    expect(timer.text()).toContain(WAITING);
    expect(lock.request).toHaveBeenCalledOnce();
    await weigh(3);
    expect(timer.text()).not.toContain(WAITING);
    expect(timer.find('.btn.success').exists()).toBe(true);
    expect(lock.release).not.toHaveBeenCalled();
  });
  it('BT-SCALE-32: pouring skips the start delay and any prep left', async () => {
    useAuthStore().user = { preferences: { ...DEFAULT_PREFERENCES, startDelays: { filter: 5 } } } as never;
    const timer = open({ prepSteps: [step({ stepType: 'wait', durationSec: 60 }), step({ stepType: 'wait' })] });
    await tare();
    await weigh(3);
    expect(timer.text()).toContain('Step 1 of 2');
    expect(timer.find('.btn.success').exists()).toBe(true);
  });
  it('BT-SCALE-32: Start still works, and pouring during its countdown starts the clock at once', async () => {
    useAuthStore().user = { preferences: { ...DEFAULT_PREFERENCES, startDelays: { filter: 5 } } } as never;
    const timer = open();
    await tare();
    await timer.get('.btn.primary').trigger('click');
    expect(timer.text()).toContain('Get ready');
    await weigh(3);
    await seconds(10);
    await timer.get('.btn.success').trigger('click');
    await seconds(0);
    expect(timer.emitted('complete')?.[0]?.[0]).toBe(10); // the countdown didn't start it again
  });
  it('BT-SCALE-33: a lost connection ends the waiting and lets the screen sleep', async () => {
    const timer = open();
    await tare();
    scale.drop();
    await seconds(0);
    expect(timer.text()).not.toContain(WAITING);
    expect(lock.release).toHaveBeenCalledOnce();
  });
  it.each(['espresso', 'stovetop', 'other', null] as const)('BT-SCALE-31, 33: never for %s', async (methodKind) => {
    const timer = open({ methodKind, espresso: methodKind === 'espresso' });
    await tare();
    expect(timer.text()).not.toContain(WAITING);
    await weigh(50);
    expect(timer.find('.btn.primary').exists()).toBe(true);
  });
});
