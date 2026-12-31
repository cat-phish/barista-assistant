<script setup lang="ts">
// The batch's (or shot's) ratio on brew setup: in the batch card, or under
// easy mode's More options.
import { computed } from 'vue';
import type { useBrewBatch } from '../composables/useBrewBatch';
import { amount } from '../lib/format';
import { ratioWater } from '../lib/scale';

const props = defineProps<{ brewBatch: ReturnType<typeof useBrewBatch>; espresso: boolean }>();
const { ratio, filterRecipe, shotRecipe, adoptTypedSplit } = props.brewBatch;
function setRatio(event: Event): void {
  const text = (event.target as HTMLInputElement).value;
  if (!props.espresso) adoptTypedSplit();
  ratio.value = { text, value: amount(text) };
}
const ratioShown = computed(() => {
  if (ratio.value !== null) return ratio.value.text;
  const r = filterRecipe.value ?? shotRecipe.value;
  if (!r) return '';
  const out = 'targetWaterGrams' in r ? ratioWater(r.targetWaterGrams, r.targetIceGrams) : r.expectedYieldGrams;
  return String(Math.round((out / r.targetDoseGrams) * 10) / 10);
});
</script>

<template>
  <div class="field">
    <label for="batch-ratio">Ratio</label>
    <div class="ratio-input">
      <span aria-hidden="true">1 :</span>
      <input id="batch-ratio" inputmode="decimal" :value="ratioShown" :aria-label="espresso ? 'Shot weight per gram of coffee' : 'Water (and ice) per gram of coffee'" @input="setRatio" />
    </div>
  </div>
</template>

<style scoped>
.ratio-input {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}
.ratio-input span {
  color: var(--text-muted);
  white-space: nowrap;
}
</style>
