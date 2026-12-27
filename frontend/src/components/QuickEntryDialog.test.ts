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
