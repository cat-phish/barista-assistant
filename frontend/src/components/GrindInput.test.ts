import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it } from 'vitest';
import { nextTick, reactive } from 'vue';
import type { Grinder } from '../api/types';
import { type BrewDraft, emptyDraft } from '../lib/brewDraft';
import { type Dial, PLAIN_DIAL } from '../lib/grindDial';
import BrewFields from './BrewFields.vue';
import GrindInput from './GrindInput.vue';
import QuickEntryDialog from './QuickEntryDialog.vue';

beforeEach(() => setActivePinia(createPinia()));

const K6: Dial = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 };
const JX: Dial = { dialStyle: 'numbers', clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
const open = (dial: Dial | null, modelValue = '', error = '') => mount(GrindInput, { props: { id: 'g', dial, modelValue, error, nudge: true } });

it('GRIND-DIAL-12, 13: says what was read while typing, or the limit', async () => {
  const page = open(K6);
  expect(page.find('span').exists()).toBe(false); // empty: nothing to read
  await page.setProps({ modelValue: '2.4' });
  expect(page.get('#g-reading').text()).toBe('2 turns, 4 clicks');
  expect(page.get('input').attributes()).toMatchObject({ 'aria-describedby': 'g-reading', 'aria-invalid': 'false' });
  await page.setProps({ modelValue: '2.75', error: 'Clicks go from 0 to 59' });
  expect(page.findAll('.field-error').map((e) => e.text())).toEqual(['Clicks go from 0 to 59']); // once
  expect(page.get('input').attributes('aria-invalid')).toBe('true');
  await page.setProps({ dial: JX, modelValue: '1,9,1', error: '' });
  expect(page.get('#g-reading').text()).toBe('1 turn, number 9, 1 click');
});

it('GRIND-DIAL-14: − and + move a dial with turns by 1 click', async () => {
  const page = open(JX, '1.9.2');
  expect(page.findAll('button').map((b) => [b.text(), b.attributes('aria-label')])).toEqual([['−1', 'Remove 1 click'], ['+1', 'Add 1 click']]);
  await page.findAll('button')[1]!.trigger('click');
  expect(page.emitted('update:modelValue')).toEqual([['1.8.0']]);
});

it.each([null, PLAIN_DIAL])('GRIND-DIAL-17: a plain number (%o) has no reading line, and its error as given', (dial) => {
  const page = open(dial, '2.4');
  expect(page.find('span').exists()).toBe(false);
  expect(page.findAll('button').map((b) => b.text())).toEqual(['−1', '−5', '+5', '+1']);
  expect(open(dial, 'x', 'Enter a number').get('.field-error').text()).toBe('Enter a number');
});

const grinder = (id: string, dial: Dial) => ({ id, name: id, archivedAt: null, variableSpeed: false, unavailableMethods: null, rpmMin: null, rpmMax: null, ...dial }) as unknown as Grinder;
const grinders = [grinder('k6', K6), grinder('k6-too', K6), grinder('jx', JX), grinder('c40', PLAIN_DIAL), grinder('ode', PLAIN_DIAL)];

it("the edit form never reads a typed setting on another grinder's dial", async () => {
  const draft = reactive<BrewDraft>({ ...emptyDraft(), grinderId: 'k6', grind: '2.42' });
  const form = mount(BrewFields, { props: { modelValue: draft, errors: {}, showErrors: false, grinders } });
  const pick = (id: string) => form.get('#brew-grinder').setValue(id);
  expect(form.get('#brew-grind-reading').text()).toBe('2 turns, 42 clicks');
  await pick('k6-too'); // the same dial reads it the same
  expect(draft.grind).toBe('2.42');
  await pick('k6');
  for (const other of ['c40', 'jx', '']) {
    await pick(other);
    expect(draft.grind, other).toBe('');
  }
  await pick('k6'); // a wrong pick undone brings it back
  expect(draft.grind).toBe('2.42');
  await pick('c40');
  await form.get('#brew-grind').setValue('20.5');
  await pick('ode'); // GRIND-DIAL-17: between plain numbers it stays, as before
  expect(draft.grind).toBe('20.5');
  // Another brew filled in at once keeps its own setting.
  Object.assign(draft, { grinderId: 'k6', grind: '1.05' });
  await nextTick();
  expect(draft.grind).toBe('1.05');
});

it('Quick entry asks for the setting the same way', async () => {
  const draft = reactive({ ...emptyDraft(), grind: '2.42' });
  const dialog = mount(QuickEntryDialog, { props: { modelValue: draft, open: false, steps: ['grind'], espresso: false, vessels: [], recipeStyle: null, grinder: grinders[0]! } });
  expect(dialog.get('label[for="quick-grind"]').text()).toBe('Grind setting');
  expect(dialog.get('#quick-grind-reading').text()).toBe('2 turns, 42 clicks');
  await dialog.get('#quick-grind').setValue('2.43');
  expect(draft.grind).toBe('2.43');
});
