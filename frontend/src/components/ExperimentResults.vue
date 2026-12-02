<script setup lang="ts">
// Results across finished runs, per template (docs/api/experiments.md §6d
// Results): how often each option was preferred, its cups, and its mean
// rating and taste attributes; all runs, or split by the bean's roast
// level, its process, or the brewer kind.
import { ref } from 'vue';
import type { MethodKind, OptionTally, RoastLevel, ResultSlice, ResultSplit, TemplateResult } from '../api/types';
import { usePreferences } from '../composables/usePreferences';
import { METHOD_KINDS } from '../lib/equipment';
import { TASTE_ATTRIBUTES } from '../lib/experiments';
import { ROAST_LEVELS } from '../lib/scale';
import { formatTemp } from '../lib/units';

defineProps<{ results: TemplateResult[] }>();

const { temperatureUnit } = usePreferences();
// A temperature option in the viewer's unit, whatever unit its run was named in.
const optionLabel = (o: OptionTally, temperature: boolean) => (temperature && o.option.tempC !== undefined ? formatTemp(o.option.tempC, temperatureUnit.value) : o.label);
const split = ref<ResultSplit | ''>('');
const SPLITS: Array<{ key: ResultSplit | ''; label: string }> = [
  { key: '', label: 'All runs' },
  { key: 'roastLevel', label: 'Roast level' },
  { key: 'process', label: 'Process' },
  { key: 'brewerKind', label: 'Brewer kind' },
];
function valueName(key: ResultSplit, value: string | null): string {
  if (value === null) return key === 'brewerKind' ? 'No brewer' : `${key === 'roastLevel' ? 'Roast' : 'Process'} not set`;
  if (key === 'roastLevel') return ROAST_LEVELS[value as RoastLevel]?.label ?? value;
  if (key === 'brewerKind') return METHOD_KINDS[value as MethodKind]?.label ?? value;
  return value;
}
const slices = (r: TemplateResult): Array<ResultSlice & { title: string | null }> =>
  split.value ? r.by[split.value].map((s) => ({ ...s, title: valueName(split.value as ResultSplit, s.value) })) : [{ ...r, title: null }];
const fmt = (n: number | null) => (n === null ? '–' : n.toFixed(1).replace(/\.0$/, ''));
const runsText = (s: ResultSlice) => `${s.runs} ${s.runs === 1 ? 'run' : 'runs'}${s.noPreference ? `, ${s.noPreference} with no preference` : ''}`;
</script>

<template>
  <div class="stack">
    <div class="head">
      <h2>Results</h2>
      <label class="split">
        Split by
        <select v-model="split">
          <option v-for="s in SPLITS" :key="s.key" :value="s.key">{{ s.label }}</option>
        </select>
      </label>
    </div>
    <p class="muted small">From finished runs. Options that change the same thing by the same amount count together, whatever they were named.</p>
    <section v-for="r in results" :key="r.templateKey ?? r.templateId ?? r.name" class="card stack">
      <h3>{{ r.name }}</h3>
      <div v-for="s in slices(r)" :key="s.title ?? ''" class="stack slice">
        <p class="small"><strong v-if="s.title">{{ s.title }}: </strong>{{ runsText(s) }}</p>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Option</th>
                <th scope="col">Preferred</th>
                <th scope="col">Cups</th>
                <th scope="col">Rating</th>
                <th v-for="a in TASTE_ATTRIBUTES" :key="a.key" scope="col">{{ a.label }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="o in s.options" :key="JSON.stringify(o.option)">
                <th scope="row">{{ optionLabel(o, r.variable === 'temperature') }}</th>
                <td>{{ o.wins }} of {{ o.runs }}</td>
                <td>{{ o.cups }}</td>
                <td>{{ fmt(o.rating) }}</td>
                <td v-for="a in TASTE_ATTRIBUTES" :key="a.key">{{ fmt(o.attributes[a.key]) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}
h2,
h3,
p {
  margin: 0;
}
.split {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}
.table-wrap {
  overflow-x: auto;
}
table {
  border-collapse: collapse;
  width: 100%;
}
th,
td {
  padding: var(--space-1) var(--space-2);
  text-align: left;
  white-space: nowrap;
}
.small {
  font-size: 0.85rem;
}
</style>
