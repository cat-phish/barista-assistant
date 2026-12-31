import { defineStore } from 'pinia';
import { ref } from 'vue';
import { authApi } from '../api/auth';
import { ApiError } from '../api/client';
import type { User, UserPreferences } from '../api/types';
import { clearEphemeralState } from './workspace';

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null);
  // Whether we've asked the server who's logged in yet (on first navigation).
  const checked = ref(false);
  let pendingFetch: Promise<void> | null = null;

  async function fetchMe(): Promise<void> {
    if (pendingFetch) return pendingFetch;
    pendingFetch = (async () => {
      try {
        user.value = (await authApi.me()).user;
        checked.value = true;
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 401) throw err;
        user.value = null;
        checked.value = true;
      } finally {
        pendingFetch = null;
      }
    })();
    return pendingFetch;
  }

  async function login(email: string, password: string): Promise<void> {
    user.value = (await authApi.login(email, password)).user;
    checked.value = true;
  }

  // true: signed in; false: the server wants the email confirmed first and
  // answers the same for a taken address (docs/api/auth.md §1, 202).
  async function register(email: string, password: string): Promise<boolean> {
    const res = await authApi.register(email, password);
    if ('user' in res) {
      user.value = res.user;
      checked.value = true;
      return true;
    }
    return false;
  }

  // SEC-38: bean photos are cached for a year by the service worker; the next
  // person on this browser mustn't get the last one's.
  function forgetPhotos(): void {
    try {
      void globalThis.caches?.delete('bean-photos').catch(() => undefined);
    } catch {
      // no Cache API here
    }
  }

  async function logout(): Promise<void> {
    try {
      await authApi.logout();
    } finally {
      user.value = null;
      forgetPhotos();
      clearEphemeralState();
    }
  }

  async function setPreferences(changes: Partial<UserPreferences>): Promise<void> {
    const { preferences } = await authApi.setPreferences(changes);
    if (user.value) user.value = { ...user.value, preferences };
  }

  // docs/api/auth.md §1, "Turning Easy mode off".
  async function easyModeOff(convert: boolean): Promise<void> {
    const { preferences } = await authApi.easyModeOff(convert);
    if (user.value) user.value = { ...user.value, preferences };
  }

  async function setName(name: string | null): Promise<void> {
    user.value = (await authApi.setName(name)).user;
  }

  async function uploadSong(file: File): Promise<void> {
    const { song } = await authApi.uploadSong(file);
    if (user.value) user.value = { ...user.value, song };
  }

  async function removeSong(): Promise<void> {
    await authApi.removeSong();
    if (user.value) user.value = { ...user.value, song: null };
  }

  async function uploadChatAvatar(file: File): Promise<void> {
    const { chatAvatar } = await authApi.uploadChatAvatar(file);
    if (user.value) user.value = { ...user.value, chatAvatar };
  }

  async function removeChatAvatar(): Promise<void> {
    await authApi.removeChatAvatar();
    if (user.value) user.value = { ...user.value, chatAvatar: null };
  }

  // The server said the session is gone (401 on some request).
  function sessionEnded(): void {
    user.value = null;
    forgetPhotos();
    clearEphemeralState();
  }

  return { user, checked, fetchMe, login, register, logout, setPreferences, easyModeOff, setName, uploadSong, removeSong, uploadChatAvatar, removeChatAvatar, sessionEnded };
});
