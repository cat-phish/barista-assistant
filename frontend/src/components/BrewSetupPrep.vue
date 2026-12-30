<script setup lang="ts">
// The prep checklist on brew setup (docs/api/prep-tools.md §3d): the same
// ticks as the log form's, so they carry over and can still be changed there.
import { computed } from 'vue';
import type { PrepTool, Recipe } from '../api/types';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import type { BrewDraft } from '../lib/brewDraft';
import { toolsFor } from '../lib/prepTools';

// Changed in place, as in BrewFields.
const draft = defineModel<BrewDraft>({ required: true });
const props = defineProps<{ recipe: Recipe | null; prepTools: PrepTool[] }>();
const { show } = useFieldVisibility();
const setupTools = computed(() => (show('brew.prepTools') ? toolsFor(props.prepTools, { kind: props.recipe?.brewer.kind ?? null, brewerId: props.recipe?.brewer.id ?? null }, draft.value.toolIds) : []));
</script>

<template>
  <section v-if="setupTools.length" class="card stack" aria-labelledby="setup-prep">
    <h2 id="setup-prep">Prep</h2>
    <div class="prep-list">
      <label v-for="t in setupTools" :key="t.id" class="checkbox">
        <input v-model="draft.toolIds" type="checkbox" :value="t.id" />
        {{ t.name }}{{ t.archivedAt ? ' (archived)' : '' }}
      </label>
    </div>
    <p class="muted small">Tick what you've done. It goes on the log, where you can still change it.</p>
  </section>
</template>

<style scoped>
h2 {
  font-size: 1.1rem;
}
p {
  margin: 0;
}
.small {
  font-size: 0.85rem;
}
.prep-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
}
</style>
