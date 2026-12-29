import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Bean, QuickKey } from '../api/types';
import { emptyDraft } from '../lib/brewDraft';
import { fakeBluetooth, fakeScale, weighing } from '../lib/btScale/fakeScale.testing';
import type { CountEntry } from '../lib/inventory';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { useScaleStore } from '../stores/scale';
import { useWorkspaceStore } from '../stores/workspace';
import BrewFields from './BrewFields.vue';
import QuickEntryDialog from './QuickEntryDialog.vue';
import UseWeightButton from './UseWeightButton.vue';
import WeighFields from './WeighFields.vue';

const scale = fakeScale();
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  Object.defineProperty(navigator, 'bluetooth', { value: fakeBluetooth(scale), configurable: true });
  setActivePinia(createPinia());
});
afterEach(() => {
  useScaleStore().setSwitch(false);
  Reflect.deleteProperty(navigator, 'bluetooth');
  vi.useRealTimers();
});

async function connect(): Promise<void> {
  useScaleStore().setSwitch(true);
  await useScaleStore().connect();
}
// Ten packets a second; by default long enough to be steady.
async function weigh(grams: number, seconds = 1.2): Promise<void> {
  for (let i = 0; i < Math.round(seconds * 10); i++) {
    scale.send(weighing(grams));
    await vi.advanceTimersByTimeAsync(100);
  }
}
const mountButton = (props: Partial<InstanceType<typeof UseWeightButton>['$props']> = {}) => mount(UseWeightButton, { props: { field: 'Dose', value: '', roundTo: 0.1, ...props } });

it('BT-SCALE-17: shows only while a scale is connected', async () => {
  const button = mountButton();
  expect(button.find('button').exists()).toBe(false);
  await connect();
  expect(button.get('button').text()).toBe('Use weight');
});

it('BT-SCALE-19: gives the weight to 0.1 g, and is disabled at 0 or less', async () => {
  await connect();
  const button = mountButton();
  const disabled = () => button.get('button').attributes('disabled') !== undefined;
  expect(disabled()).toBe(true); // nothing read yet
  for (const [grams, off] of [[18.26, false], [0, true], [-312.5, true], [0.04, true]] as const) {
    await weigh(grams);
    expect(disabled(), `${grams} g`).toBe(off);
    if (!off) await button.get('button').trigger('click');
  }
  expect(button.emitted('use')).toEqual([['18.3']]);
});

it('BT-SCALE-11: disabled while the connection is lost', async () => {
  await connect();
  await weigh(18);
  const button = mountButton();
  scale.drop();
  await vi.waitFor(() => expect(button.get('button').attributes('disabled')).toBeDefined());
});

const WAITING = 'Waiting for a steady weight…';
const NOT_STEADY = 'The weight isn’t steady. Try again, or type it.';

it('SCALE-WEIGH-4: fills in at once when the weight is steady', async () => {
  await connect();
  await weigh(14.96);
  const button = mountButton();
  await button.get('button').trigger('click');
  expect(button.emitted('use')).toEqual([['15']]);
  expect(button.text()).toBe('Use weight');
});

it('SCALE-WEIGH-4: otherwise waits, and fills in as soon as it is', async () => {
  await connect();
  await weigh(12, 0.5);
  const button = mountButton();
  await button.get('button').trigger('click');
  expect(button.text()).toBe(WAITING);
  await weigh(15, 1);
  expect(button.emitted('use')).toBeUndefined();
  await weigh(15, 0.2);
  expect(button.emitted('use')).toEqual([['15']]);
  expect(button.text()).toBe('Use weight');
  await weigh(18, 6); // once
  expect(button.emitted('use')).toHaveLength(1);
  expect(button.text()).toBe('Use weight');
});

