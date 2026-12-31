import { computed, type Ref, shallowRef, watch } from 'vue';
import { shotUnit } from '../lib/units';
import type { BrewStage } from './useAbandonGuard';
import { usePreferences } from './usePreferences';

// Whether this brew uses easy mode (docs/api/auth.md §1 easyMode), and the
// unit its shot is in. An experiment's cup never does: it needs every value in
// view. Fixed once the brew leaves setup, whatever changes on another device.
export function useEasyMode(experimentCup: Readonly<Ref<object | null>>, stage: Readonly<Ref<BrewStage>>) {
  const { prefs } = usePreferences();
  const now = computed(() => {
    const easy = prefs.value.easyMode && !experimentCup.value;
    return { easy, shotIn: shotUnit(easy, prefs.value.easyEspressoBy) };
  });
  const started = shallowRef<typeof now.value | null>(null);
  watch(stage, (s) => (started.value = s === 'setup' ? null : (started.value ?? now.value)), { flush: 'sync' });
  const mode = computed(() => started.value ?? now.value);
  return { easy: computed(() => mode.value.easy), shotIn: computed(() => mode.value.shotIn) };
}
