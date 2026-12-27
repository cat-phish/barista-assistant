import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { authApi } from '../api/auth';
import { useAuthStore } from '../stores/auth';
import AccountSettingsBackup from './AccountSettingsBackup.vue';

beforeEach(() => setActivePinia(createPinia()));
afterEach(() => vi.restoreAllMocks());

const CHANNEL = { kind: 'ntfy', enabled: true, config: {} };

// Picks a file with these channels, unticks some sections, imports, and returns the message shown.
async function importedMessage(notificationChannels: unknown[], untick: string[] = []): Promise<string> {
  vi.spyOn(authApi, 'importSettings').mockResolvedValue({} as Awaited<ReturnType<typeof authApi.importSettings>>);
  vi.spyOn(useAuthStore(), 'fetchMe').mockResolvedValue();
  const page = mount(AccountSettingsBackup, {
    global: { stubs: { ConfirmDialog: { template: '<div><slot /><slot name="actions" /></div>' } } },
  });
  const input = page.get<HTMLInputElement>('#account-file');
  const text = JSON.stringify({ format: 'barista-account', version: 1, preferences: {}, notificationChannels });
  Object.defineProperty(input.element, 'files', { value: [{ text: async () => text }] });
  await input.trigger('change');
  await flushPromises();
  for (const section of untick) await page.get(`input[value="${section}"]`).setValue(false);
  await page.get('#import-account').trigger('submit');
  await flushPromises();
  return page.get('[role="status"]').text();
}

it('says to re-enter tokens when notification channels were imported', async () => {
  expect(await importedMessage([CHANNEL])).toContain('re-enter each token or URL');
});

it('leaves that out when Notification channels was unticked', async () => {
  expect(await importedMessage([CHANNEL], ['notificationChannels'])).toBe('Imported.');
});

it('leaves that out when the file has no channels', async () => {
  expect(await importedMessage([])).toBe('Imported.');
});
