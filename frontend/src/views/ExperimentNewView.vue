<script setup lang="ts">
// Start an experiment (docs/api/experiments.md §6d): a template, its options
// (values can be changed; recipe and water options pick theirs), the bean,
// base recipe or brewer, what every cup holds steady (the baseline), and how
// it's tasted. ?template=<built-in key> or ?templateId=<the workspace's>
// picks the template; ?from=<experiment> starts a variation of that run,
// filled in from it, to change what differs.
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { errorMessage } from '../api/client';
import { beansApi } from '../api/beans';
import { brewersApi } from '../api/brewers';
import { experimentsApi, experimentTemplatesApi } from '../api/experiments';
import { grindersApi } from '../api/grinders';
import { recipesApi } from '../api/recipes';
import type { Bean, Brewer, BuiltInTemplate, Experiment, ExperimentMode, ExperimentOption, ExperimentTemplate, ExperimentVariable, Grinder, Recipe, WaterProfile } from '../api/types';
import { waterProfilesApi } from '../api/waterProfiles';
import AppHeader from '../components/AppHeader.vue';
import GrindInput from '../components/GrindInput.vue';
import { usePreferences } from '../composables/usePreferences';
import { beanLabel } from '../lib/beans';
import { grindKeeper } from '../lib/dialForm';
import { EVIDENCE_LABELS, MODE_LABELS, NUMBER_FIELDS, OPTION_KEYS, VARIABLE_LABELS, emptyBaseline, fieldOf, needsGrind, optionRows, parseBaseline, parseOptionRows, variedBaseline, type BaselineForm, type OptionRow } from '../lib/experiments';
import { formatGrams, formatGrind } from '../lib/format';
import { TEMPERATURE_LABELS, tempText } from '../lib/units';
import { useWorkspaceStore } from '../stores/workspace';

const route = useRoute();
const router = useRouter();
const workspaces = useWorkspaceStore();
const { temperatureUnit } = usePreferences();

const builtIn = ref<BuiltInTemplate[]>([]);
const own = ref<ExperimentTemplate[]>([]);
const beans = ref<Bean[]>([]);
const recipes = ref<Recipe[]>([]);
const brewers = ref<Brewer[]>([]);
const waters = ref<WaterProfile[]>([]);
const grinders = ref<Grinder[]>([]);
const from = ref<Experiment | null>(null); // the run a variation varies
const loading = ref(true);
const saving = ref(false);
const submitted = ref(false);
const error = ref('');

// "b:<key>" for a built-in, "w:<id>" for the workspace's own.
const pick = ref('');
const rows = ref<OptionRow[]>([]);
const beanId = ref('');
const recipeId = ref('');
const brewerId = ref('');
const mode = ref<ExperimentMode>('sideBySide');
const blind = ref(false);
const baseline = ref<BaselineForm>(emptyBaseline());
let filling = false; // a variation's own values go in as they are, not the recipe's

