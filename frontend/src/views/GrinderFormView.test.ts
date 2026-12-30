import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { ApiError } from '../api/client';
import { grindersApi } from '../api/grinders';
import type { Grinder } from '../api/types';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { useWorkspaceStore } from '../stores/workspace';
import GrinderFormView from './GrinderFormView.vue';

// The 1Zpresso JX, written as turns and clicks: 1.03 is 33 clicks.
const saved = {
  id: 'g', name: 'JX', dialStyle: 'turns', clicksPerTurn: 30, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false,
  settingMin: 33, settingMax: 63, stepSize: null, usualAdjustment: null, burrSizeMm: null, startingSetting: 34,
  startingPoints: [{ method: 'espresso', style: null, setting: 36 }], unavailableMethods: null, archivedAt: null,
} as unknown as Grinder;

const update = vi.spyOn(grindersApi, 'update');
beforeEach(() => {
  setActivePinia(createPinia());
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
  workspaces.select('w1');
  vi.spyOn(grindersApi, 'list').mockResolvedValue({ grinders: [saved] });
  update.mockReset().mockResolvedValue({ grinder: saved });
});

async function edit() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)*', name: 'grinders', component: { template: '<i />' } }] });
  const page = mount(GrinderFormView, { props: { id: 'g' }, global: { plugins: [router], stubs: { AppHeader: true, DeleteSection: true } } });
  await flushPromises();
  const set = (id: string, value: string | boolean) => page.find(`#grinder-${id}`).setValue(value);
  const text = (id: string) => (page.find(`#grinder-${id}`).element as HTMLInputElement).value;
  const save = async () => {
    await page.find('form').trigger('submit');
    await flushPromises();
  };
  return { page, set, text, save };
}

it('GRIND-DIAL-19: a switch between the styles with turns rewrites the saved settings and keeps their clicks', async () => {
  const { set, text, save } = await edit();
  expect(text('min')).toBe('1.03');
  await set('dial-style', 'numbers');
  await set('numbers-per-turn', '10');
  await set('clicks-per-number', '3');
  expect(text('min')).toBe('1.1.0');
  await set('numbers-backwards', true);
  expect([text('min'), text('max'), text('starting')]).toEqual(['1.9.0', '2.9.0', '1.9.1']);
  await save();
  expect(update.mock.calls[0]?.[2]).toMatchObject({
    dialStyle: 'numbers', clicksPerTurn: 30, numbersBackwards: true, settingMin: 33, settingMax: 63, startingSetting: 34, startingPoints: [{ method: 'espresso', style: null, setting: 36 }],
  });
});

it('GRIND-DIAL-19, 20: any other dial leaves the settings as the saved dial wrote them', async () => {
  const { set, text } = await edit();
  await set('dial-style', 'numbers');
  await set('numbers-per-turn', '10');
  await set('clicks-per-number', '3');
  await set('starting', '2.0.0'); // typed here, so it's left alone from now on
  await set('clicks-per-number', '4');
  expect([text('min'), text('starting')]).toEqual(['1.03', '2.0.0']);
  await set('dial-style', 'turns');
  expect([text('min'), text('starting')]).toEqual(['1.03', '2.0.0']);
});

it('a dial change that needs a choice says so, and not that the name is taken', async () => {
  const { page, set, save } = await edit();
  await set('clicks-per-turn', '40');
  update.mockRejectedValue(new ApiError(409, 'no', { error: 'no', code: 'dial_needs_choice' }));
  await save();
  expect(page.find('[role="alert"]').text()).toMatch(/^Not saved: this grinder has saved settings/);
  update.mockRejectedValue(new ApiError(409, 'no', { error: 'no' }));
  await save();
  expect(page.find('[role="alert"]').text()).toBe('A grinder with that name already exists.');
});
