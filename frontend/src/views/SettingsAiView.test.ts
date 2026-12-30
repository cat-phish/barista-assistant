import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { expect, it, vi } from 'vitest';
import { brewersApi } from '../api/brewers';
import type { WorkspaceSettings } from '../api/types';
import { type AiConfig, workspacesApi } from '../api/workspaces';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { useWorkspaceStore } from '../stores/workspace';
import SettingsAiView from './SettingsAiView.vue';

async function show(settings: Partial<WorkspaceSettings>) {
  setActivePinia(createPinia());
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: { ...DEFAULT_WORKSPACE_SETTINGS, ...settings }, createdAt: '' }];
  workspaces.select('w1');
  vi.spyOn(workspaces, 'load').mockResolvedValue();
  vi.spyOn(workspacesApi, 'aiConfig').mockResolvedValue({ available: true } as AiConfig);
  vi.spyOn(brewersApi, 'list').mockResolvedValue({ brewers: [] });
  const page = mount(SettingsAiView, { global: { stubs: { SettingsLayout: { template: '<div><slot /></div>' }, AiKeyForm: true, RouterLink: true } } });
  await flushPromises();
  return page.find('[aria-labelledby="ai-web"]');
}

it('GRINDER-DATA-2: one Web lookups switch and page setting, which don\'t need label reading', async () => {
  const save = vi.spyOn(workspacesApi, 'setSettings').mockResolvedValue({} as never);
  const off = await show({ readLabels: false });
  expect(off.find('h2').text()).toBe('Web lookups');
  expect(off.find('select').exists()).toBe(false);
  const box = off.find<HTMLInputElement>('input[type="checkbox"]');
  expect([box.element.checked, box.element.disabled]).toEqual([false, false]);
  await box.setValue(true);
  expect(save).toHaveBeenLastCalledWith('w1', { labelWebLookup: true });
  await flushPromises();
  const on = await show({ readLabels: false, labelWebLookup: true });
  await on.find('select').setValue('low');
  expect(save).toHaveBeenLastCalledWith('w1', { labelWebContext: 'low' });
});
