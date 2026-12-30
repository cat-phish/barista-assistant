<script setup lang="ts">
import { personLabel } from '../lib/people';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { analysisApi, brewLogsApi } from '../api/brews';
import { ApiError, errorMessage } from '../api/client';
import type { BrewLog, BrewServing, LlmAnalysis, Mark } from '../api/types';
import AiNoteField from '../components/AiNoteField.vue';
import AiRequestDialog from '../components/AiRequestDialog.vue';
import AnalysisCard from '../components/AnalysisCard.vue';
import { grindersApi } from '../api/grinders';
import type { BrewProblem, Grinder, Guest, PrepTool, Vessel, WaterProfile } from '../api/types';
import { vesselsApi } from '../api/vessels';
import { waterProfilesApi } from '../api/waterProfiles';
import { prepToolsApi } from '../api/prepTools';
import { brewProblemsApi } from '../api/brewProblems';
import { guestsApi } from '../api/guests';
import { forWhoText } from '../lib/forWho';
import AppHeader from '../components/AppHeader.vue';
import BrewFields from '../components/BrewFields.vue';
import FlavorWheel from '../components/FlavorWheel.vue';
import BatchServings from '../components/BatchServings.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { servingsApi } from '../api/servings';
import RatingInput from '../components/RatingInput.vue';
import RatingStars from '../components/RatingStars.vue';
import TasteAttributesInput from '../components/TasteAttributesInput.vue';
import { useAnalysis } from '../composables/useAnalysis';
import { formatClock } from '../lib/analysisStatus';
import { draftFromLog, emptyDraft, noAttributes, parseBrewDraft } from '../lib/brewDraft';
import { TASTE_ATTRIBUTES } from '../lib/experiments';
import { brewCaffeineMg, formatCaffeine } from '../lib/caffeine';
import { extractionYield } from '../lib/extraction';
import { grinderRetention } from '../lib/grinderRetention';
import { batchSuffix } from '../lib/beans';
import { formatDoseLine, formatGrams, formatGrind, formatTime, formatWhen, MAX_BREW_SEC } from '../lib/format';
import { formatFinishWindow } from '../lib/steps';
import { dilutionText, isColdStyle, isLongStyle, STEEP_TEMPS, steepWindowText } from '../lib/coldBrew';
import { batchYield } from '../lib/batch';
import { brewersApi } from '../api/brewers';
import { loadBrewerMeasured } from '../lib/brewerRetention';
import type { BrewerRetentionInput } from '../lib/scale';
import { formatSize } from '../lib/servings';
import { formatTemp } from '../lib/units';
import { usePreferences } from '../composables/usePreferences';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import { useFlavorWheel } from '../composables/useFlavorWheel';
import { canModifyBrewLog } from '../lib/permissions';
import { useAuthStore } from '../stores/auth';
import { useAiAvailable } from '../composables/useAiAvailable';
import { useWorkspaceStore } from '../stores/workspace';
import { formatMark, heldSec } from '../lib/marks';

const props = defineProps<{ id: string }>();

const workspaces = useWorkspaceStore();
const aiAvailable = useAiAvailable();
const auth = useAuthStore();
const { temperatureUnit, recipeRoastLevel } = usePreferences();
const router = useRouter();
const route = useRoute();

const log = ref<BrewLog | null>(null);
const storedAnalysis = ref<LlmAnalysis | null>(null);
const grinders = ref<Grinder[]>([]);
const waterProfiles = ref<WaterProfile[]>([]);
const vessels = ref<Vessel[]>([]);
const prepTools = ref<PrepTool[]>([]);
const problems = ref<BrewProblem[]>([]);
const guests = ref<Guest[]>([]); // who it can be for (docs/api/guests.md §2d)
const loading = ref(true);
const loadError = ref('');

// "226 g (+6 vs ~220 expected)", or the expectation alone if not measured.
// Espresso compares the shot weight with the recipe's target.
// "1.38% · 20.2% extraction", or just the TDS when extraction can't be worked out.
function tdsText(l: BrewLog): string {
  if (l.tdsPercent === null) return '–';
  const ey = extractionYield({
    tdsPercent: l.tdsPercent,
    doseGrams: l.actualDoseGrams,
    yieldGrams: l.actualYieldGrams,
    waterGrams: l.actualWaterGrams,
    style: l.recipe?.style?.brewsLike ?? null, // custom styles count as what they brew like
  });
  return ey === null ? `${l.tdsPercent}%` : `${l.tdsPercent}% · ${ey}% extraction`;
}

