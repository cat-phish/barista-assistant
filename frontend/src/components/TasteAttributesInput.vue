<script setup lang="ts">
// The five taste attributes, 1–5 each (docs/api/brew-logs.md §6): a row of
// numbered buttons per attribute; tap the chosen one again to clear it.
import type { TasteAttribute } from '../api/types';
import { TASTE_ATTRIBUTES } from '../lib/experiments';

const model = defineModel<Record<TasteAttribute, number | null>>({ required: true });
// name: unique per form, for the radio groups.
const props = withDefaults(defineProps<{ name?: string }>(), { name: 'taste' });
function pick(key: TasteAttribute, n: number): void {
  model.value = { ...model.value, [key]: model.value[key] === n ? null : n };
}
</script>

<template>
  <fieldset class="attributes">
    <legend>Taste</legend>
    <p class="hint">1 is little, 5 is a lot</p>
    <div v-for="a in TASTE_ATTRIBUTES" :key="a.key" class="row" role="radiogroup" :aria-label="a.label">
      <span class="name">{{ a.label }}</span>
      <label v-for="n in 5" :key="n" class="step" :class="{ on: model[a.key] === n }">
        <input type="radio" class="visually-hidden" :name="`${props.name}-${a.key}`" :value="n" :checked="model[a.key] === n" @click="pick(a.key, n)" />
        {{ n }}
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.attributes {
  border: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-1);
}
legend {
  font-weight: 600;
  font-size: 0.9rem;
  padding: 0;
  margin-bottom: var(--space-1);
}
.hint {
  margin: 0;
}
.row {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}
.name {
  flex: 0 0 6.5rem;
  font-size: 0.9rem;
}
.step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--tap);
  height: var(--tap);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  cursor: pointer;
}
.step.on {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--on-brand, #fff);
}
.step:focus-within {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
</style>
