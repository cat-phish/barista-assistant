import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { QuickKey, Vessel } from '../api/types';
import { emptyDraft } from '../lib/brewDraft';
import { fakeBluetooth, fakeScale, weighing } from '../lib/btScale/fakeScale.testing';
import { useScaleStore } from '../stores/scale';
import BrewFields from './BrewFields.vue';
import QuickEntryDialog from './QuickEntryDialog.vue';

// The Weigh button in both forms, with a fake scale (F-SCALE-WEIGH).
const VESSELS = [{ id: 'v1', name: 'Range server', weightGrams: 312.4, archivedAt: null }, { id: 'v2', name: 'Mug', weightGrams: 280, archivedAt: null }] as unknown as Vessel[];
const IN_VESSEL = { vesselId: 'v1', vesselGrams: 312.4 };
const CLEAR = 'Take everything off the scale';
const PUT_BACK = 'Put the Range server back with the coffee in it';
const EMPTY_ON = 'Put an empty vessel on';
const POUR = 'Pour the coffee in';

let scale: ReturnType<typeof fakeScale>;
let form: VueWrapper | null = null;
beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  scale = fakeScale();
  Object.defineProperty(navigator, 'bluetooth', { value: fakeBluetooth(scale), configurable: true });
  setActivePinia(createPinia());
  useScaleStore().setSwitch(true);
  await useScaleStore().connect();
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => {
  form?.unmount();
  form = null;
  useScaleStore().setSwitch(false);
  Reflect.deleteProperty(navigator, 'bluetooth');
  vi.useRealTimers();
});

const hold = async (grams: number, seconds = 1.3) => {
  for (let i = 0; i < Math.round(seconds * 10); i++) {
    scale.send(weighing(grams));
    await vi.advanceTimersByTimeAsync(100);
  }
};
const labels = () => form!.findAll('.weigh button').map((b) => b.text());
const press = async (label: string) => {
  await form!.findAll('button').find((b) => b.text() === label)!.trigger('click');
  await flushPromises();
};
const prompt = () => form!.get('.weigh [role="status"]').text();

function logForm(draft: Partial<ReturnType<typeof emptyDraft>> = {}, props: Record<string, unknown> = {}) {
  const d = reactive({ ...emptyDraft(), ...draft });
  form = mount(BrewFields, { props: { modelValue: d, errors: {}, showErrors: false, grinders: [], vessels: VESSELS, weigh: true, ...props }, attachTo: document.body });
  return d;
}
function quick(draft: Partial<ReturnType<typeof emptyDraft>> = {}, steps: QuickKey[] = ['yield', 'notes']) {
  const d = reactive({ ...emptyDraft(), ...draft });
  form = mount(QuickEntryDialog, { props: { modelValue: d, open: true, steps, espresso: false, vessels: VESSELS, recipeStyle: null, weigh: true }, attachTo: document.body });
  return d;
}

it('SCALE-WEIGH-7: shows on a filter brew’s yield while a scale is connected, in both forms', async () => {
  logForm();
  expect(labels()).toEqual(['Weigh']);
  await form!.setProps({ weigh: false }); // another brew type, or a journal entry's edit form
  expect(form!.find('.weigh').exists()).toBe(false);
  form!.unmount();
  quick({}, ['water', 'yield']);
  expect(form!.find('.weigh').exists()).toBe(false);
  await press('Next');
  expect(labels()).toEqual(['Weigh']);
  useScaleStore().setSwitch(false);
  await flushPromises();
  expect(form!.find('.weigh').exists()).toBe(false);
});

it('SCALE-WEIGH-8 to 11, 14: with a vessel, from the full scale to the yield', async () => {
  const draft = quick({ ...IN_VESSEL, yieldGrams: '500' });
  await hold(544);
  await press('Weigh');
  expect(prompt()).toBe(CLEAR);
  expect(labels()).toEqual(['It’s empty', 'Cancel']);
  await hold(544);
  expect(prompt()).toBe(CLEAR);
  await hold(0.2);
  expect(useScaleStore().taring || prompt() === PUT_BACK).toBe(true);
  await hold(0);
  expect(prompt()).toBe(PUT_BACK);
  expect(scale.command.writeValueWithResponse).toHaveBeenCalledOnce();
  expect(draft.yieldGrams).toBe('500');
  await hold(544.3);
  expect(draft.yieldGrams).toBe('544.4');
  expect(form!.text()).toContain('Yield 232 g');
  expect(labels()).toEqual(['Weigh again']); // the dialog's Next moves on
  await press('Weigh again');
  expect(prompt()).toBe(CLEAR);
  expect(draft.yieldGrams).toBe('544.4');
});

