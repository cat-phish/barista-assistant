import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BrewLog, Guest } from '../api/types';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { useWorkspaceStore } from '../stores/workspace';
import QuickRating from './QuickRating.vue';

let sent: Record<string, unknown> | null;
let hiddenFields: string[];
beforeEach(() => {
  setActivePinia(createPinia());
  sent = null;
  hiddenFields = [];
});
afterEach(() => vi.unstubAllGlobals());

const guest = (id: string, name: string) => ({ id, name, archivedAt: null }) as Guest;
const brew = (over: Partial<BrewLog> = {}) =>
  ({ id: 'log1', drink: null, experimentOption: null, rating: null, drinkRating: null, tastingNotes: null, drinkTastingNotes: null, flavors: [], sweetness: null, acidity: null, body: null, bitterness: null, clarity: null, forMe: true, guests: [], unnamedGuests: 0, ...over }) as unknown as BrewLog;

function open(log = brew()) {
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields }, createdAt: '' }];
  workspaces.select('w1');
  // The server gives back the brew as saved.
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const { guestIds, ...body } = JSON.parse(init.body as string) as Record<string, unknown> & { guestIds: string[] };
    sent = { guestIds, ...body };
    return Response.json({ brewLog: { ...log, ...body, flavors: [], guests: (guestIds ?? []).map((id) => ({ id, name: id })) } });
  }));
  const form = mount(QuickRating, { props: { log, guests: [guest('sam', 'Sam'), guest('ana', 'Ana')] }, global: { stubs: { RouterLink: true } } });
  const box = (label: string) => form.findAll('label.checkbox').find((l) => l.text() === label)?.get<HTMLInputElement>('input');
  const button = () => form.get<HTMLButtonElement>('button[type="submit"]');
  const save = async () => {
    await form.trigger('submit');
    await flushPromises();
    const saved = form.emitted<[BrewLog]>('saved')?.at(-1)?.[0];
    if (saved) await form.setProps({ log: saved });
  };
  return { form, box, button, save };
}

it('saves a rating with the notes', async () => {
  const { form, button, save } = open(brew({ tastingNotes: 'Bright' }));
  expect(button().element.disabled).toBe(true);
  await form.findAll('input[name="quick-rating"]').at(-1)!.trigger('click');
  await form.get('#quick-notes').setValue(' Sweet ');
  expect(button().text()).toBe('Save rating');
  await save();
  expect(sent).toMatchObject({ rating: 5, tastingNotes: 'Sweet' });
});

it("EASY-MODE-49: shows who it's for as saved, and saves a change to it without a rating", async () => {
  const { form, box, button, save } = open(brew({ guests: [{ id: 'sam', name: 'Sam' }] }));
  expect(box('For a guest')!.element.checked).toBe(true);
  expect([box('Me')!.element.checked, box('Sam')!.element.checked, box('Ana')!.element.checked]).toEqual([true, true, false]);
  expect(button().element.disabled).toBe(true);

  await box('Ana')!.setValue(true);
  await box('Me')!.setValue(false);
  expect(button().text()).toBe('Save');
  await save();
  expect(sent).toMatchObject({ rating: null, forMe: false, guestIds: ['sam', 'ana'], unnamedGuests: 0 });
  // Still unrated, so the form stays, with nothing left to save.
  expect(form.get('[role="status"]').text()).toBe('Saved. You can still rate this brew.');
  expect(button().element.disabled).toBe(true);
});

it('EASY-MODE-49: For a guest with only Me ticked is no change', async () => {
  const { form, box, button } = open();
  await box('For a guest')!.setValue(true);
  expect(button().element.disabled).toBe(false); // for one guest
  await box('Me')!.setValue(true);
  await form.get('#quick-unnamed-guests').setValue('0');
  expect(button().element.disabled).toBe(true);
});

it("EASY-MODE-51: choosing nobody shows the log form's error and doesn't save", async () => {
  const { form, box, save } = open();
  await box('For a guest')!.setValue(true);
  await form.get('#quick-unnamed-guests').setValue('0');
  await save();
  expect(form.get('[role="alert"]').text()).toBe('Pick who it was for');
  expect(sent).toBeNull();
});

it("EASY-MODE-51: hidden under Settings → Fields, unless the brew has guests", async () => {
  hiddenFields = ['brew.forWho'];
  expect(open().box('For a guest')).toBeUndefined();
  expect(open(brew({ unnamedGuests: 2 })).box('For a guest')).toBeDefined();
});
