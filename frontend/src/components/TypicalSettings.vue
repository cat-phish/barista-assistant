<script setup lang="ts">
// A grinder's typical settings (docs/api/grinders.md §3b), a list on its page
// apart from Starting points. Validated by parseGrinderForm (lib/equipment.ts).
import { computed } from 'vue';
import type { TypicalRow } from '../lib/equipment';
import { type Dial, hasTurns } from '../lib/grindDial';
import { START_TARGETS } from '../lib/grinderStart';
import { pageLabel } from '../lib/labelFill';
import DialReading from './DialReading.vue';

const rows = defineModel<TypicalRow[]>({ required: true });
// dial: the one on the form, null until its boxes are filled in.
const props = defineProps<{ dial: Dial | null; errors: Record<number, string>; showErrors: boolean }>();
const turnsDial = computed(() => (props.dial && hasTurns(props.dial) ? props.dial : null));

// Each method and style once.
const used = computed(() => new Set(rows.value.map((r) => r.target)));
const free = computed(() => START_TARGETS.flatMap((m) => m.targets).find((t) => !used.value.has(t.key)));
const add = () => free.value && rows.value.push({ target: free.value.key, from: '', to: '', url: null });
</script>

<template>
  <h2>Typical settings</h2>
  <p class="hint">The usual range for a brew method on this grinder model, such as the one its maker gives. Your own settings go under Starting points.</p>
  <ul v-if="rows.length">
    <li v-for="(row, i) in rows" :key="i" class="typical-row">
      <div class="field target">
        <select v-model="row.target" :aria-label="`Typical setting ${i + 1}: method or style`" :aria-invalid="showErrors && !!errors[i]">
          <optgroup v-for="m in START_TARGETS" :key="m.method" :label="m.label">
            <option v-for="t in m.targets" :key="t.key" :value="t.key" :disabled="t.key !== row.target && used.has(t.key)">{{ t.label }}</option>
          </optgroup>
        </select>
      </div>
      <button type="button" class="btn-link danger" :aria-label="`Remove typical setting ${i + 1}`" @click="rows.splice(i, 1)">✕</button>
      <!-- The link is for the numbers it came with, so typing others drops it (GRINDER-DATA-17). -->
      <div v-for="end in (['from', 'to'] as const)" :key="end" class="field">
        <input v-model="row[end]" inputmode="decimal" :placeholder="end === 'from' ? 'From' : 'To'" :aria-label="`Typical setting ${i + 1}: ${end}`" :aria-invalid="showErrors && !!errors[i]" @input="row.url = null" />
        <DialReading v-if="turnsDial && row[end].trim() && !(showErrors && errors[i])" :dial="turnsDial" :text="row[end]" />
      </div>
      <span v-if="showErrors && errors[i]" class="field-error line">{{ errors[i] }}</span>
      <a v-if="row.url" class="line" :href="row.url" target="_blank" rel="noopener noreferrer">{{ pageLabel(row.url) }}</a>
    </li>
  </ul>
  <div>
    <button type="button" class="btn btn-secondary" :disabled="!free" @click="add">Add typical setting</button>
  </div>
</template>

<style scoped>
h2 {
  font-size: 1rem;
  margin: 0;
}
.hint {
  font-size: 0.85rem;
  color: var(--text-muted);
  margin: 0;
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
/* The method and ✕, then from and to under them, so all of it fits a phone. */
.typical-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  gap: var(--space-2);
}
.target {
  grid-column: 1 / 3;
}
.line {
  grid-column: 1 / -1;
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}
</style>
