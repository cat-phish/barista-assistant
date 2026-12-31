<script setup lang="ts">
// "Suggest parameters" on brew setup (docs/api/analysis.md §8b): what to ask
// with, and the answer. BrewView holds the form and the answer, which outlive
// setup, and fills the brew in. Without a model, only the bean's history.
import { computed, ref, watch } from 'vue';
import { suggestionsApi } from '../api/brews';
import { errorMessage } from '../api/client';
import {
  type AlternativeKind,
  type Bean,
  type Grinder,
  MAX_SUGGEST_BREWS,
  type Recipe,
  SUGGEST_ALTERNATIVES,
  type SuggestedAlternative,
  type SuggestionBatch,
  type SuggestionRequest,
  type SuggestSource,
} from '../api/types';
import { workspacesApi } from '../api/workspaces';
import { useAiAvailable } from '../composables/useAiAvailable';
import type { useParameterSuggestion } from '../composables/useParameterSuggestion';
import { usePreferences } from '../composables/usePreferences';
import { formatGrind } from '../lib/format';
import { ratioText as formatRatio } from '../lib/scale';
import {
  ALTERNATIVE_LABELS,
  BEAN_FILTER_LABELS,
  CONFIDENCE_LABELS,
  filtersSummary,
  filtersToSource,
  findingTitles,
  matchesSummary,
  METHOD_FILTER_LABELS,
  type RouteValues,
  SUGGEST_SOURCE_LABELS,
  type StartingParameters,
  type SuggestFilters,
  sourceNeeds,
  suggestionFitsGrinder,
} from '../lib/suggest';
import { formatTemp } from '../lib/units';
import { useAuthStore } from '../stores/auth';
import { useWorkspaceStore } from '../stores/workspace';
import AiNoteField from './AiNoteField.vue';
import AiRequestDialog from './AiRequestDialog.vue';
import FeedbackDialog, { type FeedbackPart } from './FeedbackDialog.vue';
import FilterBar from './FilterBar.vue';
import SuggestHistory from './SuggestHistory.vue';

export interface SuggestForm {
  // Which earlier brews to send, as filters like Repeat a brew's: none is best
  // match, falling back across recipes, brewers and similar beans.
  filters: SuggestFilters;
  // Only mine (on by default, outside the filters, which Clear leaves alone):
  // your own brews in the history and what's sent; off for a shop's shared history.
  onlyMine: boolean;
  max: number; // up to this many brews
  alternatives: AlternativeKind[]; // what else to suggest
  note: string; // a one-off note for the AI, this time only (docs/api/auth.md §1c)
}

// Its fields are changed in place, as in BrewFields.
const form = defineModel<SuggestForm>({ required: true });
const props = defineProps<{
  suggester: ReturnType<typeof useParameterSuggestion>;
  suggestion: StartingParameters | null; // the suggester's, ready to use
  usedRoute: number | null; // the route filled in
  ratioKept: string; // what the suggested ratio kept ("300 g of water")
  bean: Bean | null;
  recipe: Recipe | null;
  brewerId: string; // '' = none
  grinders: Grinder[];
  grinderId: string; // '' = none
  batch: SuggestionBatch; // as planned
  canSwitchTo: (a: SuggestedAlternative) => boolean;
  // Easy mode shows this in two: the main pick on setup, what it asks with
  // under More options. Left out: all in one card.
  part?: 'main' | 'more';
}>();
const emit = defineEmits<{ ask: [body: SuggestionRequest]; use: [route: number]; switch: [a: SuggestedAlternative] }>();
const workspaces = useWorkspaceStore();
const auth = useAuthStore();
const aiAvailable = useAiAvailable();
const { prefs, temperatureUnit } = usePreferences();
const grinder = computed(() => props.grinders.find((g) => g.id === props.grinderId) ?? null);