// "18.2 g in → 17.9 g out · 0.3 g retained (1.6%)", or whichever was weighed.
function grinderWeightsText(l: BrewLog): string {
  const parts = [l.beanWeightInGrams !== null ? `${formatGrams(l.beanWeightInGrams)} g in` : '', l.groundWeightOutGrams !== null ? `${formatGrams(l.groundWeightOutGrams)} g out` : ''];
  const r = grinderRetention(l.beanWeightInGrams, l.groundWeightOutGrams);
  return parts.filter(Boolean).join(' → ') + (r ? ` · ${r.grams} g retained (${r.percent}%)` : '');
}

function yieldText(l: BrewLog): string {
  const expected = l.recipe?.expectedYieldGrams ?? null;
  const vs = l.recipe?.methodKind === 'espresso' ? (e: number) => `${formatGrams(e)} g target` : (e: number) => `~${formatGrams(e)} expected`;
  if (l.actualYieldGrams === null) return expected === null ? '–' : `Not measured (expected ~${formatGrams(expected)} g)`;
  if (expected === null) return `${formatGrams(l.actualYieldGrams)} g`;
  const diff = Math.round((l.actualYieldGrams - expected) * 10) / 10;
  return `${formatGrams(l.actualYieldGrams)} g (${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${Math.abs(diff)} vs ${vs(expected)})`;
}

const canModify = computed(() => !!log.value && canModifyBrewLog(log.value, workspaces.current?.role, auth.user?.id));

// A long cold brew (cold brew, Kyoto drip) is a batch: servings are taken
// from it, so its yield (the concentrate made) matters (BACKLOG.md item
// 14). Unweighed, it's estimated from the brewer's retention, else the roast's.
// By the style it was brewed as (kept when the recipe changes), or because
// it already has servings.
const isBatch = computed(() => !!log.value && (isLongStyle(log.value.style?.brewsLike) || log.value.servingCount > 0));
const batchBrewer = ref<BrewerRetentionInput | null>(null);
watch(
  () => (isBatch.value ? (log.value?.brewer?.id ?? null) : null),
  async (id) => {
    const ws = workspaces.current?.id;
    if (!ws || !id) {
      batchBrewer.value = null;
      return;
    }
    const [brewers, measured] = await Promise.all([brewersApi.list(ws).then((r) => r.brewers).catch(() => []), loadBrewerMeasured(ws, id)]);
    batchBrewer.value = { typed: brewers.find((b) => b.id === id)?.groundsRetention ?? null, measured };
  },
  { immediate: true },
);
const batchEstimate = computed(() => {
  const l = log.value;
  if (!l || !isBatch.value) return null;
  const y = batchYield({ ...l, actualYieldGrams: null }, { roastLevel: l.bean.roastLevel, recipeRoastLevel: recipeRoastLevel.value }, batchBrewer.value);
  return y?.grams ?? null;
});
// A finished batch nobody weighed: ask for its yield.
const batchUnweighed = computed(() => !!log.value && isBatch.value && !log.value.steeping && log.value.actualYieldGrams === null);

let loadSeq = 0;
async function load(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  const mine = ++loadSeq;
  loading.value = true;
  loadError.value = '';
  editing.value = false;
  finishing.value = false;
  justRated.value = false;
  rateError.value = '';
  resetAnalysis();
  try {
    const [{ brewLog }, g, w, t, bp, v, gu] = await Promise.all([
      brewLogsApi.get(ws, props.id),
      grindersApi.list(ws),
      waterProfilesApi.list(ws),
      prepToolsApi.list(ws),
      brewProblemsApi.list(ws).catch(() => ({ problems: [] })),
      vesselsApi.list(ws),
      guestsApi.list(ws).catch(() => ({ guests: [] as Guest[] })),
    ]);
    if (mine !== loadSeq) return;
    prepTools.value = t.tools;
    guests.value = gu.guests;
    vessels.value = v.vessels;
    problems.value = bp.problems;
    grinders.value = g.grinders;
    waterProfiles.value = w.waterProfiles;
    const { latestAnalysis, ...rest } = brewLog;
    log.value = rest;
    storedAnalysis.value = latestAnalysis;
  } catch (err) {
    if (mine !== loadSeq) return;
    loadError.value = err instanceof ApiError && err.status === 404 ? 'This brew no longer exists.' : errorMessage(err);
  } finally {
    if (mine === loadSeq) loading.value = false;
  }
}
onMounted(load);
watch(() => props.id, () => void load());

