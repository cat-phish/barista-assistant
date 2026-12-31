<script setup lang="ts">
// Easy mode without the timer (docs/specs/features/F-EASY-MODE.md, EASY-MODE-45
// to 47): the rating page before the brew is saved. It asks for the time, which
// no timer measured, and Done saves the brew.
import { computed, ref } from 'vue';
import type { Guest } from '../api/types';
import { forWhoError, type RatingPicks } from '../lib/brewDraft';
import { parseTime } from '../lib/format';
import EasyPicks from './EasyPicks.vue';
import TimeInput from './TimeInput.vue';

// error: why the last try didn't save it ('' = none yet).
defineProps<{ steep: boolean; drinkTasting: boolean; guests: Guest[]; saving: boolean; error: string }>();
const picks = defineModel<RatingPicks & { time: string }>({ required: true });
const emit = defineEmits<{ save: []; back: [] }>();

const submitted = ref(false);
const timeError = computed(() => {
  if (!submitted.value) return '';
  const time = parseTime(picks.value.time);
  return time.ok ? '' : time.error;
});
function save(): void {
  submitted.value = true;
  if (!timeError.value && !forWhoError(picks.value.forWho)) emit('save');
}
</script>

<template>
  <form class="card stack" novalidate @submit.prevent="save">
    <h1>How did it taste?</h1>
    <div class="field">
      <label for="easy-time">{{ steep ? 'Steep time' : 'Time' }}<span class="req" aria-hidden="true">*</span></label>
      <TimeInput id="easy-time" v-model="picks.time" aria-required="true" :placeholder="steep ? 'h:mm:ss' : 'm:ss'" :aria-invalid="!!timeError" :aria-describedby="timeError ? 'easy-time-error' : undefined" :disabled="saving" />
      <span v-if="timeError" id="easy-time-error" class="field-error">{{ timeError }}</span>
    </div>
    <fieldset class="picks stack" :disabled="saving">
      <EasyPicks v-model="picks" :drink-tasting="drinkTasting" :guests="guests" :show-errors="submitted" />
    </fieldset>
    <p v-if="error" class="form-error" role="alert">Not saved yet. {{ error }}</p>
    <button class="btn btn-primary btn-block" type="submit" :disabled="saving">{{ saving ? 'Saving…' : error ? 'Try again' : 'Done' }}</button>
    <button class="btn btn-secondary btn-block" type="button" :disabled="saving" @click="emit('back')">Back to setup</button>
  </form>
</template>

<style scoped>
h1 {
  font-size: 1.5rem;
}
p {
  margin: 0;
}
.picks {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
</style>
