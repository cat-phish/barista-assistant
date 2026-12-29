<script setup lang="ts">
// Use weight, beside a weight box: gives the connected scale's steady weight as
// if it were typed (docs/specs/features/F-BT-SCALE.md, BT-SCALE-17 to 20;
// F-SCALE-WEIGH.md, SCALE-WEIGH-1 to 5). Kept but disabled while reconnecting,
// so nothing moves.
import { computed, onUnmounted, ref, watch } from 'vue';
import { type RoundTo, roundWeight } from '../lib/btScale/steady';
import { formatGrams } from '../lib/format';
import { useScaleStore } from '../stores/scale';

const props = defineProps<{
  field: string; // the box's name, for screen readers
  value: string; // the box's text: a change to it ends the waiting
  roundTo: RoundTo;
  vesselGrams?: number | null; // a yield's vessel: the box holds the total
  disabled?: boolean; // when the box is
}>();
const emit = defineEmits<{ (e: 'use', text: string): void }>();
const GIVE_UP_MS = 5000;
const scale = useScaleStore();
const empty = computed(() => roundWeight(scale.reading?.weightG ?? 0, props.roundTo) <= 0);
const waiting = ref(false);
const unsteady = ref(false);
const label = computed(() => (waiting.value ? 'Waiting for a steady weight…' : 'Use weight'));
let timer: ReturnType<typeof setTimeout> | undefined;

function stop(): void {
  clearTimeout(timer);
  waiting.value = false;
  unsteady.value = false;
}
function fill(): boolean {
  const grams = scale.steady(props.roundTo);
  if (grams === null || roundWeight(grams, props.roundTo) <= 0) return false;
  stop();
  emit('use', formatGrams(roundWeight(grams, props.roundTo, props.vesselGrams ?? 0)));
  return true;
}
function use(): void {
  if (waiting.value || fill()) return;
  waiting.value = true;
  unsteady.value = false;
  timer = setTimeout(() => {
    waiting.value = false;
    unsteady.value = true;
  }, GIVE_UP_MS);
}
watch(() => scale.reading, () => void (waiting.value && fill()));
watch(() => [props.value, props.disabled], stop);
onUnmounted(stop);
</script>

<template>
  <template v-if="scale.attached">
    <button class="btn-link" type="button" :aria-label="`${label}: ${field}`" :disabled="disabled || empty" @click="use">{{ label }}</button>
    <span v-if="unsteady" class="field-error" role="alert">The weight isn’t steady. Try again, or type it.</span>
  </template>
</template>

<style scoped>
.btn-link {
  align-self: flex-start;
  padding: 0;
  font-size: 0.9rem;
  text-align: left;
}
.btn-link:disabled {
  opacity: 0.6;
}
</style>
