<script setup lang="ts">
// The weight box on the card of a prep step that records one
// (docs/specs/features/F-PREP-WEIGH.md, PREP-WEIGH-3 to 5 and 12). It follows
// the connected scale once that has read zero on this card, until something is
// typed; clearing the box follows it again. TimerPrep.vue keeps the text on Done.
import { watch } from 'vue';
import { roundWeight, ZERO_G } from '../lib/btScale/steady';
import { formatGrams } from '../lib/format';
import { useScaleStore } from '../stores/scale';

defineProps<{ label: string; error: string; hint: string }>();
const text = defineModel<string>({ required: true });
const scale = useScaleStore();
let zeroed = false;
let typed = false;

function type(event: Event): void {
  const { value } = event.target as HTMLInputElement;
  typed = value.trim() !== '';
  text.value = value;
}
watch(() => scale.reading, (reading) => {
  if (!reading) zeroed = false; // the connection was lost
  else if (Math.abs(reading.weightG) <= ZERO_G) zeroed = true;
  const grams = zeroed && !typed ? scale.steady(0.1) : null;
  if (grams !== null && grams > ZERO_G) text.value = formatGrams(roundWeight(grams, 0.1));
});
</script>

<template>
  <div class="field">
    <div class="row">
      <label for="prep-weight">{{ label }} (g)</label>
      <input id="prep-weight" :value="text" inputmode="decimal" :aria-invalid="!!error" :aria-describedby="error ? 'prep-weight-error' : undefined" @input="type" />
    </div>
    <span v-if="error" id="prep-weight-error" class="field-error" role="alert">{{ error }}</span>
    <span v-else-if="hint" class="hint">{{ hint }}</span>
  </div>
</template>

<style scoped>
/* On one line, so the card grows as little as it can (B-109). */
.row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.row input {
  flex: 1;
  min-width: 0;
}
</style>
