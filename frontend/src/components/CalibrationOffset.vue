<script setup lang="ts">
// How far a grinder sits from its typical settings (docs/api/grinders.md §3b,
// "Calibration offset"): what the brews say, and typing over it or turning it
// off. Validated by parseGrinderForm (lib/equipment.ts).
import { computed } from 'vue';
import type { LearnedOffset } from '../api/grinders';
import { useAiAvailable } from '../composables/useAiAvailable';
import type { GrinderForm } from '../lib/equipment';
import { formatGrams, formatSigned } from '../lib/format';

const form = defineModel<Pick<GrinderForm, 'offsetMode' | 'offsetValue'>>({ required: true });
// learned: null while it isn't known. turns: the dial on the form counts in clicks.
const props = defineProps<{ learned: LearnedOffset | null; turns: boolean; error?: string; showErrors: boolean }>();
const aiAvailable = useAiAvailable(); // only suggestions use the offset

const sentence = computed(() => {
  const { offset, brews } = props.learned ?? {};
  if (offset === undefined) return null;
  if (offset === null) return 'Not learned yet. It takes 3 brews rated 4 or more with a method or style listed under Typical settings.';
  const size = Math.abs(offset);
  const unit = props.turns ? (size === 1 ? ' click' : ' clicks') : '';
  const runs = size ? `about ${formatGrams(size)}${unit} ${offset > 0 ? 'coarser than' : 'finer than'}` : 'about the same as';
  return `Your grinder runs ${runs} typical, from ${brews} well-rated brews by everyone in this workspace.`;
});
const placeholder = computed(() => (props.learned?.offset ? formatSigned(props.learned.offset) : 'e.g. +2'));

// An empty box is the learned one again.
const typed = () => (form.value.offsetMode = form.value.offsetValue.trim() ? 'typed' : 'learned');
function use(mode: 'learned' | 'off'): void {
  form.value.offsetMode = mode;
  form.value.offsetValue = '';
}
</script>

<template>
  <h2>Calibration offset</h2>
  <p v-if="sentence" class="learned">{{ sentence }}</p>
  <template v-if="aiAvailable">
    <div class="field">
      <label for="grinder-offset">Your own offset{{ turns ? ' (clicks)' : '' }}</label>
      <!-- No inputmode: a decimal keyboard has no minus sign. -->
      <input id="grinder-offset" v-model="form.offsetValue" autocomplete="off" :placeholder="placeholder" :aria-invalid="showErrors && !!error" aria-describedby="grinder-offset-hint" @input="typed" />
      <span v-if="showErrors && error" id="grinder-offset-hint" class="field-error">{{ error }}</span>
      <span v-else id="grinder-offset-hint" class="hint">+ is coarser, − is finer. It's used for every typical setting instead of the learned one.</span>
    </div>
    <p v-if="form.offsetMode === 'off'" class="off">Turned off: suggestions use the typical settings as they are.</p>
    <div class="buttons">
      <button v-if="form.offsetMode !== 'learned'" type="button" class="btn btn-secondary" @click="use('learned')">Use the learned one</button>
      <button v-if="form.offsetMode !== 'off'" type="button" class="btn btn-secondary" @click="use('off')">Turn off</button>
    </div>
    <p class="hint">This changes suggestions for everyone in this workspace who uses this grinder.</p>
  </template>
</template>

<style scoped>
h2 {
  font-size: 1rem;
  margin: 0;
}
p {
  margin: 0;
}
.hint {
  font-size: 0.85rem;
  color: var(--text-muted);
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
