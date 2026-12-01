<script setup lang="ts">
// The workspace's own experiment template (docs/api/experiments.md §6d): add
// one, or edit one (route param). A recipe or water template names its
// options here; each run picks the recipes or water profiles.
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError, errorMessage } from '../api/client';
import { experimentTemplatesApi } from '../api/experiments';
import type { ExperimentVariable } from '../api/types';
import AppHeader from '../components/AppHeader.vue';
import DeleteSection from '../components/DeleteSection.vue';
import { usePreferences } from '../composables/usePreferences';
import { NUMBER_FIELDS, OPTION_KEYS, fieldOf, VARIABLE_LABELS, optionRows, parseOptionRows, picksPerRun, type OptionRow } from '../lib/experiments';
import { TEMPERATURE_LABELS } from '../lib/units';
import { useWorkspaceStore } from '../stores/workspace';

const props = defineProps<{ id?: string }>();
const workspaces = useWorkspaceStore();
const router = useRouter();
const { temperatureUnit } = usePreferences();
const back = { name: 'stats-experiments' };

const name = ref('');
const variable = ref<ExperimentVariable>('temperature');
const rows = ref<OptionRow[]>([blank(), blank()]);
const notes = ref('');
const saved = ref<{ name: string; archived: boolean } | null>(null);
const loading = ref(!!props.id);
const saving = ref(false);
const submitted = ref(false);
const error = ref('');

function blank(): OptionRow {
  return { label: '', field: '', value: '' };
}
// A new variable keeps the labels but not the values, which meant something else.
watch(variable, () => (rows.value = rows.value.map((r) => ({ ...blank(), label: r.label }))));

const parsed = computed(() => parseOptionRows(variable.value, rows.value, temperatureUnit.value, false));
const nameError = computed(() => (name.value.trim() ? '' : 'Give it a name'));
const valueLabel = computed(() =>
  variable.value === 'temperature' ? `Temperature (${TEMPERATURE_LABELS[temperatureUnit.value]})` : (NUMBER_FIELDS.find((f) => f.field === fieldOf(variable.value, blank()))?.label ?? ''),
);

onMounted(async () => {
  const ws = workspaces.current?.id;
  if (!ws || !props.id) return;
  try {
    const t = (await experimentTemplatesApi.list(ws)).templates.find((x) => x.id === props.id);
    if (!t) {
      error.value = 'This template no longer exists.';
      return;
    }
    saved.value = { name: t.name, archived: !!t.archivedAt };
    name.value = t.name;
    variable.value = t.variable;
    notes.value = t.notes ?? '';
    await nextTick(); // let the variable watch run before the rows go in
    rows.value = optionRows(t.variable, t.options, temperatureUnit.value);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
});

async function save(): Promise<void> {
  submitted.value = true;
  const ws = workspaces.current?.id;
  const options = parsed.value.options;
  if (!ws || !options || nameError.value) return;
  saving.value = true;
  error.value = '';
  const input = { name: name.value.trim(), variable: variable.value, options, notes: notes.value.trim() || null };
  try {
    if (props.id) await experimentTemplatesApi.update(ws, props.id, input);
    else await experimentTemplatesApi.create(ws, input);
    await router.push(back);
  } catch (err) {
    error.value = err instanceof ApiError && err.status === 409 ? 'A template with that name already exists.' : errorMessage(err);
  } finally {
    saving.value = false;
  }
}
const deleteUsage = () => experimentTemplatesApi.usage(workspaces.current?.id ?? '', props.id ?? '');
const deleteIt = () => experimentTemplatesApi.remove(workspaces.current?.id ?? '', props.id ?? '');
async function setArchived(archived: boolean): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws || !props.id) return;
  try {
    await experimentTemplatesApi.update(ws, props.id, { archived });
    await router.push(back);
  } catch (err) {
    error.value = errorMessage(err);
  }
}
</script>

