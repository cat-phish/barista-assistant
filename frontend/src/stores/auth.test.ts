// SEC-38 (audit/findings/R2-ai.md): the service worker's bean-photos cache
// (vite.config.ts, CacheFirst, a year) is served without the backend, so it
// must go when the person signs out. Fails until the store clears it.
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import type { User } from '../api/types';

const { meMock, logoutMock } = vi.hoisted(() => ({
  meMock: vi.fn<() => Promise<{ user: User }>>(),
  logoutMock: vi.fn(async () => undefined),
}));
vi.mock('../api/auth', () => ({ authApi: { me: meMock, logout: logoutMock } }));

import { useAuthStore } from './auth';
import { useBeanDraftStore } from './beanDraft';
import { useBrewSessionStore } from './brewSession';
import { useChatHandoverStore } from './chatHandover';
import { useChatProposalStore } from './chatProposal';
import { useLabelReadStore } from './labelRead';
import { onWorkspaceClear, useWorkspaceStore } from './workspace';

const deleted = vi.fn(async (_name: string) => true);

const SAMPLE_USER = { id: 'u1', email: 'a@example.com' } as User;

beforeEach(() => {
  setActivePinia(createPinia());
  deleted.mockClear();
  meMock.mockReset();
  logoutMock.mockClear();
  vi.stubGlobal('caches', { delete: deleted });
});

describe('SEC-38: bean-photos cache is cleared when the session ends', () => {
  it('on logout', async () => {
    await useAuthStore().logout();
    expect(deleted).toHaveBeenCalledWith('bean-photos');
  });

  it('when the server says the session is gone', async () => {
    useAuthStore().sessionEnded();
    await Promise.resolve();
    expect(deleted).toHaveBeenCalledWith('bean-photos');
  });
});

describe('fetchMe()', () => {
  it('sets checked=true on success and on 401, but not on offline/5xx errors', async () => {
    const auth = useAuthStore();
    meMock.mockRejectedValueOnce(new ApiError(503, 'Service unavailable'));
    await expect(auth.fetchMe()).rejects.toThrow('Service unavailable');
    expect(auth.checked).toBe(false);

    meMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(auth.fetchMe()).rejects.toThrow('Failed to fetch');
    expect(auth.checked).toBe(false);

    meMock.mockRejectedValueOnce(new ApiError(401, 'Unauthorized'));
    await auth.fetchMe();
    expect(auth.checked).toBe(true);
    expect(auth.user).toBeNull();

    meMock.mockResolvedValueOnce({ user: SAMPLE_USER });
    await auth.fetchMe();
    expect(auth.checked).toBe(true);
    expect(auth.user).toEqual(SAMPLE_USER);
  });

  it('deduplicates concurrent calls', async () => {
    const auth = useAuthStore();
    let resolveMe!: (value: { user: User }) => void;
    meMock.mockReturnValueOnce(new Promise((r) => { resolveMe = r; }));

    const p1 = auth.fetchMe();
    const p2 = auth.fetchMe();
    expect(meMock).toHaveBeenCalledTimes(1);
    resolveMe({ user: SAMPLE_USER });
    await Promise.all([p1, p2]);
    expect(auth.user).toEqual(SAMPLE_USER);
    expect(auth.checked).toBe(true);
  });
});

describe('ephemeral store and cache cleanup', () => {
  function seedEphemeral() {
    const draft = useBeanDraftStore();
    draft.keep({ workspaceId: 'ws-1', from: null, values: {}, photos: [], labelPhotos: [] });
    const handover = useChatHandoverStore();
    handover.add({ id: 'c1', kind: 'bean', label: 'Guji' });
    const proposal = useChatProposalStore();
    proposal.give({ kind: 'brew', title: 'Test', why: 'Try finer', state: 'open', beanId: 'b1', beanLabel: 'Guji', recipeId: null, recipeLabel: null, grinderId: null, grinderLabel: null, grindSetting: null, tempC: 93, ratio: null });
    const session = useBrewSessionStore();
    session.inProgress = true;
    const label = useLabelReadStore();
    const cacheCleared = vi.fn();
    const stopClear = onWorkspaceClear(cacheCleared);
    return { draft, handover, proposal, session, label, cacheCleared, stopClear };
  }

  it('clears ephemeral stores and registered caches on logout', async () => {
    const { draft, handover, proposal, session, cacheCleared, stopClear } = seedEphemeral();
    try {
      await useAuthStore().logout();
      expect(draft.draft).toBeNull();
      expect(handover.pending).toEqual([]);
      expect(proposal.pending).toBeNull();
      expect(session.inProgress).toBe(false);
      expect(cacheCleared).toHaveBeenCalledTimes(1);
    } finally {
      stopClear();
    }
  });

  it('clears ephemeral stores and registered caches on workspace switch', () => {
    const ws = useWorkspaceStore();
    ws.select('ws-1');
    const { draft, handover, proposal, session, cacheCleared, stopClear } = seedEphemeral();
    try {
      ws.select('ws-1'); // same workspace: keeps state
      expect(draft.draft).not.toBeNull();
      expect(cacheCleared).not.toHaveBeenCalled();

      ws.select('ws-2'); // different workspace: clears everything
      expect(draft.draft).toBeNull();
      expect(handover.pending).toEqual([]);
      expect(proposal.pending).toBeNull();
      expect(session.inProgress).toBe(false);
      expect(cacheCleared).toHaveBeenCalledTimes(1);
    } finally {
      stopClear();
    }
  });
});
