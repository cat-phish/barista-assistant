import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it } from 'vitest';
import { emptyDraft } from '../lib/brewDraft';
import BrewFields from './BrewFields.vue';
import QuickEntryDialog from './QuickEntryDialog.vue';

beforeEach(() => setActivePinia(createPinia()));
const NOTE = 'From scale';

it.each([
  ['water', false, '#brew-water'],
  ['yieldGrams', true, '#brew-yield'],
] as const)('BT-SCALE-26: the log form says so beside %s only', async (fromScale, espresso, box) => {
  const form = mount(BrewFields, { props: { modelValue: emptyDraft(), errors: {}, showErrors: false, grinders: [], espresso, fromScale } });
  expect(form.get(`.field:has(${box})`).text()).toContain(NOTE);
  expect(form.text().split(NOTE)).toHaveLength(2);
  await form.setProps({ fromScale: null });
  expect(form.text()).not.toContain(NOTE);
});

it('BT-SCALE-26: Quick entry says so on that step only', () => {
  const step = (key: 'water' | 'yield' | 'tds', fromScale: 'water' | 'yieldGrams' | null) =>
    mount(QuickEntryDialog, { props: { modelValue: emptyDraft(), open: false, steps: [key], espresso: false, vessels: [], recipeStyle: null, fromScale } }).text();
  expect(step('water', 'water')).toContain(NOTE);
  expect(step('yield', 'yieldGrams')).toContain(NOTE);
  expect(step('yield', 'water')).not.toContain(NOTE);
  expect(step('tds', 'water')).not.toContain(NOTE);
  expect(step('tds', null)).not.toContain(NOTE);
});
