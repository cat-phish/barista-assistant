import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StepFields } from '../api/types';
import { fakeBluetooth, fakeScale, weighing } from '../lib/btScale/fakeScale.testing';
import type { PrepWeights } from '../lib/prepSteps';
import { useScaleStore } from '../stores/scale';
import TimerPrep from './TimerPrep.vue';

const prep = (label: string, records: StepFields['records'], durationSec: number | null = null): StepFields => ({
  stepType: 'prep', label, durationSec, advance: 'auto', targetWaterGrams: null, targetTempC: null,
  pressureBar: null, pressureEndBar: null, flowRate: null, flowEndRate: null, scalesWithBatch: false,
  kettleSetC: null, pourStyle: null, pourRateGs: null, noteBefore: null, noteAfter: null, records, tempOffsetC: null, kettleOffsetC: null,
});
const BEANS = prep('Weigh the beans', 'beans_in');
const GROUNDS = prep('Grind', 'grounds_out');

// The cards as the timer page has them: Done keeps a weight in the brew.
function open(steps: StepFields[], weights: Partial<PrepWeights> | null = {}) {
  const kept: PrepWeights = { beanIn: '', groundOut: '', doseGrams: 15, ...weights };
  const weighed = vi.fn((records: StepFields['records'], text: string) => {
    kept[records === 'beans_in' ? 'beanIn' : 'groundOut'] = text;
    void card.setProps({ weights: { ...kept } });
  });
  const card = mount(TimerPrep, {
    props: {
      steps, skipped: false, firstStep: null, weights: weights && { ...kept }, done: 0,
      'onUpdate:done': (done: number) => void card.setProps({ done }),
      onWeighed: weighed,
    },
  });
  const press = (label: string) => card.findAll('button').find((b) => b.text() === label)!.trigger('click');
  const box = () => (card.get('#prep-weight').element as HTMLInputElement).value;
  return { card, weighed, press, box };
}

let scale: ReturnType<typeof fakeScale>;
const hold = async (grams: number, seconds = 1.5) => {
  for (let i = 0; i < seconds * 10; i++) {
    scale.send(weighing(grams));
    await vi.advanceTimersByTimeAsync(100);
  }
};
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
  useScaleStore().setSwitch(false);
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'bluetooth');
});