// AI analysis: newest of the stored one and any just requested.
const { analysis: freshAnalysis, state: aiState, error: aiError, request, awaitAuto, reset: resetAnalysis } = useAnalysis();
const analysis = computed(() => freshAnalysis.value ?? storedAnalysis.value);
// What analyzing would send, without analyzing (docs/api/analysis.md §8d).
const previewing = ref(false);
const loadPreview = async () => (log.value ? (await analysisApi.preview(log.value.id, aiNote.value.trim() || undefined)).request : null);
const aiNote = ref(''); // this time only (docs/api/auth.md §1c)

function analyze(): void {
  const ws = workspaces.current?.id;
  if (ws && log.value) void request(ws, log.value.id, analysis.value, aiNote.value.trim() || undefined);
}
// An automatic analysis on its way (auto-analyze, docs/api/analysis.md §8),
// e.g. queued by rating it here: show it when it lands.
watch(
  () => log.value?.analysisDueAt,
  (due) => {
    const ws = workspaces.current?.id;
    if (ws && log.value && due && aiState.value !== 'waiting') awaitAuto(ws, log.value.id, analysis.value, due);
  },
  { immediate: true },
);
const aiButtonLabel = computed(() => {
  if (aiState.value === 'queued') return 'Analyze now';
  if (log.value?.analysisError && aiState.value === 'idle') return 'Try again';
  return analysis.value ? 'Analyze again' : 'Analyze this brew';
});

// Edit
const editing = ref(false);
const draft = reactive(emptyDraft());
// The log's recipe kind decides water vs shot weight; a log without a recipe is a filter brew.
const espresso = computed(() => log.value?.recipe?.methodKind === 'espresso');
// A drink with ingredients is tasted twice: the brew (if tried on its own) and the drink.
const drinkTasting = computed(() => !!log.value?.drink?.hasIngredients);
const parsed = computed(() =>
  parseBrewDraft(draft, log.value?.recipe?.methodKind ?? null, drinkTasting.value, temperatureUnit.value, grinders.value.find((g) => g.id === draft.grinderId) ?? null),
);
const submitted = ref(false);
const saving = ref(false);
const saveError = ref('');

// The windows the brew aimed for, set when it started ("12–18 h", "10:00–12:00").
const steepWindow = computed(() => steepWindowText(log.value?.steepMinHours ?? null, log.value?.steepMaxHours ?? null));
const finishWindow = computed(() => formatFinishWindow(log.value?.expectedFinishMinSec ?? null, log.value?.expectedFinishMaxSec ?? null));
// A long cold brew still steeping is finished through the edit form: the
// steep time so far is filled in, and saving marks it finished.
const finishing = ref(false);
function startFinish(): void {
  if (!log.value) return;
  startEdit();
  draft.time = formatTime(Math.min(MAX_BREW_SEC, Math.max(0, Math.round((Date.now() - new Date(log.value.timestamp).getTime()) / 1000))));
  finishing.value = true;
}
function startEdit(): void {
  if (!log.value) return;
  finishing.value = false;
  Object.assign(draft, draftFromLog(log.value, temperatureUnit.value));
  submitted.value = false;
  saveError.value = '';
  editing.value = true;
}

