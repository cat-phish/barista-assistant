import { computed, type Ref } from 'vue';
import { usePreferences } from './usePreferences';

// Whether this brew uses easy mode (docs/api/auth.md §1 easyMode). An
// experiment's cup never does: it needs every value in view.
export function useEasyMode(experimentCup: Readonly<Ref<object | null>>) {
  const { prefs } = usePreferences();
  return computed(() => prefs.value.easyMode && !experimentCup.value);
}