interface Picked {
  variable: ExperimentVariable;
  options: ExperimentOption[];
  modes: readonly ExperimentMode[];
  builtIn: BuiltInTemplate | null;
  notes: string | null;
  source: { templateKey: string } | { templateId: string } | { variationOfId: string };
}
const template = computed((): Picked | null => {
  const f = from.value;
  if (f) {
    const builtIn = builtIn_(f.templateKey);
    return { variable: f.variable, options: f.options, modes: builtIn?.modes ?? ['sideBySide', 'spread'], builtIn, notes: null, source: { variationOfId: f.id } };
  }
  const [kind, id] = [pick.value.slice(0, 1), pick.value.slice(2)];
  if (kind === 'b') {
    const t = builtIn_(id);
    return t ? { variable: t.variable, options: t.options, modes: t.modes, builtIn: t, notes: null, source: { templateKey: t.key } } : null;
  }
  const t = own.value.find((x) => x.id === id);
  return t ? { variable: t.variable, options: t.options, modes: ['sideBySide', 'spread'], builtIn: null, notes: t.notes, source: { templateId: t.id } } : null;
});
function builtIn_(key: string | null): BuiltInTemplate | null {
  return builtIn.value.find((x) => x.key === key) ?? null;
}
watch(template, async (t) => {
  if (!t || filling) return;
  await nextTick();
  rows.value = optionRows(t.variable, t.options, temperatureUnit.value);
  if (!t.modes.includes(mode.value)) mode.value = t.modes[0]!;
});
watch(mode, (m) => m === 'spread' && (blind.value = false));
// A base recipe sets the brewer, and its targets fill the baseline.
watch(recipeId, (id) => {
  const r = recipes.value.find((x) => x.id === id);
  if (!r) return;
  brewerId.value = r.brewer.id;
  if (filling) return;
  const out = r.targetWaterGrams ?? r.expectedYieldGrams;
  baseline.value = {
    ...baseline.value,
    temp: r.targetTempC !== null ? tempText(r.targetTempC, temperatureUnit.value) : baseline.value.temp,
    ratio: out !== null && r.targetDoseGrams > 0 ? formatGrams(Math.round((out / r.targetDoseGrams) * 10) / 10) : baseline.value.ratio,
    dose: formatGrams(r.targetDoseGrams),
    grinderId: baseline.value.grinderId || (r.defaultGrinderId && activeGrinders.value.some((g) => g.id === r.defaultGrinderId) ? r.defaultGrinderId : ''),
  };
});
const grinderById = (id: string) => grinders.value.find((g) => g.id === id) ?? null;
const grinder = computed(() => grinderById(baseline.value.grinderId));
// Sync: before the last setting, or a variation's own, goes in the box.
const keepGrind = grindKeeper(grinderById);
watch(
  () => baseline.value.grinderId,
  (now, was) => {
    baseline.value.grind = keepGrind(was, now, baseline.value.grind);
  },
  { flush: 'sync' },
);
// The base grind: the last one brewed with this grinder and recipe (experiment cups aside).
let lastSettingSeq = 0;
watch([() => baseline.value.grinderId, recipeId], async ([grinderId, recipe]) => {
  const seq = ++lastSettingSeq;
  const ws = workspaces.current?.id;
  if (filling || !ws || !grinderId || !recipe) return;
  try {
    const last = (await grindersApi.lastSetting(ws, grinderId, recipe)).lastSetting;
    if (seq === lastSettingSeq && last && baseline.value.grinderId === grinderId && recipeId.value === recipe) baseline.value.grind = formatGrind(last.grindSetting, grinder.value);
  } catch {
    // a convenience; the grind can be typed
  }
});
const activeGrinders = computed(() => grinders.value.filter((g) => !g.archivedAt || g.id === baseline.value.grinderId));

const activeBeans = computed(() => beans.value.filter((b) => !b.archivedAt));
const activeRecipes = computed(() => recipes.value.filter((r) => !r.archivedAt));
const activeBrewers = computed(() => brewers.value.filter((b) => !b.archivedAt));
const activeWaters = computed(() => waters.value.filter((w) => !w.archivedAt));
const nameOf = (id: string) => recipes.value.find((r) => r.id === id)?.name ?? waters.value.find((w) => w.id === id)?.name ?? null;
const parsed = computed(() => (template.value ? parseOptionRows(template.value.variable, rows.value, temperatureUnit.value, true, nameOf) : null));
const varied = computed(() => (template.value ? variedBaseline(template.value.variable, rows.value) : new Set<keyof BaselineForm>()));
const grindNeeded = computed(() => !!template.value && needsGrind(template.value.variable, rows.value));
const parsedBaseline = computed(() => parseBaseline(baseline.value, temperatureUnit.value, varied.value, grindNeeded.value, grinder.value));
const beanError = computed(() => (beanId.value ? '' : 'Pick the coffee'));
const fieldLabel = (row: OptionRow) => {
  const f = template.value ? fieldOf(template.value.variable, row) : '';
  if (f === 'tempC') return `Temperature (${TEMPERATURE_LABELS[temperatureUnit.value]})`;
  return NUMBER_FIELDS.find((x) => x.field === f)?.label ?? '';
};