async function saveEdit(): Promise<void> {
  submitted.value = true;
  const ws = workspaces.current?.id;
  const values = parsed.value.values;
  if (!ws || !log.value || !values) return;
  saving.value = true;
  saveError.value = '';
  try {
    // Espresso: the first drop is edited in the form; step times and holds are kept.
    const marks = espresso.value
      ? [
          ...log.value.marks.filter((m) => m.kind !== 'first_drop'),
          ...(parsed.value.firstDropSec !== null ? [{ kind: 'first_drop' as const, stepOrder: null, atSec: parsed.value.firstDropSec }] : []),
        ]
      : undefined;
    log.value = (await brewLogsApi.update(ws, log.value.id, { ...values, ...(marks ? { marks } : {}), ...(finishing.value ? { steeping: false } : {}) })).brewLog;
    syncQuick(log.value);
    editing.value = false;
    finishing.value = false;
  } catch (err) {
    saveError.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

// Quick rating (docs/api/notifications.md §1b): a brew saved without a rating
// (e.g. "Save, rate later", whose reminder links here) is rated in place.
// The AI suggestion waits for it, then is offered.
const unrated = computed(() => !!log.value && !log.value.steeping && log.value.rating === null && log.value.drinkRating === null);
const quick = reactive({ rating: null as number | null, flavors: [] as string[], attributes: noAttributes(), notes: '', drinkRating: null as number | null, drinkNotes: '' });
// The wheel and taste attributes start from anything already recorded
// (Settings → Fields can hide them; experiment cups always show attributes).
const { show, reveal } = useFieldVisibility();
const showQuickAttributes = computed(() => !!log.value?.experimentOption || show('brew.attributes'));
// Chips in the workspace's wheel colours (grey for a flavor it no longer has).
const { wheel } = useFlavorWheel();
const flavorColor = (key: string) => wheel.value.node(key)?.color ?? 'var(--text-muted)';
function syncQuick(l: BrewLog | null): void {
  quick.rating = l?.rating ?? null;
  quick.drinkRating = l?.drinkRating ?? null;
  quick.notes = l?.tastingNotes ?? '';
  quick.drinkNotes = l?.drinkTastingNotes ?? '';
  quick.flavors = (l?.flavors ?? []).map((f) => f.key);
  quick.attributes = l
    ? { sweetness: l.sweetness, acidity: l.acidity, body: l.body, bitterness: l.bitterness, clarity: l.clarity }
    : noAttributes();
  reveal({
    'brew.flavors': quick.flavors,
    'brew.attributes': Object.values(quick.attributes).some((v) => v !== null),
  });
}
watch(
  () => log.value?.id,
  () => syncQuick(log.value),
);
const tasteText = computed(() => {
  const l = log.value;
  if (!l) return '';
  return TASTE_ATTRIBUTES.flatMap((a) => (l[a.key] === null ? [] : [`${a.label} ${l[a.key]}`])).join(' · ');
});
const rating = ref(false);
const rateError = ref('');
// An experiment's cup (docs/api/experiments.md §6d): whether it also counts as
// a normal brew, changeable here too, even once its experiment is deleted.
const countingError = ref('');
const counting = ref(false);
async function setCounts(counts: boolean): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws || !log.value) return;
  counting.value = true;
  countingError.value = '';
  try {
    log.value = (await brewLogsApi.update(ws, log.value.id, { experimentCountsAsBrew: counts })).brewLog;
  } catch (err) {
    countingError.value = errorMessage(err);
  } finally {
    counting.value = false;
  }
}

const justRated = ref(false);
async function saveRating(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws || !log.value) return;
  rating.value = true;
  rateError.value = '';
  try {
    log.value = (
      await brewLogsApi.update(ws, log.value.id, {
        rating: quick.rating,
        flavors: quick.flavors,
        ...quick.attributes,
        tastingNotes: quick.notes.trim() || null,
        ...(drinkTasting.value ? { drinkRating: quick.drinkRating, drinkTastingNotes: quick.drinkNotes.trim() || null } : {}),
      })
    ).brewLog;
    justRated.value = true;
  } catch (err) {
    rateError.value = errorMessage(err);
  } finally {
    rating.value = false;
  }
}

// Delete
const confirmingDelete = ref(false);
const deleting = ref(false);
const deleteError = ref('');
// A batch with servings deletes them too, others' included: list them and
// ask for "I understand" (CLAUDE.md rule 7).
const deleteServings = ref<BrewServing[] | null>(null);
const understood = ref(false);
const hasServings = computed(() => (log.value?.servingCount ?? 0) > 0);
watch(confirmingDelete, async (open) => {
  const ws = workspaces.current?.id;
  understood.value = false;
  deleteServings.value = null;
  deleteError.value = '';
  if (!open || !ws || !log.value || !hasServings.value) return;
  try {
    deleteServings.value = (await servingsApi.list(ws, log.value.id)).servings;
  } catch (err) {
    deleteError.value = errorMessage(err);
  }
});
// "3 servings: 2 by you, 1 by sam@example.com"
const servingsWarning = computed(() => {
  const list = deleteServings.value ?? [];
  const by = new Map<string, number>();
  for (const s of list) {
    const who = s.loggedBy?.id === auth.user?.id ? 'you' : (s.loggedBy ? personLabel(s.loggedBy) : 'a deleted user');
    by.set(who, (by.get(who) ?? 0) + 1);
  }
  return `${list.length} serving${list.length === 1 ? '' : 's'} poured from it: ${[...by].map(([who, n]) => `${n} by ${who}`).join(', ')}`;
});
const deleteReady = computed(() => !hasServings.value || (deleteServings.value !== null && understood.value));
async function remove(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws || !log.value) return;
  deleting.value = true;
  deleteError.value = '';
  try {
    await brewLogsApi.remove(ws, log.value.id);
    await router.push({ name: 'journal' });
  } catch (err) {
    deleteError.value = errorMessage(err);
    deleting.value = false;
  }
}
// "First drop 0:07.4" / "Step 2 ended 0:52.0" / "Step 3 held 0:12" (the
// journal doesn't load the recipe's steps); a step's holds as one total, at
// its first.
const markRows = computed(() => {
  const l = log.value;
  if (!l) return [];
  return l.marks.flatMap((m: Mark) => {
    const key = `${m.kind}-${m.stepOrder}-${m.atSec}`;
    if (m.kind === 'first_drop') return [{ key, label: 'First drop', value: formatMark(m.atSec) }];
    if (m.kind === 'step_end') return [{ key, label: `Step ${m.stepOrder} ended`, value: formatMark(m.atSec) }];
    if (m.kind === 'step_hold' && m === l.marks.find((h) => h.kind === 'step_hold' && h.stepOrder === m.stepOrder)) {
      return [{ key, label: `Step ${m.stepOrder} held`, value: formatTime(Math.floor(heldSec(l.marks, m.stepOrder ?? 0, l.actualTimeSec))) }];
    }
    return [];
  });
});
</script>