<template>
  <AppHeader />
  <main class="page">
    <div class="page-header">
      <h1>{{ props.id ? 'Edit template' : 'New experiment template' }}</h1>
    </div>
    <p v-if="loading" class="muted" aria-live="polite">Loading…</p>
    <form v-else class="stack" novalidate @submit.prevent="save">
      <section class="card stack">
        <div class="field">
          <label for="tpl-name">Name<span class="req" aria-hidden="true">*</span></label>
          <input id="tpl-name" v-model="name" maxlength="100" aria-required="true" placeholder="e.g. Hot or not" :aria-invalid="submitted && !!nameError" />
          <span v-if="submitted && nameError" class="field-error">{{ nameError }}</span>
        </div>
        <div class="field">
          <label for="tpl-variable">What it tests<span class="req" aria-hidden="true">*</span></label>
          <select id="tpl-variable" v-model="variable" aria-required="true">
            <option v-for="(label, key) in VARIABLE_LABELS" :key="key" :value="key">{{ label }}</option>
          </select>
          <span v-if="variable === 'mixed'" class="hint">Each option changes one thing, not necessarily the same one</span>
          <span v-else-if="variable === 'grind'" class="hint">Steps of the grinder's usual adjustment from the base grind; negative is finer</span>
          <span v-else-if="picksPerRun(variable)" class="hint">Name the options here; each run picks the {{ variable === 'recipe' ? 'recipes' : 'water profiles' }}</span>
        </div>
      </section>

      <section class="card stack">
        <h2>Options</h2>
        <fieldset v-for="(row, i) in rows" :key="i" class="option">
          <legend>Option {{ OPTION_KEYS[i]!.toUpperCase() }}</legend>
          <div v-if="variable === 'mixed'" class="field">
            <label :for="`tpl-field-${i}`">Changes</label>
            <select :id="`tpl-field-${i}`" v-model="row.field">
              <option value="">Pick one</option>
              <option v-for="f in NUMBER_FIELDS" :key="f.field" :value="f.field">{{ f.field === 'tempC' ? `Temperature (${TEMPERATURE_LABELS[temperatureUnit]})` : f.label }}</option>
            </select>
          </div>
          <div v-if="!picksPerRun(variable)" class="field value">
            <label :for="`tpl-value-${i}`">{{ variable === 'mixed' ? 'To' : valueLabel }}</label>
            <input :id="`tpl-value-${i}`" v-model="row.value" :inputmode="variable === 'grind' || row.field === 'grindSteps' ? 'text' : 'decimal'" />
          </div>
          <div class="field">
            <label :for="`tpl-label-${i}`">Name</label>
            <input :id="`tpl-label-${i}`" v-model="row.label" maxlength="60" :placeholder="picksPerRun(variable) ? 'e.g. Long bloom' : 'Made from the value'" />
          </div>
          <span v-if="submitted && parsed.errors[i]" class="field-error">{{ parsed.errors[i] }}</span>
          <button v-if="rows.length > 2" type="button" class="btn-link" @click="rows.splice(i, 1)">Remove option {{ OPTION_KEYS[i]!.toUpperCase() }}</button>
        </fieldset>
        <button v-if="rows.length < OPTION_KEYS.length" type="button" class="btn btn-secondary add" @click="rows.push(blank())">Add an option</button>
      </section>

      <section class="card stack">
        <div class="field">
          <label for="tpl-notes">Notes</label>
          <textarea id="tpl-notes" v-model="notes" maxlength="500" rows="3" placeholder="e.g. Keep the grind and pours the same" />
        </div>
      </section>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <p v-else-if="submitted && (!parsed.options || nameError)" class="form-error" role="alert">Fix the highlighted fields to save.</p>
      <div class="buttons">
        <button v-if="props.id && saved" type="button" class="btn btn-secondary" @click="setArchived(!saved.archived)">{{ saved.archived ? 'Unarchive' : 'Archive' }}</button>
        <RouterLink class="btn btn-secondary" :to="back">Cancel</RouterLink>
        <button class="btn btn-primary" type="submit" :disabled="saving">{{ saving ? 'Saving…' : props.id ? 'Save template' : 'Add template' }}</button>
      </div>
    </form>
    <DeleteSection v-if="props.id && saved && workspaces.canEdit" kind="experimentTemplate" :name="saved.name" :archived="saved.archived" :load="deleteUsage" :remove="deleteIt" :back="back" />
  </main>
</template>

<style scoped>
p,
h2 {
  margin: 0;
}
.option {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: var(--space-2);
  display: grid;
  gap: var(--space-2);
}
.value {
  max-width: 14rem;
}
.add {
  align-self: flex-start;
}
.buttons {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  flex-wrap: wrap;
}
</style>
