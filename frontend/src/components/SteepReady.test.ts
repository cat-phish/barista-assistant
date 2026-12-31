import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BrewLog } from '../api/types';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { useWorkspaceStore } from '../stores/workspace';
import SteepReady from './SteepReady.vue';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const STARTED = '2026-12-19T08:00:00.000Z'; // a Saturday
async function tap(now: string, failing = false) {
  vi.setSystemTime(new Date(now));
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
  workspaces.select('w1');
  const log = { id: 'log1', timestamp: STARTED, steeping: true, actualTimeSec: 0 } as BrewLog;
  let sent: unknown = null;
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    sent = JSON.parse(init.body as string);
    return failing ? Response.json({ error: 'The database is down' }, { status: 500 }) : Response.json({ brewLog: { ...log, ...(sent as object) } });
  }));
  const page = mount(SteepReady, { props: { log } });
  await page.get('button').trigger('click');
  await flushPromises();
  return { page, sent };
}

it("EASY-MODE-33: It's ready saves the time since the start as the steep time, and nothing else", async () => {
  const { page, sent } = await tap('2026-12-20T00:30:00.000Z');
  expect(sent).toEqual({ steeping: false, actualTimeSec: 16.5 * 3600 }); // 16:30:00
  expect(page.emitted<[BrewLog]>('ready')![0]![0]).toMatchObject({ id: 'log1', steeping: false });
});

it('EASY-MODE-34: a steep of more than 7 days is saved as 7 days, and a start ahead of this clock as 0', async () => {
  expect((await tap('2026-12-29T08:00:00.000Z')).sent).toMatchObject({ actualTimeSec: 7 * 24 * 3600 });
  expect((await tap('2026-12-19T07:59:00.000Z')).sent).toMatchObject({ actualTimeSec: 0 });
});

it('EASY-MODE-33: if saving fails, the page says the brew is still steeping, and the button works again', async () => {
  const { page } = await tap('2026-12-20T00:30:00.000Z', true);
  expect(page.get('[role="alert"]').text()).toBe("Couldn't save, so the brew is still steeping: The database is down");
  expect(page.emitted('ready')).toBeUndefined();
  expect(page.get('button').text()).toBe("It's ready");
  expect((page.get('button').element as HTMLButtonElement).disabled).toBe(false);
});
