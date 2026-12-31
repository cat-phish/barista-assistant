import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it } from 'vitest';
import { reactive } from 'vue';
import type { Guest, QuickKey } from '../api/types';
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

it("EASY-MODE-50, 51: who it's for starts on you, takes guests, and says when it's nobody", async () => {
  const draft = reactive(emptyDraft());
  const sam = { id: 'sam', name: 'Sam', archivedAt: null } as Guest;
  const dialog = mount(QuickEntryDialog, {
    props: { modelValue: draft, open: false, steps: ['forWho', 'notes'], espresso: false, vessels: [], recipeStyle: null, guests: [sam] },
    global: { stubs: { RouterLink: { template: '<a href="#"><slot /></a>' } } },
  });
  const box = (label: string) => dialog.findAll('label.checkbox').find((l) => l.text() === label)!.get<HTMLInputElement>('input');
  expect(dialog.get('h2').text()).toBe('Who it’s for');
  expect(box('For a guest').element.checked).toBe(false); // yours alone
  await box('For a guest').setValue(true);
  // One guest, not you.
  expect(box('Me').element.checked).toBe(false);
  expect(draft).toMatchObject({ forGuests: true, forMe: false, guestIds: [], unnamedGuests: 1 });
  await dialog.get('#quick-unnamed-guests').setValue('0');
  expect(dialog.get('[role="alert"]').text()).toBe('Pick who it was for');
  await box('Sam').setValue(true);
  expect(dialog.find('[role="alert"]').exists()).toBe(false);
  expect(draft).toMatchObject({ forGuests: true, forMe: false, guestIds: ['sam'] });
  // The log form behind it has the same field.
  expect(dialog.find('#brew-unnamed-guests').exists()).toBe(false);
  // Enter on the link opens it; in a box it moves on.
  await dialog.get('a').trigger('keydown', { key: 'Enter' });
  expect(dialog.get('h2').text()).toBe('Who it’s for');
  await box('Sam').trigger('keydown', { key: 'Enter' });
  expect(dialog.get('h2').text()).toBe('Tasting notes');
});

it('naming a guest replaces the one guest it starts with, but not a number you typed', async () => {
  const sam = { id: 'sam', name: 'Sam', archivedAt: null } as Guest;
  const start = async () => {
    const draft = reactive(emptyDraft());
    const dialog = mount(QuickEntryDialog, {
      props: { modelValue: draft, open: false, steps: ['forWho'], espresso: false, vessels: [], recipeStyle: null, guests: [sam] },
      global: { stubs: { RouterLink: true } },
    });
    const tick = (label: string, on = true) => dialog.findAll('label.checkbox').find((l) => l.text() === label)!.get('input').setValue(on);
    await tick('For a guest');
    return { draft, dialog, tick };
  };
  const named = await start();
  await named.tick('Me');
  await named.tick('Sam');
  expect(named.draft).toMatchObject({ forMe: true, guestIds: ['sam'], unnamedGuests: 0 });
  // Unticking the box and ticking it again keeps what was picked.
  await named.tick('For a guest', false);
  await named.tick('For a guest');
  expect(named.draft).toMatchObject({ forMe: true, guestIds: ['sam'], unnamedGuests: 0 });

  const typed = await start();
  await typed.dialog.get('#quick-unnamed-guests').setValue('2');
  await typed.tick('Sam');
  expect(typed.draft).toMatchObject({ forMe: false, guestIds: ['sam'], unnamedGuests: 2 });
});
