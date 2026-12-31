<script setup lang="ts">
// Easy mode's rating page (docs/specs/features/F-EASY-MODE.md, EASY-MODE-23 to
// 29, 48 and 53): the brew is already saved; stars, quick tastes and who it's
// for can be added to it, or Undo deletes it. later: on the brew's journal
// entry in place of QuickRating.vue, with Done only (EASY-MODE-31). steep: the
// cold brew as it was before It's ready, which Undo goes back to (34).
import { computed, reactive, ref } from 'vue';
import { brewLogsApi } from '../api/brews';
import { ApiError, errorMessage } from '../api/client';
import type { BrewLog, Guest } from '../api/types';
import type { UnsavedValue } from '../composables/useEasySave';
import { forWhoDraft, forWhoError, type RatingPicks, ratingValues, sameForWho, starsKey } from '../lib/brewDraft';
import { useWorkspaceStore } from '../stores/workspace';
import EasyPicks from './EasyPicks.vue';
import UnsavedValues from './UnsavedValues.vue';

const props = defineProps<{ log: BrewLog; guests: Guest[]; unsaved?: UnsavedValue[]; later?: boolean; steep?: BrewLog }>();
const emit = defineEmits<{ done: [log: BrewLog]; undone: [log?: BrewLog] }>(); // done: rated, or as it was with Not now
const workspaces = useWorkspaceStore();

const drinkTasting = computed(() => !!props.log.drink?.hasIngredients);
const saved = computed(() => props.log[starsKey(drinkTasting.value)]);
const picks = reactive<RatingPicks>({ stars: saved.value, tastes: [...(props.log.quickTastes ?? [])], forWho: forWhoDraft(props.log) });
const changed = computed(
  () => picks.stars !== saved.value || [...picks.tastes].sort().join() !== [...(props.log.quickTastes ?? [])].sort().join() || !sameForWho(picks.forWho, forWhoDraft(props.log)),
);

const busy = ref<'done' | 'undo' | null>(null);
const error = ref('');
const submitted = ref(false);
const rated = ref(false); // Done worked; without stars, later's form stays
async function save(): Promise<void> {
  submitted.value = true;
  const ws = workspaces.current?.id;
  if (!ws || forWhoError(picks.forWho)) return;
  busy.value = 'done';
  error.value = '';
  try {
    const { brewLog } = await brewLogsApi.update(ws, props.log.id, ratingValues(picks, drinkTasting.value));
    rated.value = true;
    submitted.value = false;
    emit('done', brewLog);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busy.value = null;
  }
}
async function undo(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  busy.value = 'undo';
  error.value = '';
  try {
    if (props.steep) emit('undone', (await brewLogsApi.update(ws, props.log.id, { steeping: true, actualTimeSec: props.steep.actualTimeSec })).brewLog);
    else {
      await brewLogsApi.remove(ws, props.log.id);
      emit('undone');
    }
  } catch (err) {
    // Gone already: an earlier Undo worked, and only its answer was lost.
    if (!props.steep && err instanceof ApiError && err.status === 404) emit('undone');
    else error.value = `Couldn't undo, so the brew is still ${props.steep ? 'finished' : 'saved'}: ${errorMessage(err)}`;
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <section class="card stack">
    <component :is="later ? 'h2' : 'h1'">How did it taste?</component>
    <p v-if="!later" class="muted" role="status">Your brew is saved.</p>
    <UnsavedValues v-if="unsaved" :log-id="log.id" :values="unsaved" />
    <EasyPicks v-model="picks" :drink-tasting="drinkTasting" :guests="guests" :saved="log.guests" :show-errors="submitted" />
    <p v-if="later && rated && !changed" class="muted" role="status">Saved. You can still rate this brew.</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <button class="btn btn-primary btn-block" type="button" :disabled="!!busy || !changed" @click="save">{{ busy === 'done' ? 'Saving…' : 'Done' }}</button>
    <template v-if="!later">
      <button class="btn btn-secondary btn-block" type="button" :disabled="!!busy" @click="emit('done', log)">Not now</button>
      <button class="btn-link undo" type="button" :disabled="!!busy" @click="undo">{{ busy === 'undo' ? 'Undoing…' : 'Undo' }}</button>
    </template>
  </section>
</template>

<style scoped>
h1 {
  font-size: 1.5rem;
}
h2 {
  font-size: 1.15rem;
  margin: 0;
}
p {
  margin: 0;
}
.undo {
  align-self: center;
}
</style>
