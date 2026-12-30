<script setup lang="ts">
// A recipe's grind starting points (docs/api/recipes.md §5): a grinder and an
// approximate setting per row, typed the way that grinder's dial writes it.
import { computed } from 'vue';
import type { Grinder, MethodKind, RecipeStyle } from '../api/types';
import { type GrindRow, grindKeeper } from '../lib/dialForm';
import { formatGrind } from '../lib/format';
import { grinderChoices, grinderStartingPoint } from '../lib/grinderStart';
import GrindInput from './GrindInput.vue';

const rows = defineModel<GrindRow[]>({ required: true });
const props = defineProps<{
  grinders: Grinder[];
  kind: MethodKind | null;
  recipeStyle: RecipeStyle | null;
  errors: string[]; // per row, once they should show
}>();
const grinderById = (id: string) => props.grinders.find((g) => g.id === id) ?? null;

// Active grinders that can grind for the recipe's method, plus the row's own,
// each in one row only.
const options = (keepId?: string) => grinderChoices(props.grinders, props.kind, keepId).filter((g) => g.id === keepId || !rows.value.some((r) => r.grinderId === g.id));
const next = computed(() => options()[0]);

// A row with no setting starts at the grinder's own starting point for this
// method or style; a typed setting is never replaced.
function filled(grinderId: string, grind: string): GrindRow {
  const g = grinderById(grinderId);
  const start = g && !grind.trim() ? grinderStartingPoint(g, props.kind, props.recipeStyle) : null;
  return { grinderId, grind: start ? formatGrind(start.setting, g) : grind };
}
const keepGrind = grindKeeper(grinderById);
const pick = (row: GrindRow, id: string) => Object.assign(row, filled(id, keepGrind(row.grinderId, id, row.grind)));
</script>

<template>
  <ul v-if="rows.length" class="grind-rows">
    <li v-for="(row, i) in rows" :key="i" class="grind-row">
      <div class="field">
        <label :for="`grind-grinder-${i}`" class="visually-hidden">Grinder {{ i + 1 }}</label>
        <select :id="`grind-grinder-${i}`" :value="row.grinderId" @change="pick(row, ($event.target as HTMLSelectElement).value)">
          <option value="" disabled>Grinder…</option>
          <option v-for="g in options(row.grinderId)" :key="g.id" :value="g.id">{{ g.name }}{{ g.archivedAt ? ' (archived)' : '' }}</option>
        </select>
      </div>
      <div class="field setting">
        <label :for="`grind-setting-${i}`" class="visually-hidden">Starting setting for grinder {{ i + 1 }}</label>
        <GrindInput :id="`grind-setting-${i}`" v-model="row.grind" :dial="grinderById(row.grinderId)" :error="errors[i]" placeholder="≈ setting" />
      </div>
      <button class="btn-link danger" type="button" :aria-label="`Remove starting point ${i + 1}`" @click="rows.splice(i, 1)">✕</button>
    </li>
  </ul>
  <button class="btn btn-secondary" type="button" :disabled="!next" @click="next && rows.push(filled(next.id, ''))">Add starting point</button>
</template>

<style scoped>
.grind-rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.grind-row {
  display: grid;
  /* Grinder names are long; settings are short ("20", "2.42", "1.9.1"). */
  grid-template-columns: minmax(0, 1fr) 5.5rem auto;
  align-items: center;
  gap: var(--space-2);
}
/* The setting's box stays in the row; the line under it gets the full width. */
.setting {
  display: contents;
}
.setting :deep(input) {
  grid-area: 1 / 2;
}
.setting :deep(span) {
  grid-column: 1 / -1;
}
.grind-row > button {
  grid-area: 1 / 3;
}
</style>
