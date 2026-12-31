<script setup lang="ts">
// Easy mode's quick tastes (docs/specs/features/F-EASY-MODE.md, EASY-MODE-24):
// Just right, or one side of each pair of opposites. Tap a picked one to clear it.
import { QUICK_TASTE_LABELS, QUICK_TASTE_PAIRS, QUICK_TASTES, type QuickTaste } from '../lib/quickTastes';

const model = defineModel<QuickTaste[]>({ required: true });
const picks: readonly QuickTaste[] = ['just_right', ...QUICK_TASTE_PAIRS.flat()];

const opposed = (a: QuickTaste, b: QuickTaste) => a === 'just_right' || b === 'just_right' || QUICK_TASTE_PAIRS.some((pair) => pair.includes(a) && pair.includes(b));
function toggle(taste: QuickTaste): void {
  const on = !model.value.includes(taste);
  model.value = QUICK_TASTES.filter((t) => (t === taste ? on : model.value.includes(t) && !(on && opposed(t, taste))));
}
</script>

<template>
  <fieldset class="tastes">
    <legend>Quick tastes</legend>
    <button v-for="t in picks" :key="t" type="button" class="taste" :aria-pressed="model.includes(t)" @click="toggle(t)">{{ QUICK_TASTE_LABELS[t] }}</button>
  </fieldset>
</template>

<style scoped>
/* A row per pair, too much on the left. */
.tastes {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-2);
  border: none;
  margin: 0;
  padding: 0;
}
legend {
  font-weight: 600;
  font-size: 0.9rem;
  padding: 0;
  margin-bottom: var(--space-1);
}
.taste {
  min-height: var(--tap);
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.taste:first-of-type {
  grid-column: 1 / -1;
}
.taste[aria-pressed='true'] {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--on-brand);
}
</style>