it('SCALE-WEIGH-4: gives up after 5 seconds, until the next tap', async () => {
  await connect();
  const wobble = async (seconds: number) => {
    for (let i = 0; i < seconds * 5; i++) {
      await weigh(15, 0.1);
      await weigh(16, 0.1);
    }
  };
  await wobble(1);
  const button = mountButton();
  await button.get('button').trigger('click');
  await wobble(4.8);
  expect(button.text()).toBe(WAITING);
  await wobble(0.2);
  expect(button.get('[role="alert"]').text()).toBe(NOT_STEADY);
  expect(button.get('button').text()).toBe('Use weight');
  await weigh(15, 2);
  expect(button.emitted('use')).toBeUndefined();
  await button.get('button').trigger('click');
  expect(button.emitted('use')).toEqual([['15']]);
  expect(button.text()).toBe('Use weight');
});

it('SCALE-WEIGH-5: typing in the box, or marking its bean, cancels the wait', async () => {
  await connect();
  for (const change of [{ value: '1' }, { disabled: true }]) {
    await weigh(12, 0.5);
    const button = mountButton();
    await button.get('button').trigger('click');
    expect(button.text()).toBe(WAITING);
    await button.setProps(change);
    expect(button.text()).toBe('Use weight');
    await weigh(15, 6);
    expect(button.emitted('use')).toBeUndefined();
    expect(button.text()).toBe('Use weight');
  }
});

it('SCALE-WEIGH-1, 3: to 1 g for water and yield, after the vessel is subtracted', async () => {
  await connect();
  await weigh(544.3);
  for (const [props, text] of [[{ roundTo: 1 }, '544'], [{ roundTo: 1, vesselGrams: 312.4 }, '544.4'], [{ roundTo: 0.1, vesselGrams: 312.4 }, '544.3']] as const) {
    const button = mountButton(props);
    await button.get('button').trigger('click');
    expect(button.emitted('use')).toEqual([[text]]);
  }
});

const press = (form: ReturnType<typeof mount>, field: string) => form.get(`button[aria-label="Use weight: ${field}"]`).trigger('click');
const fields = (form: ReturnType<typeof mount>) => form.findAll('button[aria-label^="Use weight"]').map((b) => b.attributes('aria-label')!.replace('Use weight: ', ''));

it('BT-SCALE-17 to 19: the log form has it on each weighed field, and Grounds out sets the dose', async () => {
  await connect();
  await weigh(18.26);
  const draft = emptyDraft();
  const form = mount(BrewFields, { props: { modelValue: draft, errors: {}, showErrors: false, grinders: [] } });
  // Dose has none: Grounds out sets it.
  expect(fields(form)).toEqual(['Water', 'Yield (g)', 'Beans in', 'Grounds out']);
  await press(form, 'Grounds out');
  expect(draft).toMatchObject({ groundOut: '18.3', dose: '18.3' });
  await press(form, 'Beans in');
  await press(form, 'Water');
  expect(draft).toMatchObject({ beanIn: '18.3', water: '18' });
});

it('BT-SCALE-18: Dose has it when the grinder weights are hidden', async () => {
  await connect();
  await weigh(18.26);
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields: ['brew.grinderWeights'] }, createdAt: '' }];
  workspaces.select('w1');
  const draft = emptyDraft();
  const form = mount(BrewFields, { props: { modelValue: draft, errors: {}, showErrors: false, grinders: [] } });
  expect(fields(form)).toEqual(['Dose', 'Water', 'Yield (g)']);
  await press(form, 'Dose');
  expect(draft.dose).toBe('18.3');
});

it('BT-SCALE-20: with a vessel, the yield button fills the total weight', async () => {
  await connect();
  await weigh(612.4);
  for (const [espresso, total] of [[false, '612'], [true, '612.4']] as const) {
    const draft = { ...emptyDraft(), vesselId: 'v1', vesselGrams: 400 };
    const form = mount(BrewFields, { props: { modelValue: draft, errors: {}, showErrors: false, grinders: [], espresso } });
    await press(form, 'Total weight (g)');
    expect(draft).toMatchObject({ yieldGrams: total, vesselGrams: 400 });
  }
});