// "Follows …" names a workspace finding by its title; another person's own
// finding isn't called yours (docs/api/research.md §1f, SEC-04).
const wsFindingTitles = ref<Record<string, string>>({});
watch(
  () => props.suggestion,
  async (s) => {
    const ws = workspaces.current?.id;
    if (!ws || props.part === 'more' || !s?.routes.some((r) => r.findings.some((k) => k.startsWith('own.')))) return;
    try {
      wsFindingTitles.value = Object.fromEntries((await workspacesApi.research(ws)).research.own.map((f) => [f.id, f.title]));
    } catch {
      // The labels fall back to the generic ones.
    }
  },
  { immediate: true }, // setup opens again with the suggestion still there
);
const routeFindings = (keys: readonly string[]) => findingTitles(keys, { workspace: wsFindingTitles.value, mine: !!auth.user && props.suggester.suggestion.value?.requestedBy === auth.user.id });
const suggestionUsed = computed(() => props.usedRoute !== null);
// The grinder the suggestion was asked for, when it isn't the one chosen now.
const suggestedFor = computed(() => {
  const s = props.suggestion;
  if (!s || s.grindSetting === null || suggestionFitsGrinder(s, props.grinderId)) return null;
  return props.grinders.find((g) => g.id === s.grinderId)?.name ?? 'another grinder';
});
const suggestSource = computed<SuggestSource>(() => filtersToSource(form.value.filters));
const suggestFiltered = computed(() => suggestSource.value !== 'auto');
function clearSuggestFilters(): void {
  Object.assign(form.value.filters, { bean: '', method: '' });
}
// The history panel: this bean on the recipe and brewer chosen now.
const historyBrewerId = computed(() => props.recipe?.brewer.id ?? (props.brewerId || null));
// A source that needs a recipe or brewer can't run without one.
const suggestBlocked = computed(() => {
  if (!props.bean) return 'Choose a bean to ask the AI.';
  const needs = sourceNeeds(suggestSource.value);
  if (needs === 'recipe' && !props.recipe) return 'Pick a recipe to compare its brews.';
  if (needs === 'brewer' && !(props.recipe || props.brewerId)) return 'Pick a brewer to compare its brews.';
  return '';
});

// What Suggest parameters asks with (and its preview, §8d).
function suggestBody(): SuggestionRequest | null {
  if (!props.bean || suggestBlocked.value) return null;
  return {
    beanId: props.bean.id,
    recipeId: props.recipe?.id ?? null,
    brewerId: props.recipe ? null : props.brewerId || null,
    grinderId: props.grinderId || null,
    source: suggestSource.value,
    maxBrews: form.value.max,
    batch: props.batch,
    note: form.value.note.trim() || undefined,
    alternatives: SUGGEST_ALTERNATIVES.filter((k) => form.value.alternatives.includes(k)),
    mine: form.value.onlyMine,
  };
}
function suggest(): void {
  const body = suggestBody();
  if (body) emit('ask', body);
}
const previewing = ref(false);
async function loadPreview() {
  const ws = workspaces.current?.id;
  const body = suggestBody();
  return ws && body ? (await suggestionsApi.preview(ws, body)).request : null;
}

