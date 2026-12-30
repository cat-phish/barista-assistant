<script setup lang="ts">
// One experiment (docs/api/experiments.md §6d): brew each option (the brew
// page, /brew?experiment=&option=), taste and score the cups, see each
// option's results, and conclude with the one you preferred. Blind (side by
// side only): the cups show as numbers, in a fixed shuffled order, until
// every one is rated; then they're revealed.
import { computed, onMounted, ref } from 'vue';
import { errorMessage } from '../api/client';
import { brewLogsApi } from '../api/brews';
import { experimentsApi } from '../api/experiments';
import type { Experiment, ExperimentBrew, TasteAttribute } from '../api/types';
import AppHeader from '../components/AppHeader.vue';
import DeleteSection from '../components/DeleteSection.vue';
import RatingInput from '../components/RatingInput.vue';
import RatingStars from '../components/RatingStars.vue';
import TasteAttributesInput from '../components/TasteAttributesInput.vue';
import { usePreferences } from '../composables/usePreferences';
import { MODE_LABELS, TASTE_ATTRIBUTES, VARIABLE_LABELS, blindOrder, cupRatio, optionName, optionResults } from '../lib/experiments';
import { formatGrams, formatGrind, formatTime, formatWhen, localDateInput } from '../lib/format';
import { effectiveRoastAge } from '../lib/roastAge';
import { formatTemp } from '../lib/units';
import { useAuthStore } from '../stores/auth';
import { useWorkspaceStore } from '../stores/workspace';

const props = defineProps<{ id: string }>();
const auth = useAuthStore();
const workspaces = useWorkspaceStore();

const { temperatureUnit } = usePreferences();
const experiment = ref<Experiment | null>(null);
const variations = ref<Experiment[]>([]); // runs that vary this one
const brews = ref<ExperimentBrew[]>([]);
const loading = ref(true);
const error = ref('');

interface Cup {
  rating: number | null;
  attributes: Record<TasteAttribute, number | null>;
  counts: boolean;
  saving: boolean;
  saved: boolean;
  error: string;
}
const cups = ref<Record<string, Cup>>({});
const cupOf = (b: ExperimentBrew): Cup => ({
  rating: b.rating,
  attributes: { sweetness: b.sweetness, acidity: b.acidity, body: b.body, bitterness: b.bitterness, clarity: b.clarity },
  counts: b.experimentCountsAsBrew,
  saving: false,
  saved: false,
  error: '',
});

