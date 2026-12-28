<script setup lang="ts">
// Use weight, beside a weight box: gives the connected scale's weight as if it
// were typed (docs/specs/features/F-BT-SCALE.md, BT-SCALE-17 to 20). Kept but
// disabled while reconnecting, so nothing moves.
import { computed } from 'vue';
import { formatGrams } from '../lib/format';
import { useScaleStore } from '../stores/scale';

// field: the box's name, for screen readers. disabled: when the box is.
defineProps<{ field: string; disabled?: boolean }>();
const emit = defineEmits<{ (e: 'use', text: string): void }>();
const scale = useScaleStore();
const grams = computed(() => Math.round((scale.reading?.weightG ?? 0) * 10) / 10);
</script>

<template>
  <button
    v-if="scale.status === 'connected' || scale.status === 'reconnecting'"
    class="btn-link"
    type="button"
    :aria-label="`Use weight: ${field}`"
    :disabled="disabled || grams <= 0"
    @click="emit('use', formatGrams(grams))"
  >Use weight</button>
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