it('names the yield button after the label the box has now (B-112)', async () => {
  await connect();
  const vessel = { vesselId: 'v1', vesselGrams: 400 };
  for (const [props, draft, label] of [
    [{}, {}, 'Yield (g)'],
    [{ espresso: true }, {}, 'Shot weight (g)'],
    [{ batch: true }, {}, 'Concentrate made (g)'],
    [{}, vessel, 'Total weight (g)'],
    [{ espresso: true }, vessel, 'Total weight (g)'],
    [{ batch: true }, vessel, 'Total weight (g)'],
  ] as const) {
    const form = mount(BrewFields, { props: { modelValue: { ...emptyDraft(), ...draft }, errors: {}, showErrors: false, grinders: [], ...props } });
    expect(form.get('label[for="brew-yield"]').text()).toContain(label);
    expect(fields(form)).toContain(label);
  }
});

it('BT-SCALE-17: Quick entry has it on the weighed steps only', async () => {
  await connect();
  await weigh(18.26);
  const draft = emptyDraft();
  const step = (key: 'water' | 'yield' | 'grinderWeights' | 'tds') =>
    mount(QuickEntryDialog, { props: { modelValue: draft, open: false, steps: [key], espresso: false, vessels: [], recipeStyle: null } });
  await press(step('water'), 'Water (g)');
  await press(step('yield'), 'Yield (g)');
  const weights = step('grinderWeights');
  await press(weights, 'Beans in');
  await press(weights, 'Grounds out');
  expect(draft).toMatchObject({ water: '18', yieldGrams: '18', beanIn: '18.3', groundOut: '18.3', dose: '18.3' });
  expect(fields(step('tds'))).toEqual([]);
});

it('SCALE-WEIGH-5: in Quick entry, moving on to the next box cancels the wait', async () => {
  await connect();
  await weigh(12, 0.5);
  const draft = emptyDraft();
  const dialog = mount(QuickEntryDialog, { props: { modelValue: draft, open: false, steps: ['water', 'yield'], espresso: false, vessels: [], recipeStyle: null } });
  await press(dialog, 'Water (g)');
  await dialog.get('.actions .btn-primary').trigger('click');
  await weigh(250, 2);
  expect(draft).toMatchObject({ water: '', yieldGrams: '' });
});

it('BT-SCALE-5: Quick entry has the scale bar on the weighed steps only', async () => {
  const step = (key: QuickKey) =>
    mount(QuickEntryDialog, { props: { modelValue: emptyDraft(), open: false, steps: [key], espresso: false, vessels: [], recipeStyle: null } });
  expect(step('yield').find('.scale-bar').exists()).toBe(false); // the switch is off
  await connect();
  await weigh(18.26);
  for (const key of ['water', 'yield', 'grinderWeights'] as const) expect(step(key).get('.scale-bar').text(), key).toContain('18.3 g');
  expect(step('tds').find('.scale-bar').exists()).toBe(false);
  await step('yield').get('.scale-bar button').trigger('click');
  expect(useScaleStore().taring).toBe(true);
});

it('BT-SCALE-17: On the scale (g) has it, disabled for a skipped or marked bean', async () => {
  await connect();
  await weigh(412.26);
  const bean = { id: 'b1', containerId: null, inventoryWeightGrams: 250 } as Bean;
  const row = (entry: CountEntry) => mount(WeighFields, { props: { id: 'count-b1', modelValue: entry, bean, containers: [] } });
  const blank: CountEntry = { containerId: null, gross: '', mark: null };
  const open = row(blank);
  await press(open, 'On the scale');
  expect(open.emitted('update:modelValue')).toEqual([[{ ...blank, gross: '412.3' }]]);
  for (const mark of ['skip', 'matches'] as const) {
    expect(row({ ...blank, mark }).get('button[aria-label="Use weight: On the scale"]').attributes('disabled'), mark).toBeDefined();
  }
});