async function load(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  try {
    const [got, all] = await Promise.all([experimentsApi.get(ws, props.id), experimentsApi.list(ws, false)]);
    variations.value = all.experiments.filter((e) => e.variationOf?.id === props.id);
    experiment.value = got.experiment;
    brews.value = got.brews;
    cups.value = Object.fromEntries(got.brews.map((b) => [b.id, cupOf(b)]));
    preferred.value = got.experiment.preferredOption ?? '';
    note.value = got.experiment.note ?? '';
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}
onMounted(load);

// Only its person (or an owner) changes it; only its person brews for it.
const mine = computed(() => !!experiment.value && experiment.value.userId === auth.user?.id);
const canChange = computed(() => workspaces.canEdit && (mine.value || workspaces.current?.role === 'owner'));
const open = computed(() => experiment.value?.status === 'open');

const blind = computed(() => !!experiment.value?.blind && experiment.value.mode === 'sideBySide');
// Revealed once every cup is rated (or blind is off).
const revealed = computed(() => !blind.value || (brews.value.length > 0 && brews.value.every((b) => b.rating !== null)));
const ordered = computed(() => (blind.value && !revealed.value ? blindOrder(props.id, brews.value) : brews.value));
const optionOf = (b: ExperimentBrew) => experiment.value?.options.find((o) => o.key === b.experimentOption) ?? null;
function cupTitle(b: ExperimentBrew, i: number): string {
  if (!revealed.value) return `Cup ${i + 1}`;
  const o = optionOf(b);
  return o ? optionName(o) : 'Option removed';
}
const results = computed(() => (experiment.value && revealed.value ? optionResults(experiment.value.options, brews.value) : []));
const fmt = (n: number | null) => (n === null ? '–' : n.toFixed(1).replace(/\.0$/, ''));
const ratioText = (r: number | null) => (r === null ? '–' : `1:${formatGrams(Math.round(r * 10) / 10)}`);

// What every cup holds steady, in words: "93 °C · 1:16 · 15 g · grind 20 on C40 · Lake".
const held = computed(() => {
  const e = experiment.value;
  if (!e) return '';
  const b = e.baseline;
  return [
    b.tempC !== null ? formatTemp(b.tempC, temperatureUnit.value) : '',
    b.ratio !== null ? ratioText(b.ratio) : '',
    b.doseGrams !== null ? `${formatGrams(b.doseGrams)} g` : '',
    b.grindSetting !== null ? `grind ${formatGrind(b.grindSetting, e.grinder)}${e.grinder ? ` on ${e.grinder.name}` : ''}` : e.grinder ? e.grinder.name : '',
    b.waterProfile?.name ?? '',
    e.recipe ? `base recipe ${e.recipe.name}` : '',
  ].filter(Boolean).join(' · ');
});
// What a cup was actually brewed at.
// shortcut: days off roast ignore freezer time (the run has only the roast date); load the bean's freezes if that matters.
function brewedAt(b: ExperimentBrew): string {
  const roast = experiment.value?.bean?.roastDate;
  const days = roast ? effectiveRoastAge(roast, [], localDateInput(new Date(b.timestamp))).ageDays : null;
  return [
    b.actualTempC !== null ? formatTemp(b.actualTempC, temperatureUnit.value) : '',
    cupRatio(b) !== null ? ratioText(cupRatio(b)) : '',
    `${formatGrams(b.actualDoseGrams)} g`,
    b.actualGrindSetting !== null ? `grind ${formatGrind(b.actualGrindSetting, b.grinder)}` : '',
    formatTime(b.actualTimeSec),
    b.tdsPercent !== null ? `TDS ${b.tdsPercent}%` : '',
    days !== null ? `${days} days off roast` : '',
  ].filter(Boolean).join(' · ');
}
const brewsOf = (key: string) => brews.value.filter((b) => b.experimentOption === key).length;

async function saveCup(b: ExperimentBrew): Promise<void> {
  const ws = workspaces.current?.id;
  const cup = cups.value[b.id];
  if (!ws || !cup) return;
  cup.saving = true;
  cup.error = '';
  try {
    const { brewLog } = await brewLogsApi.update(ws, b.id, { rating: cup.rating, ...cup.attributes, experimentCountsAsBrew: cup.counts });
    Object.assign(b, {
      rating: brewLog.rating,
      sweetness: brewLog.sweetness,
      acidity: brewLog.acidity,
      body: brewLog.body,
      bitterness: brewLog.bitterness,
      clarity: brewLog.clarity,
      experimentCountsAsBrew: brewLog.experimentCountsAsBrew,
    });
    cup.saved = true;
  } catch (err) {
    cup.error = errorMessage(err);
  } finally {
    cup.saving = false;
  }
}

// Concluding: the option preferred, or none, and a note.
const preferred = ref('');
const note = ref('');
const changing = ref(false);
const changeError = ref('');
async function change(input: Parameters<typeof experimentsApi.update>[2]): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  changing.value = true;
  changeError.value = '';
  try {
    experiment.value = (await experimentsApi.update(ws, props.id, input)).experiment;
  } catch (err) {
    changeError.value = errorMessage(err);
  } finally {
    changing.value = false;
  }
}
const conclude = () => change({ status: 'concluded', preferredOption: preferred.value || null, note: note.value.trim() || null });
const saveNote = () => change({ preferredOption: preferred.value || null, note: note.value.trim() || null });

const deleteUsage = () => experimentsApi.usage(workspaces.current?.id ?? '', props.id);
const deleteIt = () => experimentsApi.remove(workspaces.current?.id ?? '', props.id);
</script>