it('SCALE-WEIGH-9, 12 to 14: directly, from an empty scale, following the pour until Done', async () => {
  const draft = logForm();
  await press('Weigh');
  await press('It’s empty');
  await hold(0);
  expect(prompt()).toBe(EMPTY_ON);
  await hold(280, 1.1);
  await hold(0);
  expect(prompt()).toBe(POUR);
  expect(labels()).toEqual(['Cancel']);
  await hold(120);
  expect(draft.yieldGrams).toBe('120');
  await hold(231.7);
  expect(draft.yieldGrams).toBe('232');
  expect(labels()).toEqual(['Weigh again', 'Done']);
  await press('Done');
  expect(labels()).toEqual(['Weigh']);
  await hold(300);
  expect(draft.yieldGrams).toBe('232');
});

// Up to the pour, with 120 g filled in.
async function pouring() {
  await press('Weigh');
  await press('It’s empty');
  await hold(0);
  await hold(280, 1.1);
  await hold(0);
  await hold(120);
  expect(prompt()).toBe(POUR);
}

it.each([
  ['Cancel', () => press('Cancel'), '120'],
  ['typing in the box', () => form!.get('#quick-yield').setValue('99'), '99'],
  ['changing the vessel', () => form!.get('#quick-vessel').setValue('v2'), '120'],
  ['Next', () => press('Next'), '120'],
  ['Back', () => press('Back'), '120'],
  ['closing it, as Full form and Save brew do', () => form!.setProps({ open: false }), '120'],
] as const)('SCALE-WEIGH-15, 19: %s ends the steps, and what was filled in stays', async (_what, end, text) => {
  const draft = quick({}, ['water', 'yield', 'notes']);
  await press('Next');
  await pouring();
  await end();
  await hold(231.7);
  expect(draft.yieldGrams).toBe(text);
  if (form!.find('.weigh').exists()) expect(labels()).toEqual(['Weigh']);
});

it('SCALE-WEIGH-8: the focus stays on the steps’ buttons, and out of the way of typing', async () => {
  quick(IN_VESSEL);
  const focused = () => document.activeElement?.textContent;
  form!.get<HTMLElement>('.weigh button').element.focus();
  await press('Weigh');
  expect(focused()).toBe('Cancel');
  await press('It’s empty');
  await hold(0);
  await hold(544.3);
  expect(focused()).toBe('Weigh again');
  await press('Weigh again');
  form!.get<HTMLElement>('#quick-yield').element.focus();
  await press('Cancel');
  expect(document.activeElement?.id).toBe('quick-yield');
});

it('SCALE-WEIGH-15: saving ends the steps on the log form', async () => {
  const draft = logForm();
  await pouring();
  await form!.setProps({ weigh: false });
  await form!.setProps({ weigh: true }); // the save failed
  await hold(231.7);
  expect(labels()).toEqual(['Weigh']);
  expect(draft.yieldGrams).toBe('120');
});

it('SCALE-WEIGH-16: a failed tare ends the steps and says why, and the box keeps its value', async () => {
  const draft = quick({ ...IN_VESSEL, yieldGrams: '500' });
  await hold(5);
  await press('Weigh');
  await press('It’s empty');
  await hold(5, 2.2);
  expect(form!.get('.scale-bar [role="alert"]').text()).toMatch(/didn’t tare/);
  expect(labels()).toEqual(['Weigh']);
  expect(draft.yieldGrams).toBe('500');
});

it.each(['during a prompt', 'while taring'])('SCALE-WEIGH-17: a connection lost %s ends the steps, also once it is back', async (when) => {
  const draft = quick({ ...IN_VESSEL, yieldGrams: '220' });
  await press('Weigh');
  await press('It’s empty');
  if (when === 'during a prompt') await hold(0);
  scale.drop();
  await flushPromises();
  expect(labels()).toEqual(['Weigh']);
  expect(form!.get('.weigh button').attributes('disabled')).toBeDefined();
  await vi.advanceTimersByTimeAsync(2000);
  expect(useScaleStore().status).toBe('connected');
  await hold(544.3, 2);
  expect(labels()).toEqual(['Weigh']);
  expect(draft.yieldGrams).toBe('220');
});

it('SCALE-WEIGH-18: a weight that never settles says so after 10 seconds, and goes on', async () => {
  const draft = quick(IN_VESSEL);
  await press('Weigh');
  await press('It’s empty');
  await hold(0);
  for (let i = 0; i < 52; i++) {
    await hold(544, 0.1);
    await hold(545, 0.1);
  }
  expect(prompt()).toContain(PUT_BACK);
  expect(prompt()).toContain('The weight isn’t settling. Keep the scale still, or type the weight.');
  expect(draft.yieldGrams).toBe('');
  await hold(544.3);
  expect(draft.yieldGrams).toBe('544.4');
  expect(prompt()).not.toContain('settling');
});

it('SCALE-WEIGH-9: Tare in the scale bar during the first prompt does not count as clearing the scale', async () => {
  quick(IN_VESSEL);
  await hold(544);
  await press('Weigh');
  await hold(544);
  await press('Tare');
  await hold(0, 2); // the vessel is still on
  expect(prompt()).toBe(CLEAR);
  await hold(-544);
  await hold(0, 0.5);
  expect(prompt()).toBe(PUT_BACK);
});
