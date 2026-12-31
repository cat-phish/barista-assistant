// Abandoning a brew in progress (the timer, or a log not saved yet) asks
// first: leaving the page, reloading, or clicking Brew again in the header.
// After a save, clicking Brew goes straight back to setup.
import { computed, onUnmounted, type Ref, ref, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import { useBrewSessionStore } from '../stores/brewSession';

// 'steep': starting a long cold brew (a checklist, then it's saved steeping).
// 'saving': easy mode's Finish, until the brew is saved (useEasySave.ts).
// 'untimed': easy mode without the timer, until Done saves it (EasyUntimed.vue).
// 'rating': its page after that (EasyRating.vue). The brew is saved by then.
export type BrewStage = 'setup' | 'timing' | 'log' | 'steep' | 'saving' | 'untimed' | 'rating' | 'saved';

export function useAbandonGuard(stage: Readonly<Ref<BrewStage>>, brewAgain: () => void) {
  const brewSession = useBrewSessionStore();
  const isSaved = computed(() => stage.value === 'rating' || stage.value === 'saved');
  const inProgress = computed(() => stage.value !== 'setup' && !isSaved.value);
  watch(inProgress, (v) => (brewSession.inProgress = v), { immediate: true });
  const abandonOpen = ref(false);
  let abandonAnswer: ((abandon: boolean) => void) | null = null;
  function askAbandon(): Promise<boolean> {
    abandonAnswer?.(false); // a second ask replaces the first
    abandonOpen.value = true;
    return new Promise((resolve) => (abandonAnswer = resolve));
  }
  function answerAbandon(abandon: boolean): void {
    abandonOpen.value = false;
    abandonAnswer?.(abandon);
    abandonAnswer = null;
  }
  // Saved while it asked: nothing is lost any more, so go on.
  watch(inProgress, (v) => {
    if (!v && abandonOpen.value) answerAbandon(true);
  });
  onBeforeRouteLeave(() => (inProgress.value ? askAbandon() : true));
  watch(
    () => brewSession.restartRequests,
    async () => {
      if (inProgress.value) {
        if (await askAbandon()) brewAgain();
      } else if (isSaved.value) brewAgain();
    },
  );
  function warnOnUnload(event: BeforeUnloadEvent): void {
    if (!inProgress.value) return;
    event.preventDefault();
    event.returnValue = ''; // older browsers need it set
  }
  window.addEventListener('beforeunload', warnOnUnload);
  onUnmounted(() => {
    window.removeEventListener('beforeunload', warnOnUnload);
    brewSession.inProgress = false;
  });
  return { abandonOpen, answerAbandon };
}
