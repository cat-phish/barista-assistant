import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it } from 'vitest';
import type { QuickKey } from '../api/types';
import { emptyDraft } from '../lib/brewDraft';
import QuickEntryDialog from './QuickEntryDialog.vue';

beforeEach(() => setActivePinia(createPinia()));

const open = (steps: QuickKey[]) =>
  mount(QuickEntryDialog, { props: { modelValue: emptyDraft(), open: false, steps, espresso: false, vessels: [], recipeStyle: null } });

// The default is no fields; the log form around it has to draw all the same (B-107).
it('shows nothing, without failing, when Quick entry has no fields', () => {
  expect(open([]).find('dialog').exists()).toBe(false);
});

it('asks for the first field when it has some', () => {
  expect(open(['water', 'notes']).get('h2').text()).toBe('Water (g)');
});

it('moves on with Enter in a box, but leaves Enter on a button to that button', async () => {
  const dialog = open(['water', 'yield']);
  await dialog.get('.actions .full').trigger('keydown', { key: 'Enter' });
  expect(dialog.get('h2').text()).toBe('Water (g)');
  await dialog.get('#quick-water').trigger('keydown', { key: 'Enter' });
  expect(dialog.get('h2').text()).toBe('Yield (g)');
  await dialog.get('.actions .full').trigger('keydown', { key: 'Enter' });
  expect(dialog.emitted('save')).toBeUndefined();
});

it('sets the dose from Grounds out, as the log form does (B-108)', async () => {
  const draft = { ...emptyDraft(), dose: '18' };
  const dialog = mount(QuickEntryDialog, { props: { modelValue: draft, open: false, steps: ['grinderWeights'], espresso: false, vessels: [], recipeStyle: null } });
  await dialog.get('#quick-ground-out').setValue('17,6');
  expect(draft).toMatchObject({ groundOut: '17,6', dose: '17,6' });
  // Emptied, or not a weight yet: the dose stays.
  for (const text of ['', '0']) {
    await dialog.get('#quick-ground-out').setValue(text);
    expect(draft).toMatchObject({ groundOut: text, dose: '17,6' });
  }
  await dialog.get('#quick-bean-in').setValue('18.1');
  expect(draft.dose).toBe('17,6');
});