<template>
  <AppHeader />
  <main class="page">
    <RouterLink class="back" :to="{ name: 'journal' }">← Journal</RouterLink>
    <p v-if="loading" class="muted" aria-live="polite">Loading…</p>
    <p v-else-if="loadError" class="form-error" role="alert">{{ loadError }}</p>

    <template v-else-if="log">
      <div class="page-header">
        <div>
          <h1>{{ log.bean.roasterName }} {{ log.bean.beanName }}{{ batchSuffix(log.bean) }}</h1>
          <p class="muted">
            {{ formatWhen(log.timestamp) }}<template v-if="log.drink"> · {{ log.drink.name }}</template><template v-if="log.servingSize !== null && log.servingUnit"> · {{ formatSize({ size: log.servingSize, unit: log.servingUnit }) }}</template><template v-if="log.recipe"> · {{ log.recipe.name }}</template>
          </p>
          <div v-if="log.experimentOption" class="experiment-note">
            <p class="muted small">
              <template v-if="log.experimentId">A cup for <RouterLink :to="{ name: 'experiment', params: { id: log.experimentId } }">an experiment</RouterLink>, option {{ log.experimentOption.toUpperCase() }}.</template>
              <template v-else>A cup for an experiment that's since been deleted (option {{ log.experimentOption.toUpperCase() }}).</template>
              {{ log.experimentCountsAsBrew ? 'It counts as a normal brew too.' : "It's kept out of Insights and the AI's history; recaps count it as an experiment." }}
            </p>
            <label v-if="canModify" class="checkbox">
              <input type="checkbox" :checked="log.experimentCountsAsBrew" :disabled="counting" @change="setCounts(($event.target as HTMLInputElement).checked)" />
              Count as a normal brew
            </label>
            <p v-if="countingError" class="form-error" role="alert">{{ countingError }}</p>
          </div>
          <p v-if="log.steeping" class="steeping-note">
            Steeping since {{ formatWhen(log.timestamp) }}<template v-if="log.steepTemp"> ({{ STEEP_TEMPS[log.steepTemp].toLowerCase() }})</template>.
            <template v-if="steepWindow"> Steep for {{ steepWindow }}.</template> Tap Finish when it's done.
          </p>
        </div>
      </div>

      <!-- Details -->
      <section v-if="!editing" class="card stack">
        <dl class="details">
          <div><dt>{{ espresso ? 'Dose → shot' : log.actualIceGrams !== null ? 'Dose : water + ice' : 'Dose : water' }}</dt><dd>{{ formatDoseLine(log.actualDoseGrams, log.actualWaterGrams, log.actualYieldGrams, log.actualIceGrams) }}</dd></div>
          <div v-if="isBatch && !log.steeping"><dt>Concentrate made</dt><dd>{{ log.actualYieldGrams !== null ? `${formatGrams(log.actualYieldGrams)} g` : batchEstimate !== null ? `≈ ${formatGrams(batchEstimate)} g (estimated)` : '–' }}</dd></div>
          <div v-else><dt>{{ espresso ? 'Shot weight' : 'Yield' }}</dt><dd>{{ yieldText(log) }}</dd></div>
          <div v-if="log.vessel && log.vesselWeightGrams !== null"><dt>Weighed in</dt><dd>{{ log.vessel.name }} ({{ formatGrams(log.vesselWeightGrams) }} g)</dd></div>
          <div v-if="log.tdsPercent !== null"><dt>{{ log.dilutionRatio !== null && !isColdStyle(log.recipe?.style?.brewsLike) ? 'Concentrate TDS' : 'TDS' }}</dt><dd>{{ tdsText(log) }}</dd></div>
          <div v-if="!log.steeping"><dt>Caffeine</dt><dd>{{ formatCaffeine(brewCaffeineMg({ doseGrams: log.actualDoseGrams, waterGrams: log.actualWaterGrams }, log.bean)) }}</dd></div>
          <div v-if="log.steepTemp"><dt>Steeped in</dt><dd>{{ STEEP_TEMPS[log.steepTemp] }}</dd></div>
          <div v-if="log.dilutionRatio !== null"><dt>Served</dt><dd>Diluted {{ dilutionText(log.dilutionRatio, log.dilutedWith) }}</dd></div>
          <div><dt>Time</dt><dd>{{ formatTime(log.actualTimeSec) }}<template v-if="steepWindow && !log.steeping"> (steep for {{ steepWindow }})</template><template v-else-if="finishWindow"> (target {{ finishWindow }})</template></dd></div>
          <div><dt>Water</dt><dd>{{ log.actualTempC !== null ? formatTemp(log.actualTempC, temperatureUnit) : '–' }}</dd></div>
          <div><dt>Grind</dt><dd>{{ log.actualGrindSetting !== null ? formatGrind(log.actualGrindSetting, log.grinder) : '–' }}<template v-if="log.grindRpm !== null"> at {{ log.grindRpm }} RPM</template><template v-if="log.grinder"> · {{ log.grinder.name }}</template></dd></div>
          <div v-if="log.beanWeightInGrams !== null || log.groundWeightOutGrams !== null"><dt>Grinder weights</dt><dd>{{ grinderWeightsText(log) }}</dd></div>
          <div><dt>Brewer</dt><dd>{{ log.brewer?.name ?? '–' }}</dd></div>
          <div v-if="log.waterProfile"><dt>Water profile</dt><dd>{{ log.waterProfile.name }}</dd></div>
          <div v-if="log.tools.length"><dt>Prep</dt><dd>{{ log.tools.map((t) => t.name).join(' · ') }}</dd></div>
          <div v-if="log.problems.length"><dt>Problems</dt><dd>{{ log.problems.map((p) => p.name).join(' · ') }}</dd></div>
          <div v-if="forWhoText(log)"><dt>For</dt><dd>{{ forWhoText(log) }}</dd></div>
          <div v-for="row in markRows" :key="row.key"><dt>{{ row.label }}</dt><dd>{{ row.value }}</dd></div>
          <div><dt>{{ drinkTasting ? 'Brew rating' : 'Rating' }}</dt><dd><RatingStars :rating="log.rating" /></dd></div>
          <div v-if="drinkTasting"><dt>Drink rating</dt><dd><RatingStars :rating="log.drinkRating" /></dd></div>
          <div v-if="log.flavors.length">
            <dt>{{ drinkTasting ? 'Brew flavors' : 'Flavors' }}</dt>
            <dd>
              <ul class="flavor-chips">
                <li v-for="f in log.flavors" :key="f.key" class="badge" :title="wheel.place(f.key) || undefined">
                  <span class="swatch" :style="{ background: flavorColor(f.key) }" aria-hidden="true" />{{ f.label }}
                </li>
              </ul>
            </dd>
          </div>
          <div v-if="tasteText">
            <dt>{{ drinkTasting ? 'Brew taste' : 'Taste' }}</dt>
            <dd>{{ tasteText }}</dd>
          </div>
          <div><dt>Brewed by</dt><dd>{{ log.brewedBy ? personLabel(log.brewedBy) : 'Deleted user' }}</dd></div>
        </dl>
        <div v-if="log.tastingNotes" class="notes">
          <h2>{{ drinkTasting ? 'The brew, tasted on its own' : 'Tasting notes' }}</h2>
          <p>{{ log.tastingNotes }}</p>
        </div>
        <div v-if="drinkTasting && log.drinkTastingNotes" class="notes">
          <h2>The drink</h2>
          <p>{{ log.drinkTastingNotes }}</p>
        </div>
        <p v-if="batchUnweighed && canModify" class="batch-note">
          Not weighed: weigh the concentrate after straining, so its servings and what's left are right.
          <button class="btn-link" type="button" @click="startEdit">Add yield</button>
        </p>
        <div v-if="workspaces.canEdit" class="actions">
          <button v-if="log.steeping && canModify" class="btn btn-primary" type="button" @click="startFinish">Finish</button>
          <!-- Only your own brews: Repeat a brew never offers anyone else's. -->
          <RouterLink v-if="log.brewedBy?.id === auth.user?.id" class="btn-link" :to="{ name: 'brew', query: { repeat: log.id } }">Brew again</RouterLink>
          <template v-if="canModify">
            <button class="btn-link" type="button" @click="startEdit">Edit</button>
            <button class="btn-link danger" type="button" @click="confirmingDelete = true">Delete</button>
          </template>
        </div>
      </section>

      <!-- Edit -->
      <form v-else class="card stack" novalidate @submit.prevent="saveEdit">
        <h2>Edit brew</h2>
        <BrewFields :model-value="draft" :errors="parsed.errors" :show-errors="submitted" :grinders="grinders" :water-profiles="waterProfiles" :vessels="vessels" :prep-tools="prepTools" :problems="problems" :guests="guests" :method-kind="log.recipe?.methodKind ?? null" :brewer-id="log.brewer?.id ?? null" :expected-yield-grams="log.recipe?.expectedYieldGrams ?? null" :espresso="espresso" :drink-tasting="drinkTasting" :recipe-style="log.recipe?.style?.brewsLike ?? null" :iced="log.actualIceGrams !== null" :saved-flavors="log.flavors" :batch="isBatch && (finishing || !log.steeping)" :batch-estimate-grams="batchEstimate" :experiment="!!log.experimentOption" />
        <p v-if="saveError" class="form-error" role="alert">{{ saveError }}</p>
        <div class="buttons">
          <button class="btn btn-secondary" type="button" :disabled="saving" @click="editing = false">Cancel</button>
          <button class="btn btn-primary" type="submit" :disabled="saving">{{ saving ? 'Saving…' : finishing ? 'Finish brew' : 'Save changes' }}</button>
        </div>
      </form>

      <!-- Quick rating for a brew saved without one -->
      <form v-if="!editing && unrated && canModify" class="card stack quick-rate" novalidate @submit.prevent="saveRating">
        <h2>Rate this brew</h2>
        <fieldset v-if="drinkTasting" class="tasting">
          <legend>The brew <span class="muted">(if you tasted it on its own)</span></legend>
          <RatingInput v-model="quick.rating" name="quick-rating" label="Brew rating" />
          <FlavorWheel v-if="show('brew.flavors') || quick.flavors.length" v-model="quick.flavors" :saved="log.flavors" label="Brew flavors" />
          <TasteAttributesInput v-if="showQuickAttributes" v-model="quick.attributes" name="quick-taste" />
          <div class="field">
            <label for="quick-notes">Brew notes</label>
            <textarea id="quick-notes" v-model="quick.notes" rows="2" maxlength="5000" />
          </div>
        </fieldset>
        <template v-else>
          <RatingInput v-model="quick.rating" name="quick-rating" label="Rating" />
          <FlavorWheel v-if="show('brew.flavors') || quick.flavors.length" v-model="quick.flavors" :saved="log.flavors" />
          <TasteAttributesInput v-if="showQuickAttributes" v-model="quick.attributes" name="quick-taste" />
          <div class="field">
            <label for="quick-notes">Tasting notes</label>
            <textarea id="quick-notes" v-model="quick.notes" rows="3" maxlength="5000" placeholder="e.g. Sweet, round, a bit flat at the end" />
          </div>
        </template>
        <fieldset v-if="drinkTasting" class="tasting">
          <legend>The drink</legend>
          <RatingInput v-model="quick.drinkRating" name="quick-drink-rating" label="Drink rating" />
          <div class="field">
            <label for="quick-drink-notes">Drink notes</label>
            <textarea id="quick-drink-notes" v-model="quick.drinkNotes" rows="2" maxlength="5000" />
          </div>
        </fieldset>
        <p v-if="rateError" class="form-error" role="alert">{{ rateError }}</p>
        <button class="btn btn-primary" type="submit" :disabled="rating || (quick.rating === null && quick.drinkRating === null)">
          {{ rating ? 'Saving…' : 'Save rating' }}
        </button>
      </form>
      <section v-else-if="justRated && !analysis && workspaces.canEdit && aiAvailable" class="card stack">
        <p v-if="log.analysisDueAt">Rated, thanks. Your AI suggestion for next time is on its way.</p>
        <template v-else>
          <p>Rated, thanks. Want an AI suggestion for next time?</p>
          <button v-if="aiState !== 'waiting'" class="btn btn-primary" type="button" @click="analyze(); justRated = false">Get AI suggestion</button>
        </template>
      </section>

      <BatchServings v-if="isBatch && !log.steeping && !editing" :log="log" :can-modify-batch="canModify" :yield-estimate="batchEstimate" :start-serving="route.query.serve === '1'" :guests="guests" @updated="(l) => (log = l)" />

      <!-- AI analysis -->
      <section class="card stack">
        <h2>AI suggestion</h2>
        <AnalysisCard v-if="analysis" :analysis="analysis" :can-rate="workspaces.canEdit" />
        <p v-else-if="aiState !== 'waiting' && aiState !== 'queued'" class="muted">Not analyzed yet.</p>
        <p v-if="aiState === 'queued' && log.analysisDueAt" class="muted" aria-live="polite">
          An automatic suggestion is on its way at {{ formatClock(log.analysisDueAt) }}.
        </p>
        <p v-if="aiState === 'idle' && log.analysisError" class="form-error" role="alert">{{ log.analysisError }}</p>
        <p v-if="aiState === 'waiting'" class="muted" aria-live="polite">Analyzing this brew… this usually takes a few seconds.</p>
        <p v-if="aiState === 'slow'" class="muted" aria-live="polite">Still working on it. Check back in a minute.</p>
        <p v-if="aiState === 'error'" class="form-error" role="alert">{{ aiError }}</p>
        <p v-if="log.steeping" class="muted small">Still steeping: finish it first.</p>
        <p v-else-if="unrated && !analysis" class="muted small">Rate the brew first: the suggestion works from how it tasted.</p>
        <AiNoteField v-if="workspaces.canEdit && log.brewedBy?.id === auth.user?.id && aiAvailable && aiState !== 'waiting' && !unrated && !log.steeping" id="analysis-note" v-model="aiNote" />
        <button
          v-if="workspaces.canEdit && aiAvailable && aiState !== 'waiting' && !unrated && !log.steeping"
          class="btn btn-secondary"
          type="button"
          @click="analyze"
        >
          {{ aiButtonLabel }}
        </button>
        <button
          v-if="workspaces.canEdit && aiAvailable && aiState !== 'waiting' && !unrated && !log.steeping"
          class="btn-link small preview-link"
          type="button"
          @click="previewing = true"
        >
          Preview what's sent
        </button>
        <AiRequestDialog :open="previewing" :load="loadPreview" preview @close="previewing = false" />
      </section>
    </template>
  </main>

  <ConfirmDialog :open="confirmingDelete" title="Delete this brew?" @cancel="confirmingDelete = false">
    <p v-if="!hasServings">This brew log and its AI suggestions will be permanently deleted.</p>
    <template v-else>
      <p>This batch, its AI suggestions and every serving poured from it will be permanently deleted:</p>
      <p v-if="deleteServings === null && !deleteError" class="muted" aria-live="polite">Checking its servings…</p>
      <ul v-else-if="deleteServings" class="warnings">
        <li>{{ servingsWarning }}</li>
      </ul>
      <label class="checkbox">
        <input v-model="understood" type="checkbox" />
        I understand
      </label>
    </template>
    <p v-if="deleteError" class="form-error" role="alert">{{ deleteError }}</p>
    <template #actions>
      <button class="btn btn-danger" type="button" :disabled="deleting || !deleteReady" @click="remove">Delete brew</button>
      <button class="btn btn-secondary" type="button" :disabled="deleting" @click="confirmingDelete = false">Cancel</button>
    </template>
  </ConfirmDialog>