onMounted(async () => {
  const ws = workspaces.current?.id;
  if (!ws) return;
  try {
    const [t, b, r, br, w, g] = await Promise.all([experimentTemplatesApi.list(ws), beansApi.list(ws), recipesApi.list(ws), brewersApi.list(ws), waterProfilesApi.list(ws), grindersApi.list(ws)]);
    grinders.value = g.grinders;
    builtIn.value = t.builtIn;
    own.value = t.templates.filter((x) => !x.archivedAt);
    beans.value = b.beans;
    recipes.value = r.recipes;
    brewers.value = br.brewers;
    waters.value = w.waterProfiles;
    const q = route.query;
    if (typeof q.from === 'string') {
      await fillFrom((await experimentsApi.get(ws, q.from)).experiment);
      return;
    }
    pick.value = typeof q.templateId === 'string' ? `w:${q.templateId}` : `b:${typeof q.template === 'string' ? q.template : (builtIn.value[0]?.key ?? '')}`;
    // From a chat experiment card (docs/api/chat.md §12): option A your recipe
    // (also the base), B the new one.
    const pair = [q.recipeA, q.recipeB].map((x) => (typeof x === 'string' ? x : ''));
    if (pair.some(Boolean) && template.value) {
      filling = true;
      rows.value = optionRows(template.value.variable, template.value.options, temperatureUnit.value).map((r, i) => (pair[i] ? { ...r, value: pair[i]! } : r));
      await nextTick();
      filling = false;
      if (pair[0]) recipeId.value = pair[0];
    }
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
});

// A variation starts as a copy of the run: its options, coffee, recipe,
// grinder, baseline and tasting; the person changes what differs.
async function fillFrom(e: Experiment): Promise<void> {
  filling = true;
  from.value = e;
  rows.value = optionRows(e.variable, e.options, temperatureUnit.value);
  beanId.value = e.bean && activeBeans.value.some((b) => b.id === e.bean!.id) ? e.bean.id : '';
  recipeId.value = e.recipe?.id ?? '';
  brewerId.value = e.brewer?.id ?? '';
  mode.value = e.mode;
  blind.value = e.blind;
  const b = e.baseline;
  // Assigned in order: the grinder, then its setting (see keepGrind).
  Object.assign(baseline.value, {
    temp: b.tempC !== null ? tempText(b.tempC, temperatureUnit.value) : '',
    ratio: b.ratio !== null ? formatGrams(b.ratio) : '',
    dose: b.doseGrams !== null ? formatGrams(b.doseGrams) : '',
    grinderId: e.grinder?.id ?? '',
    grind: b.grindSetting !== null ? formatGrind(b.grindSetting, e.grinder) : '',
    waterProfileId: b.waterProfile?.id ?? '',
  } satisfies BaselineForm);
  await nextTick();
  filling = false;
}

async function start(): Promise<void> {
  submitted.value = true;
  const ws = workspaces.current?.id;
  const t = template.value;
  const options = parsed.value?.options;
  const held = parsedBaseline.value.values;
  if (!ws || !t || !options || !held || beanError.value) return;
  saving.value = true;
  error.value = '';
  try {
    const { experiment } = await experimentsApi.create(ws, {
      ...t.source,
      options,
      ...held,
      beanId: beanId.value,
      recipeId: recipeId.value || null,
      ...(brewerId.value ? { brewerId: brewerId.value } : {}),
      mode: mode.value,
      blind: mode.value === 'sideBySide' && blind.value,
    });
    await router.replace({ name: 'experiment', params: { id: experiment.id } });
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppHeader />
  <main class="page">
    <div class="page-header">
      <h1>{{ from ? 'Start a variation' : 'Start an experiment' }}</h1>
    </div>
    <p v-if="loading" class="muted" aria-live="polite">Loading…</p>
    <form v-else class="stack" novalidate @submit.prevent="start">
      <section v-if="from" class="card stack">
        <p>
          A variation of <RouterLink :to="{ name: 'experiment', params: { id: from.id } }">{{ from.name }}</RouterLink> ({{ VARIABLE_LABELS[from.variable] }}), filled in
          from it. Change what should differ, like the temperature it's held at.
        </p>
      </section>
      <section v-else class="card stack">
        <div class="field">
          <label for="exp-template">What to test<span class="req" aria-hidden="true">*</span></label>
          <select id="exp-template" v-model="pick" aria-required="true">
            <optgroup label="From the research">
              <option v-for="t in builtIn" :key="t.key" :value="`b:${t.key}`">{{ t.name }}</option>
            </optgroup>
            <optgroup v-if="own.length" label="Your templates">
              <option v-for="t in own" :key="t.id" :value="`w:${t.id}`">{{ t.name }}</option>
            </optgroup>
          </select>
        </div>
        <template v-if="template?.builtIn">
          <p class="small"><span class="badge">{{ EVIDENCE_LABELS[template.builtIn.evidence] }}</span> {{ template.builtIn.expect }}</p>
          <p class="muted small">Keep the same: {{ template.builtIn.hold }}</p>
        </template>
        <p v-else-if="template?.notes" class="muted small">{{ template.notes }}</p>
      </section>

      <section v-if="template" class="card stack">
        <h2>Options · {{ VARIABLE_LABELS[template.variable] }}</h2>
        <fieldset v-for="(row, i) in rows" :key="i" class="option">
          <legend>Option {{ OPTION_KEYS[i]!.toUpperCase() }}</legend>
          <div v-if="fieldOf(template.variable, row) === 'recipeId'" class="field">
            <label :for="`exp-value-${i}`">Recipe<span class="req" aria-hidden="true">*</span></label>
            <select :id="`exp-value-${i}`" v-model="row.value" aria-required="true">
              <option value="">Pick one</option>
              <option v-for="r in activeRecipes" :key="r.id" :value="r.id">{{ r.name }} ({{ r.brewer.name }})</option>
            </select>
          </div>
          <div v-else-if="fieldOf(template.variable, row) === 'waterProfileId'" class="field">
            <label :for="`exp-value-${i}`">Water profile<span class="req" aria-hidden="true">*</span></label>
            <select :id="`exp-value-${i}`" v-model="row.value" aria-required="true">
              <option value="">Pick one</option>
              <option v-for="w in activeWaters" :key="w.id" :value="w.id">{{ w.name }}</option>
            </select>
          </div>
          <div v-else class="field value">
            <label :for="`exp-value-${i}`">{{ fieldLabel(row) }}<span class="req" aria-hidden="true">*</span></label>
            <input :id="`exp-value-${i}`" v-model="row.value" aria-required="true" :inputmode="fieldOf(template.variable, row) === 'grindSteps' ? 'text' : 'decimal'" @input="row.label = ''" />
          </div>
          <span class="muted small">{{ row.label || 'Named from the value' }}</span>
          <span v-if="submitted && parsed?.errors[i]" class="field-error">{{ parsed.errors[i] }}</span>
        </fieldset>
        <p v-if="template.variable === 'recipe'" class="muted small">Each cup brews its option's recipe; the base recipe below is only for reference.</p>
      </section>

      <section class="card stack">
        <div class="field">
          <label for="exp-bean">Coffee<span class="req" aria-hidden="true">*</span></label>
          <select id="exp-bean" v-model="beanId" aria-required="true" :aria-invalid="submitted && !!beanError">
            <option value="">Pick one</option>
            <option v-for="b in activeBeans" :key="b.id" :value="b.id">{{ beanLabel(b) }}</option>
          </select>
          <span v-if="submitted && beanError" class="field-error">{{ beanError }}</span>
        </div>
        <div class="field">
          <label for="exp-recipe">Base recipe</label>
          <select id="exp-recipe" v-model="recipeId">
            <option value="">None</option>
            <option v-for="r in activeRecipes" :key="r.id" :value="r.id">{{ r.name }} ({{ r.brewer.name }})</option>
          </select>
          <span class="hint">What each cup starts from; the option changes only its own part</span>
        </div>
        <div v-if="!recipeId" class="field">
          <label for="exp-brewer">Brewer</label>
          <select id="exp-brewer" v-model="brewerId">
            <option value="">Any</option>
            <option v-for="b in activeBrewers" :key="b.id" :value="b.id">{{ b.name }}</option>
          </select>
        </div>
      </section>

      <section v-if="template" class="card stack">
        <h2>Held steady</h2>
        <p class="muted small">What every cup is brewed at, apart from the option. Recorded so a variation can change one of them later.</p>
        <div class="held">
          <div v-if="!varied.has('temp')" class="field">
            <label for="base-temp">Temperature ({{ TEMPERATURE_LABELS[temperatureUnit] }})</label>
            <input id="base-temp" v-model="baseline.temp" inputmode="decimal" :aria-invalid="submitted && !!parsedBaseline.errors.temp" />
            <span v-if="submitted && parsedBaseline.errors.temp" class="field-error">{{ parsedBaseline.errors.temp }}</span>
          </div>
          <div v-if="!varied.has('ratio')" class="field">
            <label for="base-ratio">Ratio (1:x)</label>
            <input id="base-ratio" v-model="baseline.ratio" inputmode="decimal" :aria-invalid="submitted && !!parsedBaseline.errors.ratio" />
            <span v-if="submitted && parsedBaseline.errors.ratio" class="field-error">{{ parsedBaseline.errors.ratio }}</span>
          </div>
          <div v-if="!varied.has('dose')" class="field">
            <label for="base-dose">Dose (g)</label>
            <input id="base-dose" v-model="baseline.dose" inputmode="decimal" :aria-invalid="submitted && !!parsedBaseline.errors.dose" />
            <span v-if="submitted && parsedBaseline.errors.dose" class="field-error">{{ parsedBaseline.errors.dose }}</span>
          </div>
        </div>
        <div class="held">
          <div class="field">
            <label for="base-grinder">Grinder<span v-if="grindNeeded" class="req" aria-hidden="true">*</span></label>
            <select id="base-grinder" v-model="baseline.grinderId" :aria-required="grindNeeded" :aria-invalid="submitted && !!parsedBaseline.errors.grinderId">
              <option value="">{{ grindNeeded ? 'Pick one' : 'Not recorded' }}</option>
              <option v-for="g in activeGrinders" :key="g.id" :value="g.id">{{ g.name }}</option>
            </select>
            <span v-if="submitted && parsedBaseline.errors.grinderId" class="field-error">{{ parsedBaseline.errors.grinderId }}</span>
          </div>
          <div class="field">
            <label for="base-grind">{{ grindNeeded ? 'Base grind' : 'Grind' }}<span v-if="grindNeeded" class="req" aria-hidden="true">*</span></label>
            <GrindInput id="base-grind" v-model="baseline.grind" :dial="grinder" :error="submitted ? parsedBaseline.errors.grind : ''" :required="grindNeeded" placeholder="" />
            <span v-if="grindNeeded && !(submitted && parsedBaseline.errors.grind)" class="hint">The steps move from here</span>
          </div>
          <div v-if="!varied.has('waterProfileId')" class="field">
            <label for="base-water">Water profile</label>
            <select id="base-water" v-model="baseline.waterProfileId">
              <option value="">Not recorded</option>
              <option v-for="w in activeWaters" :key="w.id" :value="w.id">{{ w.name }}</option>
            </select>
          </div>
        </div>
      </section>

      <section v-if="template" class="card stack">
        <fieldset class="modes">
          <legend>How you'll taste</legend>
          <label v-for="m in template.modes" :key="m" class="radio">
            <input v-model="mode" type="radio" :value="m" />
            {{ MODE_LABELS[m] }}
            <span class="muted small">{{ m === 'sideBySide' ? 'Brew every option in one sitting and taste them together' : 'One option per brew, over several days' }}</span>
          </label>
        </fieldset>
        <label v-if="mode === 'sideBySide'" class="checkbox">
          <input v-model="blind" type="checkbox" />
          Taste blind: the cups show as numbers until each is rated
        </label>
      </section>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <p v-else-if="submitted && (!parsed?.options || !parsedBaseline.values || beanError)" class="form-error" role="alert">Fix the highlighted fields to start.</p>
      <div class="buttons">
        <RouterLink class="btn btn-secondary" :to="{ name: 'stats-experiments' }">Cancel</RouterLink>
        <button class="btn btn-primary" type="submit" :disabled="saving || !template">{{ saving ? 'Starting…' : 'Start' }}</button>
      </div>
    </form>
  </main>
</template>

<style scoped>
p,
h2 {
  margin: 0;
}
.option,
.modes {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: var(--space-2);
  display: grid;
  gap: var(--space-2);
}
.radio {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  align-items: baseline;
}
.value {
  max-width: 14rem;
}
.held {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 10rem), 1fr));
  gap: var(--space-2);
}
.small {
  font-size: 0.85rem;
}
.buttons {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