<template>
  <AppHeader />
  <main class="page">
    <p v-if="loading" class="muted" aria-live="polite">Loading…</p>
    <p v-else-if="error" class="form-error" role="alert">{{ error }}</p>
    <template v-else-if="experiment">
      <div class="page-header">
        <h1>{{ experiment.name }}</h1>
      </div>
      <section class="card stack">
        <p>
          {{ VARIABLE_LABELS[experiment.variable] }} ·
          {{ experiment.bean ? `${experiment.bean.roasterName} ${experiment.bean.beanName}` : 'Bean deleted' }}{{ experiment.brewer ? ` · ${experiment.brewer.name}` : '' }}{{ experiment.recipe ? ` · ${experiment.recipe.name}` : '' }}
        </p>
        <p v-if="held" class="small">Held steady: {{ held }}</p>
        <p v-if="experiment.variationOf" class="muted small">
          Variation of <RouterLink :to="{ name: 'experiment', params: { id: experiment.variationOf.id } }">{{ experiment.variationOf.name }}</RouterLink>
        </p>
        <p v-if="variations.length" class="muted small">
          Varied in
          <template v-for="(v, i) in variations" :key="v.id"><template v-if="i">, </template><RouterLink :to="{ name: 'experiment', params: { id: v.id } }">{{ v.name }}</RouterLink></template>
        </p>
        <p class="muted small">
          {{ MODE_LABELS[experiment.mode] }}{{ blind ? ', blind' : '' }} ·
          {{ experiment.status === 'open' ? 'Running' : experiment.status === 'concluded' ? 'Finished' : 'Abandoned' }}
        </p>
        <p class="muted small">Its cups stay out of Insights and the AI's history unless you tick "Count as a normal brew". Recaps count them as experiments.</p>
      </section>

      <section class="card stack">
        <h2>Options</h2>
        <ul class="options">
          <li v-for="o in experiment.options" :key="o.key">
            <span>{{ revealed ? optionName(o) : `Option ${o.key.toUpperCase()}` }}<span class="muted small"> · {{ brewsOf(o.key) }} {{ brewsOf(o.key) === 1 ? 'cup' : 'cups' }}</span></span>
            <RouterLink v-if="mine && open && workspaces.canEdit" class="btn btn-secondary" :to="{ name: 'brew', query: { experiment: experiment.id, option: o.key } }">Brew {{ o.key.toUpperCase() }}</RouterLink>
          </li>
        </ul>
        <p v-if="mine && open && experiment.mode === 'sideBySide'" class="muted small">Brew every option, then taste them together below.</p>
      </section>

      <section v-if="brews.length" class="card stack">
        <h2>{{ revealed ? 'Cups' : 'Taste blind' }}</h2>
        <p v-if="!revealed" class="muted small">Rate every cup to see which was which.</p>
        <article v-for="(b, i) in ordered" :key="b.id" class="cup stack">
          <div class="cup-head">
            <strong>{{ cupTitle(b, i) }}</strong>
            <span class="muted small">{{ formatWhen(b.timestamp) }}</span>
            <RouterLink v-if="revealed" class="btn-link small" :to="{ name: 'journal-entry', params: { id: b.id } }">Open brew</RouterLink>
          </div>
          <p v-if="revealed" class="muted small">Brewed at {{ brewedAt(b) }}</p>
          <template v-if="canChange && cups[b.id]">
            <RatingInput v-model="cups[b.id]!.rating" :name="`cup-rating-${b.id}`" />
            <TasteAttributesInput v-model="cups[b.id]!.attributes" :name="`cup-${b.id}`" />
            <label class="checkbox">
              <input v-model="cups[b.id]!.counts" type="checkbox" />
              Count as a normal brew
            </label>
            <div class="cup-save">
              <button type="button" class="btn btn-secondary" :disabled="cups[b.id]!.saving" @click="saveCup(b)">{{ cups[b.id]!.saving ? 'Saving…' : 'Save cup' }}</button>
              <span v-if="cups[b.id]!.saved" class="muted small" aria-live="polite">Saved</span>
            </div>
            <p v-if="cups[b.id]!.error" class="form-error" role="alert">{{ cups[b.id]!.error }}</p>
          </template>
          <template v-else>
            <RatingStars :rating="b.rating" />
            <p class="small">
              <template v-for="a in TASTE_ATTRIBUTES" :key="a.key"><span v-if="b[a.key] !== null">{{ a.label }} {{ b[a.key] }} · </span></template>
              {{ b.experimentCountsAsBrew ? 'Counts as a normal brew' : 'Experiment only' }}
            </p>
          </template>
          <p v-if="b.tastingNotes && revealed" class="muted small">{{ b.tastingNotes }}</p>
        </article>
      </section>

      <section v-if="results.length && brews.length" class="card stack">
        <h2>Results</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Option</th>
                <th scope="col">Cups</th>
                <th scope="col">Rating</th>
                <th v-for="a in TASTE_ATTRIBUTES" :key="a.key" scope="col">{{ a.label }}</th>
                <th scope="col">Temp</th>
                <th scope="col">Ratio</th>
                <th scope="col">Time</th>
                <th scope="col">TDS %</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in results" :key="r.option.key">
                <th scope="row">{{ optionName(r.option) }}</th>
                <td>{{ r.brews }}</td>
                <td>{{ fmt(r.rating) }}</td>
                <td v-for="a in TASTE_ATTRIBUTES" :key="a.key">{{ fmt(r.attributes[a.key]) }}</td>
                <td>{{ r.tempC === null ? '–' : formatTemp(r.tempC, temperatureUnit) }}</td>
                <td>{{ ratioText(r.ratio) }}</td>
                <td>{{ r.timeSec === null ? '–' : formatTime(Math.round(r.timeSec)) }}</td>
                <td>{{ r.tds === null ? '–' : r.tds.toFixed(2) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card stack">
        <h2>{{ experiment.status === 'concluded' ? 'Conclusion' : 'Conclude' }}</h2>
        <template v-if="canChange && revealed">
          <div class="field">
            <label for="exp-preferred">Which did you prefer?</label>
            <select id="exp-preferred" v-model="preferred">
              <option value="">No preference</option>
              <option v-for="o in experiment.options" :key="o.key" :value="o.key">{{ optionName(o) }}</option>
            </select>
          </div>
          <div class="field">
            <label for="exp-note">Note</label>
            <textarea id="exp-note" v-model="note" maxlength="5000" rows="3" placeholder="e.g. 93 was sweeter, 88 cleaner" />
          </div>
          <div class="buttons">
            <template v-if="open">
              <button type="button" class="btn btn-secondary" :disabled="changing" @click="change({ status: 'abandoned' })">Abandon</button>
              <button type="button" class="btn btn-primary" :disabled="changing" @click="conclude">Conclude</button>
            </template>
            <template v-else>
              <RouterLink v-if="workspaces.canEdit" class="btn btn-secondary" :to="{ name: 'experiment-new', query: { from: experiment.id } }">Make a variation</RouterLink>
              <button type="button" class="btn btn-secondary" :disabled="changing" @click="change({ status: 'open' })">Reopen</button>
              <button v-if="experiment.status === 'concluded'" type="button" class="btn btn-primary" :disabled="changing" @click="saveNote">Save</button>
            </template>
          </div>
        </template>
        <template v-else>
          <p v-if="experiment.status === 'concluded'">
            {{ experiment.preferredOption ? `Preferred ${optionName(experiment.options.find((o) => o.key === experiment!.preferredOption) ?? { key: experiment.preferredOption, label: '' })}` : 'No preference' }}
          </p>
          <p v-else-if="!revealed" class="muted small">Rate every cup first.</p>
          <p v-else class="muted small">Not concluded yet.</p>
          <p v-if="experiment.note" class="muted">{{ experiment.note }}</p>
          <button v-if="canChange && open" type="button" class="btn btn-secondary abandon" :disabled="changing" @click="change({ status: 'abandoned' })">Abandon</button>
          <RouterLink v-else-if="workspaces.canEdit && !open" class="btn btn-secondary abandon" :to="{ name: 'experiment-new', query: { from: experiment.id } }">Make a variation</RouterLink>
        </template>
        <p v-if="changeError" class="form-error" role="alert">{{ changeError }}</p>
      </section>

      <DeleteSection v-if="canChange" kind="experiment" :name="experiment.name" :load="deleteUsage" :remove="deleteIt" :back="{ name: 'stats-experiments' }" archived />
    </template>
  </main>
</template>

<style scoped>
p,
h2 {
  margin: 0;
}
.options {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}
.options li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
}
.cup {
  border-top: 1px solid var(--border);
  padding-top: var(--space-2);
}
.cup-head {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  align-items: baseline;
}
.cup-save,
.buttons {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}
.buttons {
  justify-content: flex-end;
  flex-wrap: wrap;
}
.abandon {
  align-self: flex-start;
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
