<script setup lang="ts">
// Asks, when Easy mode is turned off, whether to fill in taste scores from the
// person's quick tastes (docs/api/auth.md §1 "Turning Easy mode off";
// EASY-MODE-37 to 41).
import { ref, watch } from 'vue';
import type { QuickTasteCounts } from '../api/auth';
import { ApiError, errorMessage } from '../api/client';
import ConfirmDialog from './ConfirmDialog.vue';

const props = defineProps<{
  open: boolean;
  counts: QuickTasteCounts | null; // null: they couldn't be loaded, so nothing is offered
  countError: string;
  turnOff: (convert: boolean) => Promise<void>;
}>();
const emit = defineEmits<{ cancel: []; done: [] }>();

const convert = ref(false);
const understood = ref(false);
const busy = ref(false);
const error = ref('');

watch(
  () => props.open,
  () => {
    convert.value = false;
    error.value = '';
  },
);
watch(convert, () => (understood.value = false));

const brews = (n: number) => `${n} ${n === 1 ? 'brew' : 'brews'}`;

async function confirm(): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    await props.turnOff(convert.value);
    emit('done');
  } catch (err) {
    // Without an answer from the server, it may have been saved.
    error.value = `${err instanceof ApiError && err.status > 0 ? 'Nothing was changed. ' : ''}${errorMessage(err)}`;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <ConfirmDialog :open="open" title="Turn off Easy mode?" @cancel="emit('cancel')">
    <template v-if="counts">
      <p>You have {{ brews(counts.brews) }} with quick tastes, such as Too strong. They stay on your brews.</p>
      <template v-if="counts.wouldChange">
        <label class="checkbox">
          <input v-model="convert" type="checkbox" :disabled="busy" />
          Convert my quick tastes to scores
        </label>
        <p class="hint">This fills in blank taste scores on {{ brews(counts.wouldChange) }}: Too strong becomes body 4 of 5. Scores you typed stay.</p>
        <p>These scores are estimates. Later you can't tell them apart from scores you typed.</p>
        <label v-if="convert" class="checkbox">
          <input v-model="understood" type="checkbox" :disabled="busy" />
          I understand
        </label>
      </template>
      <p v-else class="hint">There are no blank taste scores to fill in from them.</p>
    </template>
    <p v-else class="form-error" role="alert">Couldn't check your quick tastes, so they can't be converted to scores now. {{ countError }}</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <template #actions>
      <button class="btn" :class="convert ? 'btn-danger' : 'btn-primary'" type="button" :disabled="busy || (convert && !understood)" @click="confirm">
        {{ busy ? 'Saving…' : convert ? 'Convert and turn off' : 'Turn off' }}
      </button>
      <button class="btn btn-secondary" type="button" :disabled="busy" @click="emit('cancel')">Cancel</button>
    </template>
  </ConfirmDialog>
</template>

<style scoped>
p {
  margin: 0 0 var(--space-2);
}
</style>
