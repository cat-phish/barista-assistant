import { createPinia, setActivePinia } from 'pinia';
import { expect, it } from 'vitest';
import { ref } from 'vue';
import type { User } from '../api/types';
import { useAuthStore } from '../stores/auth';
import { useEasyMode } from './useEasyMode';
import { DEFAULT_PREFERENCES } from './usePreferences';

it('EASY-MODE-1, 44: off by default, follows the preference, and is off for an experiment', () => {
  setActivePinia(createPinia());
  const cup = ref<object | null>(null);
  const easy = useEasyMode(cup);
  expect(easy.value).toBe(false);
  useAuthStore().user = { id: 'u1', preferences: { ...DEFAULT_PREFERENCES, easyMode: true } } as User;
  expect(easy.value).toBe(true);
  cup.value = {};
  expect(easy.value).toBe(false);
});
