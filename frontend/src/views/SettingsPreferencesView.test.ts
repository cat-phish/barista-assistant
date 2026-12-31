import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, expect, it, vi } from 'vitest';
import type { User } from '../api/types';
import { DEFAULT_PREFERENCES } from '../composables/usePreferences';
import { useAuthStore } from '../stores/auth';
import SettingsPreferencesView from './SettingsPreferencesView.vue';

afterEach(() => vi.unstubAllGlobals());

it('EASY-MODE-1: the Easy mode switch is off by default and is saved with the preferences', async () => {
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string));
    return Response.json({ preferences: { ...DEFAULT_PREFERENCES, easyMode: true } });
  }));
  setActivePinia(createPinia());
  useAuthStore().user = { id: 'u1', preferences: DEFAULT_PREFERENCES } as User;
  const box = mount(SettingsPreferencesView, { global: { stubs: { RouterLink: true, AppHeader: true } } }).get<HTMLInputElement>('section[aria-labelledby="pref-easy"] input');
  expect(box.element.checked).toBe(false);
  await box.setValue(true);
  await flushPromises();
  expect(sent).toEqual([{ easyMode: true }]);
  expect(box.element.checked).toBe(true);
});

it('EASY-MODE-3: Measure espresso by shows only while Easy mode is on, starts on weight and is saved', async () => {
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string));
    return Response.json({ preferences: { ...DEFAULT_PREFERENCES, easyMode: true, easyEspressoBy: 'volume' } });
  }));
  setActivePinia(createPinia());
  const auth = useAuthStore();
  auth.user = { id: 'u1', preferences: DEFAULT_PREFERENCES } as User;
  const page = mount(SettingsPreferencesView, { global: { stubs: { RouterLink: true, AppHeader: true } } });
  expect(page.text()).not.toContain('Measure espresso by');
  auth.user = { id: 'u1', preferences: { ...DEFAULT_PREFERENCES, easyMode: true } } as User;
  await flushPromises();
  expect(page.text()).toContain('Measure espresso by');
  const checked = () => page.get<HTMLInputElement>('input[name="espresso-by"]:checked').element.value;
  expect(checked()).toBe('weight');
  await page.get('input[name="espresso-by"][value="volume"]').setValue(true);
  await flushPromises();
  expect(sent).toEqual([{ easyEspressoBy: 'volume' }]);
  expect(checked()).toBe('volume');
});

// Turns Easy mode off with these answers from the server; null is a failure.
async function switchOff(counts: { brews: number; wouldChange: number } | null) {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  const sent: Array<[string, unknown]> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/quick-tastes')) return counts ? Response.json(counts) : Response.json({ error: 'Internal server error' }, { status: 500 });
    sent.push([url.replace(/^.*\/api/, '/api'), JSON.parse(init!.body as string)]);
    return Response.json({ preferences: { ...DEFAULT_PREFERENCES, easyMode: false } });
  }));
  setActivePinia(createPinia());
  useAuthStore().user = { id: 'u1', preferences: { ...DEFAULT_PREFERENCES, easyMode: true } } as User;
  const page = mount(SettingsPreferencesView, { global: { stubs: { RouterLink: true, AppHeader: true } } });
  const box = page.get<HTMLInputElement>('section[aria-labelledby="pref-easy"] input');
  await box.setValue(false);
  await flushPromises();
  return { page, box, sent, dialog: page.get<HTMLDialogElement>('dialog') };
}

it('EASY-MODE-37: turning it off without quick tastes asks nothing', async () => {
  const { box, sent, dialog } = await switchOff({ brews: 0, wouldChange: 0 });
  expect(dialog.element.open).toBe(false);
  expect(sent).toEqual([['/api/auth/me/preferences', { easyMode: false }]]);
  expect(box.element.checked).toBe(false);
});

it('EASY-MODE-37: with quick tastes it asks first, and stays on until that is answered', async () => {
  const { box, sent, dialog } = await switchOff({ brews: 3, wouldChange: 2 });
  expect(dialog.element.open).toBe(true);
  expect(box.element.checked).toBe(true);
  expect(sent).toEqual([]);
  await dialog.findAll('.actions button')[1]!.trigger('click'); // Cancel
  expect(dialog.element.open).toBe(false);
  expect(box.element.checked).toBe(true);
  await box.setValue(false);
  await flushPromises();
  await dialog.get('.actions button').trigger('click');
  await flushPromises();
  expect(sent).toEqual([['/api/auth/me/easy-mode/off', { convert: false }]]);
  expect(dialog.element.open).toBe(false);
  expect(box.element.checked).toBe(false);
});

it('a count that fails opens the dialog, which says so', async () => {
  const { sent, dialog } = await switchOff(null);
  expect(dialog.element.open).toBe(true);
  expect(dialog.text()).toContain("Couldn't check your quick tastes");
  expect(dialog.text()).not.toContain('Convert my quick tastes');
  expect(sent).toEqual([]);
});