describe('a prep step that records a weight (F-PREP-WEIGH)', () => {
  it('PREP-WEIGH-3, 4: starts with what setup has, and follows the scale only after a zero on this card', async () => {
    const { box, card } = open([BEANS], { beanIn: '15' });
    expect(box()).toBe('15');
    await hold(312);
    expect(box()).toBe('15');
    expect(card.get('.timer-weight').text()).toContain('312.0 / 15 g');
    await hold(0.4);
    expect(box()).toBe('15'); // zero, or nearly, isn't a weight
    await hold(14.84);
    expect(box()).toBe('14.8');
    await hold(-312); // the cup lifted off
    await hold(0);
    expect(box()).toBe('14.8');
    await hold(15.1);
    expect(box()).toBe('15.1');
  });
  it('PREP-WEIGH-4: only a steady weight fills in, and the next card needs its own zero', async () => {
    const { box, press } = open([BEANS, GROUNDS]);
    await hold(0);
    for (const grams of [5, 9, 12, 14]) await hold(grams, 0.3);
    expect(box()).toBe('');
    await hold(15);
    expect(box()).toBe('15');
    await press('Done');
    await hold(14.5);
    expect(box()).toBe('');
    await hold(0);
    await hold(14.5);
    expect(box()).toBe('14.5');
  });
  it('PREP-WEIGH-5: typing stops it following, clearing the box starts it again', async () => {
    const { box, card } = open([BEANS]);
    await hold(0);
    await card.get('#prep-weight').setValue('16');
    await hold(14.8);
    expect(box()).toBe('16');
    await card.get('#prep-weight').setValue('');
    await hold(14.8);
    expect(box()).toBe('14.8');
  });
  it('PREP-WEIGH-12: after a lost connection the box stays, can be typed in, and needs a new zero', async () => {
    const { box, card } = open([BEANS]);
    await hold(0);
    await hold(14.8);
    scale.drop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(useScaleStore().status).toBe('connected');
    await hold(20);
    expect(box()).toBe('14.8');
    await hold(0);
    await hold(20);
    expect(box()).toBe('20');
    scale.drop();
    await card.get('#prep-weight').setValue('15');
    expect(box()).toBe('15');
  });
  it('PREP-WEIGH-6: nothing leaves the card before Done, and an empty box clears the weight', async () => {
    const { weighed, card, press } = open([BEANS, prep('Rinse', null)], { beanIn: '15' });
    await hold(0);
    await hold(14.8);
    expect(weighed).not.toHaveBeenCalled();
    await card.get('#prep-weight').setValue('');
    await press('Done');
    expect(weighed.mock.calls).toEqual([['beans_in', '']]);
    expect(card.get('.current').text()).toContain('Prep 2 of 2');
    await press('Done');
    expect(weighed).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['not a number', BEANS, {}, 'lots', 'Enter a number'],
    ['too precise', GROUNDS, {}, '14.555', 'At most 2 decimal places'],
    ['more grounds than beans', GROUNDS, { beanIn: '15' }, '15.1', 'More than the beans weighed in'],
    ['fewer beans than the grounds from setup', BEANS, { groundOut: '15' }, '14', 'More than the beans weighed in'],
  ])('PREP-WEIGH-7: Done stays on the card with %s', async (_name, step, weights, text, message) => {
    const { card, weighed, press } = open([step], weights);
    await card.get('#prep-weight').setValue(text);
    expect(card.find('.field-error').exists()).toBe(false);
    await press('Done');
    expect(card.get('.field-error').text()).toBe(message);
    expect(weighed).not.toHaveBeenCalled();
    await card.get('#prep-weight').setValue('15');
    expect(card.find('.field-error').exists()).toBe(false);
    await press('Done');
    expect(weighed).toHaveBeenCalledTimes(1);
  });
  it('PREP-WEIGH-7: grounds from setup do not hold up the beans when a later card weighs them', async () => {
    const { card, weighed, press } = open([BEANS, GROUNDS], { beanIn: '15', groundOut: '14.9' });
    await card.get('#prep-weight').setValue('14.5');
    await press('Done');
    expect(weighed.mock.calls).toEqual([['beans_in', '14.5']]);
  });
  it('PREP-WEIGH-8: Beans in shows the planned dose, without a scale too', async () => {
    const { card } = open([BEANS]);
    await hold(14.8);
    expect(card.get('.timer-weight').text()).toContain('14.8 / 15 g');
    useScaleStore().setSwitch(false);
    await card.get('#prep-weight').setValue('14.7');
    expect(card.get('.sub-row').text()).toBe('14.7 / 15 g');
  });
  it('PREP-WEIGH-9: Grounds out shows the grinder retention once both weights are there', async () => {
    const { card } = open([GROUNDS], { beanIn: '14.8' });
    expect(card.text()).not.toContain('Grinder retention');
    expect(card.get('.timer-weight').text()).not.toContain('/');
    await card.get('#prep-weight').setValue('14.5');
    expect(card.text()).toContain('Grinder retention 0.3 g (2%)');
  });
  it('PREP-WEIGH-6: a countdown that ends waits for Done, so the weight is not cut short', async () => {
    const { card, weighed, press } = open([prep('Grind', 'grounds_out', 30), prep('Rinse', null)]);
    await press('Start 0:30');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(card.get('.current').text()).toContain('Prep 1 of 2');
    expect(card.get('.count').text()).toBe('0:00');
    expect(weighed).not.toHaveBeenCalled();
    await press('Done');
    expect(card.get('.current').text()).toContain('Prep 2 of 2');
  });
  it('PREP-WEIGH-13: with the weights hidden, or on a step that records nothing, there is no box', () => {
    expect(open([BEANS], null).card.find('#prep-weight').exists()).toBe(false);
    expect(open([prep('Rinse', null)]).card.find('#prep-weight').exists()).toBe(false);
  });
});