// What was sent for the suggestion shown (docs/api/analysis.md §8c).
const showSent = ref(false);
async function loadSent() {
  const ws = workspaces.current?.id;
  const s = props.suggester.suggestion.value;
  return ws && s ? (await suggestionsApi.sent(ws, s.id)).request : null;
}
// A route's grind and temperature, shown before they're used.
function routeValues(p: RouteValues): string {
  const parts: string[] = [];
  if (p.grindSetting !== null) parts.push(`Grind ${formatGrind(p.grindSetting, props.grinders.find((g) => g.id === props.suggestion?.grinderId))}${p.grindRpm !== null ? ` at ${p.grindRpm} rpm` : ''}`);
  if (p.tempC !== null) parts.push(formatTemp(p.tempC, temperatureUnit.value));
  return parts.join(' · ');
}
// Likes and dislikes (§8b Feedback), in a dialog behind a small link, with
// Learn about me on (docs/api/auth.md §1d). Each saved vote returns the
// suggestion with it.
const canFeedback = computed(() => !!props.suggester.suggestion.value && !!workspaces.current && prefs.value.learnAboutMe);
const feedbackOpen = ref(false);
const feedbackSaving = ref(false);
const feedbackError = ref('');
const feedbackParts = computed((): FeedbackPart[] => {
  const s = props.suggester.suggestion.value;
  if (!s) return [];
  const routes = props.part === 'main' ? [] : (s.routes ?? []); // the others aren't shown
  const whole: FeedbackPart = { key: 'all', label: routes.length > 1 ? 'The suggestion as a whole' : 'This suggestion', vote: s.feedback?.suggestion?.vote ?? null, reason: s.feedback?.suggestion?.reason ?? '' };
  if (routes.length < 2) return [whole];
  return [whole, ...routes.map((r, i): FeedbackPart => ({ key: String(i), label: r.label, vote: s.feedback?.routes[i]?.vote ?? null, reason: s.feedback?.routes[i]?.reason ?? '' }))];
});
const feedbackMark = computed(() => {
  const f = props.suggester.suggestion.value?.feedback;
  const votes = [f?.suggestion, ...(f?.routes ?? [])].filter((v) => v);
  return votes.length ? votes.map((v) => (v!.vote === 'up' ? '👍' : '👎')).join('') : '';
});
async function saveFeedback(parts: FeedbackPart[]): Promise<void> {
  const s = props.suggester.suggestion.value;
  const ws = workspaces.current?.id;
  if (!s || !ws) return;
  feedbackSaving.value = true;
  feedbackError.value = '';
  const before = feedbackParts.value; // each save replaces the suggestion
  try {
    for (const [i, p] of parts.entries()) {
      const was = before[i];
      if (was && was.vote === p.vote && was.reason === p.reason.trim()) continue;
      const { suggestion: saved } = await suggestionsApi.vote(ws, s.id, { route: p.key === 'all' ? null : Number(p.key), vote: p.vote, reason: p.vote ? p.reason.trim() || null : null });
      if (props.suggester.suggestion.value?.id === saved.id) props.suggester.suggestion.value = saved;
    }
    feedbackOpen.value = false;
  } catch (e) {
    feedbackError.value = errorMessage(e);
  } finally {
    feedbackSaving.value = false;
  }
}
</script>

