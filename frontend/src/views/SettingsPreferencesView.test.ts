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
