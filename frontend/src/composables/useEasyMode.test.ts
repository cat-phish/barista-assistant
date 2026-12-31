import { createPinia, setActivePinia } from 'pinia';
import { expect, it } from 'vitest';
import { ref } from 'vue';
import type { User } from '../api/types';
import { useAuthStore } from '../stores/auth';
import type { BrewStage } from './useAbandonGuard';
import { useEasyMode } from './useEasyMode';
import { DEFAULT_PREFERENCES } from './usePreferences';

it('EASY-MODE-1, 44: off by default, follows the preference, and is off for an experiment', () => {
  setActivePinia(createPinia());
  const cup = ref<object | null>(null);
  const { easy } = useEasyMode(cup, ref<BrewStage>('setup'));
  expect(easy.value).toBe(false);
  useAuthStore().user = { id: 'u1', preferences: { ...DEFAULT_PREFERENCES, easyMode: true } } as User;
  expect(easy.value).toBe(true);
  cup.value = {};
  expect(easy.value).toBe(false);
});

it('EASY-MODE-5: a brew that left setup keeps the mode and unit it started in, until the next setup', () => {
  setActivePinia(createPinia());
  const set = (easyMode: boolean) => (useAuthStore().user = { id: 'u1', preferences: { ...DEFAULT_PREFERENCES, easyMode, easyEspressoBy: 'volume' } } as User);
  const stage = ref<BrewStage>('setup');
  const { easy, shotIn } = useEasyMode(ref(null), stage);
  set(true);
  stage.value = 'timing';
  set(false);
  expect([easy.value, shotIn.value]).toEqual([true, 'ml']);
  stage.value = 'saving';
  expect(easy.value).toBe(true);
  stage.value = 'setup';
  expect([easy.value, shotIn.value]).toEqual([false, 'g']);
  stage.value = 'timing';
  set(true);
  expect([easy.value, shotIn.value]).toEqual([false, 'g']);
});
