<script setup lang="ts">
// Easy mode's rating page (docs/specs/features/F-EASY-MODE.md, EASY-MODE-23 to
// 29, 48 and 53): the brew is already saved; stars, quick tastes and who it's
// for can be added to it, or Undo deletes it.
import { computed, reactive, ref, useId } from 'vue';
import { brewLogsApi } from '../api/brews';
import { ApiError, errorMessage } from '../api/client';
import type { BrewLog, Guest } from '../api/types';
import type { UnsavedValue } from '../composables/useEasySave';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import { forWhoDraft, forWhoError, forWhoValues, sameForWho } from '../lib/brewDraft';
import { forWhoText } from '../lib/forWho';
import type { QuickTaste } from '../lib/quickTastes';
import { useWorkspaceStore } from '../stores/workspace';
import BrewForWho from './BrewForWho.vue';
import QuickTastes from './QuickTastes.vue';
import RatingInput from './RatingInput.vue';
import UnsavedValues from './UnsavedValues.vue';

const props = defineProps<{ log: BrewLog; guests: Guest[]; unsaved: UnsavedValue[] }>();
const emit = defineEmits<{ done: [log: BrewLog]; undone: [] }>(); // done: rated, or as it was with Not now
const workspaces = useWorkspaceStore();

// The stars rate the finished drink if it has ingredients, else the coffee.
const starsKey = computed(() => (props.log.drink?.hasIngredients ? 'drinkRating' : 'rating'));
const stars = ref(props.log[starsKey.value]);
const tastes = ref<QuickTaste[]>([...(props.log.quickTastes ?? [])]);
const forWho = reactive(forWhoDraft(props.log));
const changed = computed(
  () => stars.value !== props.log[starsKey.value] || [...tastes.value].sort().join() !== [...(props.log.quickTastes ?? [])].sort().join() || !sameForWho(forWho, forWhoDraft(props.log)),
);

// Who it's for: one folded line, which can't be folded away on nobody.
const { show, reveal } = useFieldVisibility();
reveal({ 'brew.forWho': forWho.forGuests });
const whoOpen = ref(false);
const whoId = useId();
const whoError = computed(() => forWhoError(forWho));
const whoLine = computed(() => {
  if (whoError.value) return '…';
  const { forMe, guestIds, unnamedGuests } = forWhoValues(forWho);
  const named = [...props.guests, ...props.log.guests];
  const guests = guestIds.flatMap((id) => named.find((g) => g.id === id) ?? []);
  const text = forWhoText({ forMe, guests, unnamedGuests }) ?? 'Me';
  return forMe ? text.replace('Me', 'you') : text;
});

const busy = ref<'done' | 'undo' | null>(null);
const error = ref('');
const submitted = ref(false);
async function save(): Promise<void> {
  submitted.value = true;
  const ws = workspaces.current?.id;
  if (!ws || whoError.value) return;
  busy.value = 'done';
  error.value = '';
  try {
    const { brewLog } = await brewLogsApi.update(ws, props.log.id, { [starsKey.value]: stars.value, quickTastes: tastes.value, ...forWhoValues(forWho) });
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
    await brewLogsApi.remove(ws, props.log.id);
    emit('undone');
  } catch (err) {
    // Gone already: an earlier Undo worked, and only its answer was lost.
    if (err instanceof ApiError && err.status === 404) emit('undone');
    else error.value = `Couldn't undo, so the brew is still saved: ${errorMessage(err)}`;
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <section class="card stack">
    <h1>How did it taste?</h1>
    <p class="muted" role="status">Your brew is saved.</p>
    <UnsavedValues :log-id="log.id" :values="unsaved" />
    <RatingInput v-model="stars" name="easy-rating" :label="starsKey === 'drinkRating' ? 'Drink rating' : 'Rating'" />
    <QuickTastes v-model="tastes" />
    <div v-if="show('brew.forWho')" class="stack">
      <button type="button" class="btn-link who-line" :aria-expanded="whoOpen" :aria-controls="whoId" @click="whoOpen = !!whoError || !whoOpen">
        For {{ whoLine }} <span aria-hidden="true">{{ whoOpen ? '▴' : '▾' }}</span>
      </button>
      <div v-if="whoOpen" :id="whoId">
        <BrewForWho v-model="forWho" id-prefix="easy" :guests="guests" :error="submitted ? whoError : undefined" />
      </div>
    </div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <button class="btn btn-primary btn-block" type="button" :disabled="!!busy || !changed" @click="save">{{ busy === 'done' ? 'Saving…' : 'Done' }}</button>
    <button class="btn btn-secondary btn-block" type="button" :disabled="!!busy" @click="emit('done', log)">Not now</button>
    <button class="btn-link undo" type="button" :disabled="!!busy" @click="undo">{{ busy === 'undo' ? 'Undoing…' : 'Undo' }}</button>
  </section>
</template>

<style scoped>
h1 {
  font-size: 1.5rem;
}
p {
  margin: 0;
}
.who-line {
  align-self: flex-start;
}
.undo {
  align-self: center;
}
</style>
