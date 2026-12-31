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
  kettleSetC: null, pourStyle: null, pourRateGs: null, noteBefore: null, noteAfter: null, records: null, tempOffsetC: null, kettleOffsetC: null, ...fields,
});
const open = (props: Partial<InstanceType<typeof BrewTimer>['$props']> = {}) =>
  mount(BrewTimer, {
    props: {
      recipeName: 'V60', beanName: 'Kenya', amountsLine: '', steps: [step({ targetWaterGrams: 150 }), step({ stepType: 'wait' })], espresso: false, methodKind: 'filter', flowUnit: 'g_s',
      expectedFinishMinSec: null, expectedFinishMaxSec: null, firstDropWindow: null, machine: null, waterTempC: null, plannedShotGrams: null, ...props,
    },
  });

let scale: ReturnType<typeof fakeScale>;
const sent = () => scale.command.writeValueWithResponse.mock.calls.map(([bytes]) => bytes);
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
// Moves the brew's clock without drawing the frames between: 30 s of them takes over half a second.
const skip = (n: number) => vi.setSystemTime(Date.now() + n * 1000);
async function weigh(grams: number, flowGs?: number): Promise<void> {
  scale.send(weighing(grams, undefined, flowGs));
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
    expect(timer.get('.current .timer-weight').text()).toBe('142.0 / 150 g4.5 g/s'); // two lines
  });
  it('BT-SCALE-21: a step without a target shows the weight and flow only', async () => {
    const timer = open({ steps: [step({ stepType: 'wait' })] });
    await weigh(142);
    expect(timer.get('.current .timer-weight').text()).toBe('142.0 g · 4.5 g/s');
  });
  it('EASY-MODE-15: by volume, the target is in ml and the live weight stays in grams', async () => {
    const timer = open({ espresso: true, methodKind: 'espresso', steps: [], plannedShotGrams: 36, shotUnit: 'ml' });
    await weigh(30.1, 1.2);
    expect(timer.get('.timer-weight').text()).toBe('30.1 g / 36 ml · 1.2 g/s');
  });
  it('EASY-MODE-15: by volume leaves non-espresso water targets in grams', async () => {
    const timer = open({ espresso: false, methodKind: 'stovetop', steps: [step({ targetWaterGrams: 150 })], shotUnit: 'ml' });
    await weigh(142);
    expect(timer.get('.current .timer-weight').text()).toBe('142.0 / 150 g · 4.5 g/s');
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
    const timer = open({ espresso: true, methodKind: 'espresso', steps: [] });
    await weigh(20, -4.3);
    expect(timer.get('.timer-weight').text()).toBe('20.0 g · 0.0 g/s');
  });
  it('BT-SCALE-11: a lost connection shows no weight', async () => {
    const timer = open();
    await weigh(142);
    scale.drop();
    await seconds(0);
    expect(timer.get('.timer-weight').text()).toBe('– / 150 g');
  });
  it('SCALE-START-4, 5: off when the clock starts, there is no weight until it is back', async () => {
    const back = scale.gatt.connect.getMockImplementation()!;
    scale.gatt.connect.mockRejectedValue(new Error('off'));
    const timer = open();
    scale.drop();
    await timer.get('.btn.primary').trigger('click');
    expect(timer.find('.timer-weight').exists()).toBe(false);
    scale.gatt.connect.mockImplementation(back);
    await seconds(3);
    await weigh(80);
    expect(timer.get('.timer-weight').text()).toContain('80.0 / 150 g');
  });
  it('SCALE-START-6: dropping out while the clock runs keeps its place', async () => {
    const timer = open();
    await timer.get('.btn.primary').trigger('click');
    await weigh(80);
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
    await weigh(150.4); // compared in whole grams
    expect(classes()).toContain('near');
    await weigh(151);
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

describe('the live pour rate and the bigger readout (F-POUR-RATE)', () => {
  const POUR = step({ targetWaterGrams: 150, targetTempC: 89, label: 'Second pour' });
  const rate = (timer: ReturnType<typeof open>) => timer.get('.rate').text();
  const colour = (timer: ReturnType<typeof open>) => timer.get('.rate .live').classes().filter((c) => c !== 'live');

  it('POUR-RATE-12, 14: shows the weight, the rate and its target big, with the instruction under them', async () => {
    const timer = open({ steps: [POUR], pourTargets: [10 / 3] });
    await weigh(142.34);
    expect(timer.get('.current .label').text()).toBe('Step 1 of 1 · Second pour');
    expect(timer.get('.readout .weight').text()).toBe('142.3 / 150 g');
    expect(rate(timer)).toBe('4.5 / 3.5 g/s');
    expect(timer.get('.readout').text()).toContain('0:30');
    expect(timer.get('.instruction').text()).toBe('Pour to 150 g (+150) at 89 °C');
  });
  it('POUR-RATE-19: the first pour beside the current step leaves out what it adds, the same as its pour-to', () => {
    const timer = open({ steps: [step({ stepType: 'wait' }), step({ stepType: 'bloom', targetWaterGrams: 100 })] });
    expect(timer.get('[aria-label="Next step"]').text()).toContain('Bloom pour · Pour to 100 g · 0:30');
  });
  it('POUR-RATE-14: without a target rate it shows the live one only', async () => {
    const timer = open({ steps: [POUR] });
    await weigh(142);
    expect(rate(timer)).toBe('4.5 g/s');
    expect(colour(timer)).toEqual([]);
  });
  it('POUR-RATE-7: averages the last second of packets', async () => {
    const timer = open({ steps: [POUR] });
    await weigh(100, 2);
    await weigh(104, 6);
    expect(rate(timer)).toBe('4.0 g/s');
    await seconds(1);
    await weigh(110, 6);
    expect(rate(timer)).toBe('6.0 g/s');
  });
  it('POUR-RATE-8 to 10: colours the rate by its distance from the target, unless the setting is off', async () => {
    const timer = open({ steps: [POUR], pourTargets: [5] });
    for (const [flow, colours] of [[5, ['good']], [3.5, ['off']], [8, ['wrong']], [0.3, []]] as const) {
      await seconds(1);
      await weigh(100, flow);
      expect(colour(timer)).toEqual(colours);
    }
    await seconds(1);
    await weigh(149.6, 5); // reached, in whole grams
    expect(colour(timer)).toEqual([]);
    await weigh(100, 5);
    expect(colour(timer)).toEqual(['good']);
    useScaleStore().setColour(false);
    await seconds(0);
    expect(colour(timer)).toEqual([]);
  });
  it('POUR-RATE-9: no colour while the brewer is lifted, whatever starts the clock', async () => {
    const timer = open({ steps: [POUR], pourTargets: [5] });
    await timer.get('.btn.primary').trigger('click');
    for (let i = 0; i < 25; i++) await weigh(100, 5);
    expect(colour(timer)).toEqual(['good']);
    await weigh(-300, 5);
    expect(useScaleStore().lifted).toBe(true);
    expect(colour(timer)).toEqual([]);
  });
  it('POUR-RATE-16: reconnecting shows the weight as – and no rate, with the line kept', async () => {
    const timer = open({ steps: [POUR], pourTargets: [5] });
    await weigh(142);
    scale.drop();
    await seconds(0);
    expect(timer.get('.weight').text()).toBe('– / 150 g');
    expect(rate(timer)).toBe('');
  });
  it.each([
    ['a step without a pour', { steps: [step({ stepType: 'wait' })] }],
    ['espresso', { espresso: true, methodKind: 'espresso', steps: [step({ stepType: 'pressure', pressureBar: 9 })] }],
    ['stovetop', { methodKind: 'stovetop', steps: [POUR] }],
  ] as const)('POUR-RATE-17: %s keeps its layout with a scale', async (_name, props) => {
    const timer = open(props as unknown as Parameters<typeof open>[0]);
    await weigh(14.24);
    expect(timer.find('.readout').exists()).toBe(false);
    expect(timer.get('.sub-row .timer-weight').text()).toMatch(_name === 'espresso' ? /^14\.2 g · 4\.3 g\/s$/ : /^14\.2( \/ 150)? g · 4\.5 g\/s$/);
  });
  it('POUR-RATE-17: without a scale the instruction is the big line', () => {
    useScaleStore().setSwitch(false);
    const timer = open({ steps: [POUR], pourTargets: [10 / 3] });
    expect(timer.find('.readout').exists()).toBe(false);
    expect(timer.get('.main-row h3').text()).toBe('Pour to 150 g (+150) at 89 °C');
    expect(timer.find('.pour-row').exists()).toBe(false); // a worked-out rate doesn't show
  });
  it('POUR-RATE-18: a typed rate, raised for the batch, shows in its row without a scale and in the readout with one', async () => {
    const timer = open({ steps: [step({ targetWaterGrams: 200, pourStyle: 'laminar', pourRateGs: 5 }), step({ targetWaterGrams: 300, pourRateGs: 5 })], pourTargets: [20 / 3, 5] });
    expect(timer.get('.pour-row').text()).toBe('Laminar');
    expect(timer.get('[aria-label="Next step"]').text()).toContain('~5 g/s');
    await weigh(80);
    expect(rate(timer)).toBe('4.5 / 6.5 g/s');
    useScaleStore().setSwitch(false);
    await seconds(0);
    expect(timer.get('.pour-row').text()).toBe('Laminar · ~6.7 g/s');
  });
  it('POUR-RATE-20: after a pour, the readout keeps its target until the next pour, and after the last step', async () => {
    const timer = open({ steps: [step({ targetWaterGrams: 50 }), step({ stepType: 'wait' }), POUR, step({ stepType: 'swirl' })], pourTargets: [5, null, 5, null] });
    await timer.get('.btn.primary').trigger('click');
    const shown = () => [timer.get('.current .label').text().slice(0, 9), timer.get('.readout .weight').text(), rate(timer), timer.get('.instruction').text()];
    await weigh(48.2);
    expect(shown()).toEqual(['Step 1 of', '48.2 / 50 g', '4.5 / 5.0 g/s', 'Pour to 50 g (+50)']);
    skip(30);
    await weigh(48.2);
    expect(shown()).toEqual(['Step 2 of', '48.2 / 50 g', '4.5 g/s', 'Wait / drawdown']);
    expect(colour(timer)).toEqual([]);
    skip(30);
    await weigh(60);
    expect(shown().slice(0, 2)).toEqual(['Step 3 of', '60.0 / 150 g']);
    skip(30);
    await weigh(148.9);
    expect(shown()).toEqual(['Step 4 of', '148.9 / 150 g', '4.5 g/s', 'Swirl']);
    skip(30);
    await weigh(149);
    expect(shown()).toEqual(['All steps', '149.0 / 150 g', '4.5 g/s', 'Drawdown / finishing']);
  });
  it('POUR-RATE-21: nothing of a varying height is above the weight', () => {
    const steps = [step({ targetWaterGrams: 150, noteBefore: 'Open switch' })];
    const timer = open({ steps });
    expect(timer.get('.current').element.children[1]!.className).toContain('readout');
    expect(timer.get('.current .step-note.before').text()).toBe('Open switch');
    const oneLine = (t: ReturnType<typeof open>) => t.get('[aria-label="Previous step"]').classes().includes('one-line');
    expect(oneLine(timer)).toBe(true);
    expect(oneLine(open({ steps, methodKind: 'stovetop' }))).toBe(false);
    useScaleStore().setSwitch(false);
    expect(oneLine(open({ steps }))).toBe(false);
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
    expect(timer.emitted('complete')).toEqual([[4, [], 251]]);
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

describe('prep steps before the clock (F-SCALE-START)', () => {
  const prepSteps = [step({ stepType: 'prep', label: 'Rinse', durationSec: 60 }), step({ stepType: 'prep', label: 'Grind', durationSec: null }), step({ stepType: 'prep', label: 'Boil', durationSec: null })];
  const main = (timer: ReturnType<typeof open>) => timer.get('.controls .btn.primary');
  const press = (timer: ReturnType<typeof open>, label: string) => timer.findAll('button').find((b) => b.text() === label)!.trigger('click');

  it.each(['filter', 'espresso', 'stovetop', 'other', null] as const)('SCALE-START-19: they hold back the clock and are counted, %s', async (methodKind) => {
    const espresso = methodKind === 'espresso';
    const timer = open({ prepSteps, methodKind, espresso });
    for (const count of ['Prep 0/3 done', 'Prep 1/3 done', 'Prep 2/3 done']) {
      expect(main(timer).text()).toBe(count);
      expect(main(timer).attributes('disabled')).toBeDefined();
      await press(timer, 'Done');
    }
    expect(main(timer).text()).toBe(espresso ? 'Start shot' : 'Start brew');
    expect(main(timer).attributes('disabled')).toBeUndefined();
    expect(timer.text()).not.toContain('Skip all');
    await main(timer).trigger('click');
    expect(timer.find('.btn.success').exists()).toBe(true);
  });
  it('SCALE-START-20: Skip all skips the rest, a countdown that is running too', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    const timer = open({ prepSteps });
    await press(timer, 'Start 1:00');
    await seconds(10);
    await press(timer, 'Skip all');
    expect(timer.get('[aria-label="Previous step"]').text()).toContain('Boil · skipped');
    expect(main(timer).text()).toBe('Start brew');
    await seconds(60);
    expect(vibrate).not.toHaveBeenCalled();
    Reflect.deleteProperty(navigator, 'vibrate');
  });
  it('SCALE-START-21: without prep steps there is no count and no Skip all', () => {
    const timer = open();
    expect(main(timer).text()).toBe('Start brew');
    expect(timer.text()).not.toMatch(/Prep|Skip all/);
  });
});

describe('tare and wait for the first pour (F-SCALE-START)', () => {
  const WAITING = 'Waiting for the first pour: it starts the clock.';
  const lock = { request: vi.fn(), release: vi.fn(async () => undefined) };
  beforeEach(() => {
    lock.release.mockClear();
    lock.request.mockReset().mockImplementation(async () => Object.assign(new EventTarget(), { release: lock.release }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request: lock.request }, configurable: true });
    useAuthStore().user = { preferences: { ...DEFAULT_PREFERENCES, startDelays: { filter: 5 } } } as never;
  });
  afterEach(() => Reflect.deleteProperty(navigator, 'wakeLock'));
  const main = (timer: ReturnType<typeof open>) => timer.get('.controls .btn.primary');
  const openPour = (props: Parameters<typeof open>[0] = {}) => open({ startTrigger: 'pour', ...props });
  const running = (timer: ReturnType<typeof open>) => timer.find('.btn.success').exists();
  // Taps the main button; the scale then reads that weight.
  async function tapAndTare(timer: ReturnType<typeof open>, grams = 0): Promise<void> {
    await main(timer).trigger('click');
    await weigh(grams);
  }

  it('SCALE-START-11 to 13: tares, waits with the screen awake, then a pour starts the clock without the delay or a beep', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    const timer = openPour();
    expect(main(timer).text()).toBe('Tare & wait for first pour');
    await main(timer).trigger('click');
    expect(main(timer).attributes('disabled')).toBeDefined(); // until the scale has tared
    expect(timer.text()).not.toContain(WAITING);
    await weigh(0);
    expect(timer.text()).toContain(WAITING);
    expect(main(timer).text()).toBe('Start now');
    expect(main(timer).attributes('disabled')).toBeUndefined();
    expect(lock.request).toHaveBeenCalledOnce();
    await weigh(3);
    expect(timer.text()).not.toContain(WAITING);
    expect(running(timer)).toBe(true);
    expect(lock.release).not.toHaveBeenCalled();
    expect(vibrate).not.toHaveBeenCalled();
    Reflect.deleteProperty(navigator, 'vibrate');
  });
  it('SCALE-START-14: Start now starts the clock at once, once', async () => {
    const timer = openPour();
    await tapAndTare(timer);
    await main(timer).trigger('click');
    expect(running(timer)).toBe(true);
    await seconds(4);
    await weigh(3);
    await seconds(6);
    await timer.get('.btn.success').trigger('click');
    await seconds(0);
    expect(timer.emitted('complete')?.[0]?.[0]).toBe(10);
  });
  it('SCALE-START-15: Tare in the bar ends the waiting and lets the screen sleep', async () => {
    const timer = openPour();
    await tapAndTare(timer);
    void useScaleStore().tare();
    await weigh(0);
    expect(main(timer).text()).toBe('Tare & wait for first pour');
    expect(lock.release).toHaveBeenCalledOnce();
    await weigh(3);
    expect(running(timer)).toBe(false);
  });
  it('SCALE-START-16: after a failed tare it is a plain Start brew, until a Tare works', async () => {
    const timer = openPour();
    await tapAndTare(timer, 312.5);
    await seconds(2);
    expect(main(timer).text()).toBe('Start brew');
    void useScaleStore().tare();
    await weigh(0);
    expect(main(timer).text()).toBe('Tare & wait for first pour');
    await tapAndTare(timer, 312.5);
    await seconds(2);
    await main(timer).trigger('click');
    expect(timer.text()).toContain('Get ready'); // with the start delay
  });
  it('SCALE-START-17: a lost connection ends the waiting, and coming back does not bring it back', async () => {
    const timer = openPour();
    await tapAndTare(timer);
    scale.drop();
    await seconds(0);
    expect(timer.text()).not.toContain(WAITING);
    expect(main(timer).text()).toBe('Start brew');
    expect(lock.release).toHaveBeenCalledOnce();
    await seconds(2);
    expect(main(timer).text()).toBe('Tare & wait for first pour');
    await weigh(3);
    expect(running(timer)).toBe(false);
  });
  it('SCALE-START-17: the scale coming back during the start delay leaves Start now as it is', async () => {
    const timer = openPour();
    scale.drop();
    await seconds(0);
    await main(timer).trigger('click');
    await seconds(2);
    expect(useScaleStore().status).toBe('connected');
    expect(main(timer).text()).toBe('Start now');
    await main(timer).trigger('click');
    expect(running(timer)).toBe(true);
  });
  it('SCALE-START-18: leaving the timer page ends it', async () => {
    const timer = openPour();
    await tapAndTare(timer);
    timer.unmount();
    expect(useScaleStore().waiting).toBe(false);
  });
  it('SCALE-START-11, 19: a pour never starts the clock while prep steps are left', async () => {
    const timer = openPour({ prepSteps: [step({ stepType: 'prep' })] });
    void useScaleStore().tare();
    await weigh(0);
    expect(main(timer).text()).toBe('Prep 0/1 done');
    await weigh(3);
    expect(running(timer)).toBe(false);
    await timer.findAll('button').find((b) => b.text() === 'Skip all')!.trigger('click');
    expect(main(timer).text()).toBe('Tare & wait for first pour');
  });
  it('SCALE-START-11: a plain Start brew with the trigger Start button', () => {
    expect(main(open({ startTrigger: 'button' })).text()).toBe('Start brew');
  });
  it.each([
    ['lift', 'Tare & wait for lift', 'Waiting for the lift: it starts the clock.', -412, 3],
    ['either', 'Tare & wait to start', 'Waiting for a pour or a lift: it starts the clock.', -412, -19],
    ['either', 'Tare & wait to start', 'Waiting for a pour or a lift: it starts the clock.', 3, 1],
  ] as const)('SCALE-START-7, 11 to 13: %s: "%s", then %4$s g starts the clock', async (startTrigger, label, line, starts, waits) => {
    const timer = open({ startTrigger });
    expect(main(timer).text()).toBe(label);
    await tapAndTare(timer);
    expect(timer.text()).toContain(line);
    expect(main(timer).text()).toBe('Start now');
    await weigh(waits);
    expect(running(timer)).toBe(false);
    await weigh(starts);
    expect(running(timer)).toBe(true);
    expect(timer.text()).not.toContain(line);
  });
  it('SCALE-START-22, 23: shows Lifted in place of the weight while the brewer is off, then what was poured in the air', async () => {
    const timer = open({ startTrigger: 'either' });
    await tapAndTare(timer);
    await weigh(-412);
    expect(timer.get('.timer-weight').text()).toBe('Lifted');
    await weigh(125);
    expect(timer.get('.timer-weight').text()).toBe('125.0 / 150 g4.5 g/s');
    await weigh(-287);
    expect(timer.get('.timer-weight').text()).toBe('Lifted');
    scale.drop();
    await seconds(0);
    expect(timer.get('.timer-weight').text()).toBe('– / 150 g');
  });
  it.each(['pour', 'button'] as const)('SCALE-START-22: with the trigger %s a lifted brewer shows its negative weight', async (startTrigger) => {
    const timer = open({ startTrigger });
    await tapAndTare(timer);
    await main(timer).trigger('click'); // Start now
    await weigh(-412);
    expect(timer.get('.timer-weight').text()).toBe('-412.0 / 150 g4.5 g/s');
  });
  it.each(['espresso', 'stovetop', 'other', null] as const)('SCALE-START-10: never for %s', async (methodKind) => {
    const timer = openPour({ methodKind, espresso: methodKind === 'espresso' });
    expect(main(timer).text()).toBe(methodKind === 'espresso' ? 'Start shot' : 'Start brew');
    void useScaleStore().tare();
    await weigh(0);
    await weigh(50);
    expect(running(timer)).toBe(false);
  });
});