</template>

<style scoped>
.warnings {
  margin: var(--space-2) 0;
  padding-left: var(--space-4);
}
.checkbox {
  margin-top: var(--space-2);
}
.preview-link {
  align-self: flex-start;
}
.steeping-note {
  margin: var(--space-1) 0 0;
  color: var(--brand);
}
.batch-note {
  margin: 0;
  color: var(--brand);
}
.flavor-chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.flavor-chips .badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-size: 0.8rem;
}
.flavor-chips .swatch {
  width: 0.6rem;
  height: 0.6rem;
  border-radius: 50%;
}
.quick-rate h2 {
  font-size: 1.15rem;
  margin: 0;
}
.quick-rate .tasting {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: var(--space-2) var(--space-3);
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
h1 {
  font-size: 1.4rem;
}
h2 {
  font-size: 1.05rem;
}
p {
  margin: 0;
}
.back {
  font-weight: 600;
  text-decoration: none;
  align-self: flex-start;
  min-height: var(--tap);
  display: inline-flex;
  align-items: center;
}
.details {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--space-3);
  margin: 0;
}
.details dt {
  font-size: 0.8rem;
  color: var(--text-muted);
  text-transform: uppercase;
}
.details dd {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.notes {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.notes p {
  white-space: pre-wrap;
}
.actions {
  display: flex;
  justify-content: flex-end;
  margin: 0 calc(-1 * var(--space-2)) calc(-1 * var(--space-2));
}
.buttons {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