<template>
  <!-- Without a model, or folded in easy mode, the bean's history on its own: it isn't the AI's. -->
  <section v-if="(part ? part === 'more' : !aiAvailable) && bean && workspaces.current" class="card stack" aria-labelledby="bean-history">
    <h2 id="bean-history">This bean so far</h2>
    <label class="checkbox small"><input v-model="form.onlyMine" type="checkbox" /> Only mine</label>
    <SuggestHistory :workspace-id="workspaces.current.id" :bean-id="bean.id" :recipe-id="recipe?.id ?? null" :brewer-id="historyBrewerId" :mine="form.onlyMine" />
  </section>

  <section v-if="aiAvailable" class="card stack" :aria-labelledby="part === 'more' ? 'suggest-options' : 'ai-suggestion'">
    <h2 v-if="part === 'more'" id="suggest-options">What to ask the AI with</h2>
    <h2 v-else id="ai-suggestion">AI suggestion</h2>
    <fieldset v-if="part !== 'main'" class="suggest-alts" :disabled="!!suggestBlocked">
      <legend class="muted small">Also suggest</legend>
      <div class="suggest-alts-options">
        <label v-for="k in SUGGEST_ALTERNATIVES" :key="k" class="checkbox small">
          <input v-model="form.alternatives" type="checkbox" :value="k" />
          {{ ALTERNATIVE_LABELS[k] }}
        </label>
      </div>
    </fieldset>
    <label v-if="part !== 'more'" class="checkbox small"><input v-model="form.onlyMine" type="checkbox" /> Only mine</label>
    <SuggestHistory v-if="!part && bean && workspaces.current" :workspace-id="workspaces.current.id" :bean-id="bean.id" :recipe-id="recipe?.id ?? null" :brewer-id="historyBrewerId" :mine="form.onlyMine" />
    <FilterBar v-if="part !== 'main'" :summary="filtersSummary(form.filters)" describe="Compare with">
      <div class="suggest-filters">
        <div class="field">
          <label for="suggest-bean">Bean</label>
          <select id="suggest-bean" v-model="form.filters.bean">
            <option v-for="(label, v) in BEAN_FILTER_LABELS" :key="v" :value="v">{{ label }}</option>
          </select>
        </div>
        <div class="field">
          <label for="suggest-method">Recipe or brewer</label>
          <select id="suggest-method" v-model="form.filters.method">
            <option v-for="(label, v) in METHOD_FILTER_LABELS" :key="v" :value="v">{{ label }}</option>
          </select>
        </div>
        <button v-if="suggestFiltered" class="btn-link small" type="button" @click="clearSuggestFilters">Clear filters</button>
      </div>
      <p class="muted small">No filters: best match, this bean first, then other recipes, brewers and similar beans. A filter sends only its own brews.</p>
    </FilterBar>
    <div class="suggest-pick">
      <div v-if="part !== 'main'" class="field suggest-max">
        <label for="suggest-max">Up to</label>
        <select id="suggest-max" v-model.number="form.max">
          <option v-for="n in MAX_SUGGEST_BREWS" :key="n" :value="n">{{ n }} {{ n === 1 ? 'brew' : 'brews' }}</option>
        </select>
      </div>
      <button v-if="part !== 'more'" class="btn btn-secondary" type="button" :disabled="suggester.state.value === 'waiting' || !!suggestBlocked" @click="suggest">
        {{ suggester.state.value === 'waiting' ? 'Asking the AI…' : 'Suggest parameters' }}
      </button>
    </div>
    <AiNoteField v-if="part !== 'main' && !suggestBlocked" id="suggest-note" v-model="form.note" />
    <button v-if="part !== 'main' && !suggestBlocked" class="btn-link small preview-link" type="button" @click="previewing = true">Preview what's sent</button>
    <template v-if="part !== 'more'">
      <p v-if="suggestBlocked" class="muted small">{{ suggestBlocked }}</p>
      <template v-if="suggester.state.value === 'error'">
        <p class="form-error" role="alert">{{ suggester.error.value }}</p>
        <button v-if="!suggestBlocked" class="btn-link small preview-link" type="button" @click="suggest">Try again</button>
      </template>
      <p v-else-if="suggester.state.value === 'slow'" class="muted" aria-live="polite">Still working on it. Try again in a moment.</p>
      <template v-else-if="suggestion">
        <div v-if="suggestion.recap" class="recap">
          <p class="small"><strong>Last time</strong></p>
          <p>{{ suggestion.recap }}</p>
        </div>
        <p v-if="suggestion.nextStep" class="next">
          <strong>This brew:</strong> {{ suggestion.nextStep }}
          <span v-if="suggestion.confidence" class="badge" :class="`conf-${suggestion.confidence}`">{{ CONFIDENCE_LABELS[suggestion.confidence] }}</span>
        </p>
        <p class="reasoning">“{{ suggestion.reasoning }}”</p>
        <ul class="routes">
          <template v-for="(r, i) in suggestion.routes" :key="i">
            <li v-if="usedRoute === null ? !part || i === 0 : usedRoute === i" class="route">
              <p v-if="suggestion.routes.length > 1" class="small">
                <strong>{{ r.label }}</strong>
                <span v-if="i === 0 && !part" class="muted"> · main pick</span>
              </p>
              <p v-if="r.why" class="small">{{ r.why }}</p>
              <p v-if="routeValues(r)" class="small">{{ routeValues(r) }}</p>
              <p v-if="r.ratio !== null" class="small">
                Ratio 1:{{ formatRatio(r.ratio) }}<template v-if="usedRoute === i && ratioKept">, keeping your {{ ratioKept }}</template>.
              </p>
              <p v-else class="muted small">Your batch and its ratio stay as they are.</p>
              <p v-if="routeFindings(r.findings).length" class="muted small">Follows: {{ routeFindings(r.findings).join('; ') }}</p>
              <button v-if="usedRoute === null" class="btn btn-primary" type="button" @click="emit('use', i)">Use these values</button>
            </li>
          </template>
        </ul>
        <button v-if="canFeedback" class="btn-link small suggest-vote" type="button" @click="feedbackOpen = true">
          Feedback<template v-if="feedbackMark"> · {{ feedbackMark }}</template>
        </button>
        <FeedbackDialog
          :open="feedbackOpen"
          title="Feedback on this suggestion"
          :parts="feedbackParts"
          :saving="feedbackSaving"
          :error="feedbackError"
          @close="feedbackOpen = false"
          @save="saveFeedback"
        />
        <div v-if="!suggestionUsed" class="suggest-use">
          <button class="btn btn-secondary" type="button" @click="suggester.reset()">Dismiss</button>
        </div>
        <div v-if="!part && suggestion.alternatives.length" class="alternatives">
          <p class="small"><strong>Or try</strong></p>
          <ul>
            <li v-for="a in suggestion.alternatives" :key="a.kind">
              <button v-if="canSwitchTo(a)" class="btn-link" type="button" @click="emit('switch', a)">{{ a.name }}</button>
              <span v-else>{{ a.name }} <span class="muted small">(no longer here)</span></span>
              <span class="muted small"> · {{ a.why }}</span>
            </li>
          </ul>
          <p class="muted small">Tapping one switches to it; then ask again for its values.</p>
        </div>
        <p v-else-if="!part && suggester.suggestion.value?.alternativesAsked?.length" class="muted small">Nothing else stood out to try.</p>
        <p v-if="suggestedFor" class="note small">
          The grind was suggested for {{ suggestedFor }}, so it {{ suggestionUsed ? "isn't" : "won't be" }} filled in for {{ grinder?.name ?? 'no grinder' }}.
        </p>
        <p class="muted small">
          <template v-if="suggestion.brewCount">Based on {{ suggestion.brewCount }} earlier {{ suggestion.brewCount === 1 ? 'brew' : 'brews' }} ({{ matchesSummary(suggestion.matches) ?? SUGGEST_SOURCE_LABELS[suggestion.source].toLowerCase() }}).</template>
          <template v-else>No earlier brews to compare yet, so it's from the recipe and the bean alone.</template>
          <template v-if="suggestionUsed">Filled in below; change anything you like.</template>
          <template v-else>Nothing below changes until you use these values.</template>
        </p>
        <button v-if="suggester.suggestion.value?.hasRequest" class="btn-link small" type="button" @click="showSent = true">What was sent to the AI</button>
        <AiRequestDialog :open="showSent" :load="loadSent" @close="showSent = false" />
      </template>
    </template>
  </section>
  <AiRequestDialog :open="previewing" :load="loadPreview" preview @close="previewing = false" />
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
/* Compare with · up to · button: one row when there's room, else wrapped. */
.preview-link {
  align-self: flex-start;
}
.suggest-pick {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-2);
}
.suggest-pick .field {
  flex: 1 1 12rem;
}
.suggest-pick .suggest-max {
  flex: 0 1 7rem;
}
.suggest-vote {
  align-self: flex-start;
}
.routes {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-3);
}
.route {
  display: grid;
  gap: var(--space-1);
  justify-items: start;
}
.route + .route {
  border-top: 1px solid var(--border);
  padding-top: var(--space-3);
}
.route p {
  margin: 0;
}
.suggest-use {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
/* Also suggest: a label over one row of checkboxes, wrapping on a phone. */
.suggest-alts {
  border: none;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.suggest-alts legend {
  padding: 0;
  margin-bottom: var(--space-1);
}
.suggest-alts-options {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
}
.suggest-filters {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: var(--space-2);
  align-items: end;
}
.suggest-filters select {
  width: 100%;
  min-width: 0;
}
.suggest-filters .btn-link {
  justify-self: start;
}
.recap {
  display: grid;
  gap: var(--space-1);
}
.recap p {
  margin: 0;
}
.alternatives ul {
  margin: var(--space-1) 0;
  padding-left: var(--space-4);
}
.alternatives li + li {
  margin-top: var(--space-1);
}
.next {
  margin: 0;
}
.next .badge {
  margin-left: var(--space-1);
  white-space: nowrap;
}
.conf-low {
  opacity: 0.75;
}
.reasoning {
  font-style: italic;
}
.note {
  color: var(--brand);
  background: var(--brand-tint);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius);
}
</style>
