<script setup lang="ts">
// The brew flow: set up (bean, recipe, AI starting point) -> timer -> log -> saved
// (+ optional AI suggestion for next time). docs/api/README.md §6/§8,
// docs/timer_architecture.md.
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import { beansApi } from '../api/beans';
import { analysisApi, brewLogsApi, suggestionsApi } from '../api/brews';
import { ApiError, errorMessage } from '../api/client';
import { recipesApi } from '../api/recipes';
import { workspacesApi } from '../api/workspaces';
import { MAX_SUGGEST_BREWS, SUGGEST_ALTERNATIVES, type AlternativeKind, type Bean, type BrewLog, type Recipe, type BrewerMethod, type SuggestionBatch, type SuggestionRequest, type SuggestSource, type SuggestedAlternative } from '../api/types';
import AnalysisCard from '../components/AnalysisCard.vue';
import FilterBar from '../components/FilterBar.vue';
import SuggestHistory from '../components/SuggestHistory.vue';
import AiNoteField from '../components/AiNoteField.vue';
import FeedbackDialog, { type FeedbackPart } from '../components/FeedbackDialog.vue';
import AiRequestDialog from '../components/AiRequestDialog.vue';
import RepeatBrewPicker from '../components/RepeatBrewPicker.vue';
import FridgeCard from '../components/FridgeCard.vue';
import RecapBanner from '../components/RecapBanner.vue';
import WhatsNewCard from '../components/WhatsNewCard.vue';
import { type Amounts, brewTargets, repeatAmounts, repeatLabel, repeatMissing, repeatPlan } from '../lib/repeatBrew';
import { rememberedSize, rememberedTools, rememberKeyFor, stillActive, storedSize, storedTools, type Remembered } from '../lib/rememberSetup';
import { grindersApi } from '../api/grinders';
import { vesselsApi } from '../api/vessels';
import { waterProfilesApi } from '../api/waterProfiles';
import { prepToolsApi } from '../api/prepTools';
import { brewProblemsApi } from '../api/brewProblems';
import { guestsApi } from '../api/guests';
import { defaultWaterProfileId } from '../lib/water';
import { expectedEy } from '../lib/extraction';
import { brewerMethodsApi } from '../api/brewerMethods';
import { brewersApi } from '../api/brewers';
import { drinksApi } from '../api/drinks';
import { drinkCategoriesApi } from '../api/drinkCategories';
import { ingredientLine } from '../lib/drinks';
import {
  brewable,
  brewerOptions,
  decodeItem,
  decodeWhat,
  encodeDrink,
  itemOptions,
  itemValues,
  NO_RECIPE,
  pickBrewer,
  pickRecipe,
  recipeOptions,
  validItem,
  validWhat,
  whatOptions,
  methodKind,
  setupMissing,
  switchPlan,
} from '../lib/brewChoice';
import type { Brewer, BrewProblem, Drink, DrinkCategory, Experiment, ExperimentOption, Grinder, Guest, Mark, MethodKind, PrepTool, RememberKey, ServingUnit, Vessel, WaterProfile } from '../api/types';
import { experimentsApi } from '../api/experiments';
import { optionName, stepGrind } from '../lib/experiments';
import { METHOD_KINDS } from '../lib/equipment';
import { grinderCanDo, grinderChoices, grinderStartingPoint, startPointLabel } from '../lib/grinderStart';
import { convertSize, defaultSize, formatSize, SERVING_UNITS, sizeFactor, type Size } from '../lib/servings';
import AppHeader from '../components/AppHeader.vue';
import BrewFields from '../components/BrewFields.vue';
import QuickEntryDialog from '../components/QuickEntryDialog.vue';
import { quickSteps } from '../lib/quickEntry';
import BrewTimer from '../components/BrewTimer.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import FinishDrinkCard from '../components/FinishDrinkCard.vue';
import { useBrewSessionStore } from '../stores/brewSession';
import { afterPrep, formatMark, heldSec } from '../lib/marks';
import { applyFinishOffset, finishOffsetFor, formatFinishOffset } from '../lib/finishOffset';
import { recipePrep, toolsFor } from '../lib/prepTools';
import { finishSpread, formatFinishWindow, parseFinishWindow, splitPrep, stepTitle } from '../lib/steps';
import { useAnalysis } from '../composables/useAnalysis';
import { formatClock } from '../lib/analysisStatus';
import { emptyDraft, parseBrewDraft, setVessel } from '../lib/brewDraft';
import { firstActiveVessel } from '../lib/vessels';
import { hoursText, isColdStyle, isLongStyle, parseSteepWindow, STEEP_TEMPS, steepWindowText } from '../lib/coldBrew';
import type { BrewLogInput, Reminder } from '../api/brews';
import { notificationsApi } from '../api/notifications';
import { canRemind, formatDelay } from '../lib/notifications';
import { useAuthStore } from '../stores/auth';
import { DEFAULT_PREFERENCES } from '../composables/usePreferences';
import { grinderRetentionText } from '../lib/grinderRetention';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import { batchSuffix, beanLabel as pickerLabel, inBrewPicker, restReady, restingUntil, roastAgeDays } from '../lib/beans';
import { formatDay, formatDoseLine, formatGrams, formatGrind, formatListDay, formatTime, formatWhen } from '../lib/format';
import { ALTERNATIVE_LABELS, BEAN_FILTER_LABELS, CONFIDENCE_LABELS, chooseGrind, filtersSummary, filtersToSource, findingTitles, heldForRatio, matchesSummary, METHOD_FILTER_LABELS, SUGGEST_SOURCE_LABELS, sourceNeeds, sourceToFilters, type SuggestFilters, startingParameters, suggestionFitsGrinder, withRoute, type GrindSource, type RouteValues, type StartingParameters, keptOverSuggestion } from '../lib/suggest';
import { useParameterSuggestion } from '../composables/useParameterSuggestion';
import { useAiAvailable } from '../composables/useAiAvailable';
import { useWorkspaceStore } from '../stores/workspace';
import { useChatProposalStore } from '../stores/chatProposal';
import type { ChatBrewProposal } from '../api/chats';
import { brewerRetention, brewRetention, estimateYield, factorText, linkRatio, ratioText as formatRatio, ratioWater, ROAST_LEVELS, SCALE_SLIDER, scaleBatch, scaleShot, scaleSteps, scaleStepTimes, shiftStepTemps, shiftWindow, sliderDose, sliderPosition, waterShare, yieldMismatch, type MeasuredBrew, type ScaleField } from '../lib/scale';
import { loadBrewerMeasured, toMeasured } from '../lib/brewerRetention';
import { formatTemp, formatTempChange, parseTemp, tempText, TEMPERATURE_LABELS, VOLUME_LABELS, volumeUnits } from '../lib/units';
import { usePreferences } from '../composables/usePreferences';
import TimeInput from '../components/TimeInput.vue';

// 'steep': starting a long cold brew (a checklist, then it's saved steeping).
type Stage = 'setup' | 'timing' | 'log' | 'steep' | 'saved';

const workspaces = useWorkspaceStore();
const aiAvailable = useAiAvailable();
const route = useRoute();
const router = useRouter();
const { prefs, settings, temperatureUnit, recipeRoastLevel, aiHidden } = usePreferences();
const stage = ref<Stage>('setup');
const stepTempsFollow = ref(false);
const brewTempShift = ref<number | null>(null); // as this brew left setup
const loading = ref(true);
const loadError = ref('');
const beans = ref<Bean[]>([]);
const recipes = ref<Recipe[]>([]);
const grinders = ref<Grinder[]>([]);
const waterProfiles = ref<WaterProfile[]>([]);
const vessels = ref<Vessel[]>([]);
const prepTools = ref<PrepTool[]>([]);
const problems = ref<BrewProblem[]>([]);
const guests = ref<Guest[]>([]); // who a brew can be for (docs/api/guests.md §2d)
const brewers = ref<Brewer[]>([]);

// Setup
const beanId = ref('');
const recipeId = ref('');
// Category → Drink → Brewer → Recipe (lib/brewChoice.ts): e.g. Specialty
// Drinks → The Atlas → V60 or Chemex, or Pour Over → Just pour over → V60;
// then one of the brewer's recipes (a drink's default preselected;
// docs/api/drinks.md §5c). Or no recipe.
const drinks = ref<Drink[]>([]);
const categories = ref<DrinkCategory[]>([]);
const methods = ref<BrewerMethod[]>([]); // names and order for "What are you making?"
const what = ref(NO_RECIPE); // a brew method or a drink category
const item = ref(''); // a drink, or the method's plain brew (set by itself)
const brewerId = ref('');
const options = computed(() => brewable(brewers.value, drinks.value));
const whatList = computed(() => whatOptions(options.value, categories.value, methods.value));
const whatChoice = computed(() => decodeWhat(what.value));
const items = computed(() => itemOptions(options.value, whatChoice.value));
// The chosen drink category (null for a method or "Something else").
const chosenCategory = computed(() => (whatChoice.value?.kind === 'category' ? (whatList.value.find((x) => x.value === what.value) ?? null) : null));
const chosen = computed(() => decodeItem(item.value));
const drink = computed(() => {
  const c = chosen.value;
  return c?.kind === 'drink' ? (drinks.value.find((d) => d.id === c.id) ?? null) : null;
});
// The kind of coffee being made: the plain brew's, or the drink's.
const itemKind = computed<MethodKind | null>(() => (chosen.value?.kind === 'plain' ? methodKind(options.value, chosen.value.method) : (drink.value?.kind ?? null)));
const brewerList = computed(() => brewerOptions(options.value, chosen.value, drinks.value));
const recipeChoices = computed(() => recipeOptions(brewerId.value || null, recipes.value));
// Drinks name their kind when a category mixes them ("The Atlas · pour over").
const mixedKinds = computed(() => new Set(items.value.drinks.map((d) => d.drink.kind)).size > 1);
const drinkLabel = (d: Drink) => (mixedKinds.value ? `${d.name} · ${METHOD_KINDS[d.kind].label.toLowerCase()}` : d.name);
watch(what, (value) => {
  remember('brewWhat', value);
  item.value = validItem(item.value || recall('brewItem'), itemValues(items.value)); // the last one, else the first
});
watch(item, (value) => {
  remember('brewItem', value);
  const kind = itemKind.value;
  brewerId.value = pickBrewer(brewerList.value, drink.value, recipes.value, kind ? recall(`brewBrewer.${kind}`) : null, brewerId.value);
  recipeId.value = pickRecipe(recipeChoices.value, drink.value, recallRecipe(), recipeId.value);
});
watch(brewerId, (id) => {
  const kind = itemKind.value;
  if (id && kind) remember(`brewBrewer.${kind}`, id); // the last brewer used for this kind
  recipeId.value = pickRecipe(recipeChoices.value, drink.value, recallRecipe(), recipeId.value);
  draft.toolIds = startingTools();
  setVessel(draft, newBrewVessel()); // the brewer's default, with no recipe or the same one
});
// The last recipe used on each brewer.
const recallRecipe = () => (brewerId.value ? recall(`brewRecipe.${brewerId.value}`) : null);
watch(recipeId, (id) => {
  if (id && recipes.value.some((r) => r.id === id && r.brewer.id === brewerId.value)) remember(`brewRecipe.${brewerId.value}`, id);
});
// Drink size (lib/servings.ts): starts at the drink's default (or the last; startSize); a bigger or
// smaller one scales the ingredients and, on a filter method, the batch. An
// espresso shot stays as the recipe says.
const baseSize = computed(() => defaultSize(drink.value));
const sizeText = ref('');
const sizeUnit = ref<ServingUnit>('fl_oz');
const madeSize = computed<Size | null>(() => {
  const n = amount(sizeText.value);
  return baseSize.value && n > 0 && n <= 2000 ? { size: Math.round(n * 10) / 10, unit: sizeUnit.value } : null;
});
const sizeScale = computed(() => sizeFactor(madeSize.value, baseSize.value));
function resetSize(): void {
  const b = baseSize.value;
  sizeText.value = b ? formatGrams(b.size) : '';
  sizeUnit.value = b?.unit ?? 'fl_oz';
}
// A drink starts at the size last made of it, if remembered, else its default.
function startSize(): void {
  const saved = drink.value && baseSize.value ? rememberedSize(recall(`size.${drink.value.id}`)) : null;
  if (!saved) return resetSize();
  sizeText.value = formatGrams(saved.size);
  sizeUnit.value = saved.unit;
}
watch(baseSize, () => {
  startSize();
  sizeToBatch();
});
function setSize(event: Event): void {
  sizeText.value = (event.target as HTMLInputElement).value;
  sizeToBatch();
}
function setSizeUnit(unit: ServingUnit): void {
  const s = madeSize.value;
  if (s) sizeText.value = formatGrams(convertSize(s, unit).size);
  sizeUnit.value = unit;
}
// A filter batch follows the size: water = the recipe's water × the factor.
function sizeToBatch(): void {
  const r = recipe.value;
  if (!r || espresso.value || r.targetWaterGrams === null) return;
  if (sizeScale.value === 1) resetBatch();
  else lead.value = { field: 'water', text: formatGrams(Math.round(r.targetWaterGrams * sizeScale.value)) };
}
const bean = computed(() => beans.value.find((b) => b.id === beanId.value) ?? null);
// A resting bean offered in the picker (docs/api/beans.md §4, "Resting"): brewing it is fine, just early.
const beanRestingUntil = computed(() => (bean.value ? restingUntil(bean.value) : null));
watch(beanId, (id) => remember('beanId', id));
const recipe = computed(() => recipes.value.find((r) => r.id === recipeId.value) ?? null);
// "Suggest parameters" (docs/api/analysis.md §8b): values for this brew from
// the earlier brews picked (which, and how many), filled in when they come.
const suggester = useParameterSuggestion();
const suggestion = computed(() => (suggester.suggestion.value ? startingParameters(suggester.suggestion.value) : null));
// "Follows …" names a workspace finding by its title; another person's own
// finding isn't called yours (docs/api/research.md §1f, SEC-04).
const wsFindingTitles = ref<Record<string, string>>({});
watch(suggestion, async (s) => {
  const ws = workspaces.current?.id;
  if (!ws || !s?.routes.some((r) => r.findings.some((k) => k.startsWith('own.')))) return;
  try {
    wsFindingTitles.value = Object.fromEntries((await workspacesApi.research(ws)).research.own.map((f) => [f.id, f.title]));
  } catch {
    // The labels fall back to the generic ones.
  }
});
const routeFindings = (keys: readonly string[]) => findingTitles(keys, { workspace: wsFindingTitles.value, mine: !!auth.user && suggester.suggestion.value?.requestedBy === auth.user.id });
// A route's values go into the brew only once its "Use these values" is
// tapped; the brew then records the suggestion and route it came from.
const usedRoute = ref<number | null>(null);
const suggestionUsed = computed(() => usedRoute.value !== null);
const usedSuggestion = computed(() => (suggestion.value && usedRoute.value !== null ? withRoute(suggestion.value, usedRoute.value) : null));
function suggestionLink(): { suggestionId: string; suggestionRoute: number } | Record<string, never> {
  const p = usedSuggestion.value;
  return p && usedRoute.value !== null ? { suggestionId: p.id, suggestionRoute: usedRoute.value } : {};
}

// Espresso recipes record dose → shot weight instead of water (docs/api/brew-logs.md §6).
const espresso = computed(() => recipe.value?.brewer.kind === 'espresso');
// The recipe as a filter recipe (it has water), for batch scaling.
const filterRecipe = computed(() => {
  const r = recipe.value;
  return r && r.targetWaterGrams !== null
    ? { targetDoseGrams: r.targetDoseGrams, targetWaterGrams: r.targetWaterGrams, targetIceGrams: r.targetIceGrams, expectedYieldGrams: r.expectedYieldGrams }
    : null;
});
// ...or as an espresso recipe (it has a target shot weight).
const shotRecipe = computed(() => {
  const r = recipe.value;
  return r && espresso.value && r.expectedYieldGrams !== null
    ? { targetDoseGrams: r.targetDoseGrams, expectedYieldGrams: r.expectedYieldGrams }
    : null;
});

// Brew details: pre-filled from the recipe / suggestion, edited in the log form.
const draft = reactive(emptyDraft());
// A drink with ingredients is tasted twice: the brew (if tried on its own) and the drink.
const drinkTasting = computed(() => !!drink.value?.ingredients.length);
const parsed = computed(() =>
  parseBrewDraft(draft, recipe.value?.brewer.kind ?? null, drinkTasting.value, temperatureUnit.value, grinders.value.find((g) => g.id === draft.grinderId) ?? null),
);

onMounted(async () => {
  const ws = workspaces.current?.id;
  if (!ws) return;
  try {
    const [b, r, g, m, d, c, w, t, bm, bp, ve, gu] = await Promise.all([
      beansApi.list(ws),
      recipesApi.list(ws),
      grindersApi.list(ws),
      brewersApi.list(ws),
      drinksApi.list(ws),
      drinkCategoriesApi.list(ws),
      waterProfilesApi.list(ws),
      prepToolsApi.list(ws),
      brewerMethodsApi.list(ws).catch(() => ({ methods: [] })), // brewers then group by kind
      brewProblemsApi.list(ws).catch(() => ({ problems: [] })), // without it, no problems checklist
      vesselsApi.list(ws),
      guestsApi.list(ws).catch(() => ({ guests: [] as Guest[] })), // without it, who it's for isn't asked
    ]);
    vessels.value = ve.vessels;
    guests.value = gu.guests;
    problems.value = bp.problems;
    methods.value = bm.methods;
    drinks.value = d.drinks;
    categories.value = c.categories;
    // Archived beans can't be brewed, nor resting ones unless offered (§4).
    beans.value = b.beans.filter((bean) => inBrewPicker(bean, prefs.value.restingInBrewPickerDefault));
    recipes.value = r.recipes;
    grinders.value = g.grinders;
    waterProfiles.value = w.waterProfiles;
    prepTools.value = t.tools;
    draft.waterProfileId = newBrewWater();
    setVessel(draft, newBrewVessel());
    brewers.value = m.brewers;
    beanId.value = stillActive(recall('beanId'), beans.value) ?? (beans.value.length === 1 ? (beans.value[0]?.id ?? '') : '');
    const saved = recall('grinderId');
    if (saved && activeGrinders.value.some((x) => x.id === saved)) draft.grinderId = saved;
    what.value = validWhat(recall('brewWhat'), whatList.value); // the last choice, if it's still offered
  } catch (err) {
    loadError.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
  void loadRecent();
  // "Brew again" from the journal: /brew?repeat=<id>, filled once the
  // remembered choices above have settled. The query is dropped after.
  const repeatId = typeof route.query.repeat === 'string' ? route.query.repeat : null;
  if (repeatId && !loadError.value) {
    await nextTick();
    try {
      const { brewLog } = await brewLogsApi.get(ws, repeatId);
      // Only your own brews repeat (the picker and buttons offer no others).
      if (brewLog.brewedBy?.id === auth.user?.id) await applyRepeat(brewLog);
      else repeatError.value = 'Only your own brews can be repeated.';
    } catch (err) {
      repeatError.value = `Couldn't load that brew to repeat: ${errorMessage(err)}`;
    }
    void router.replace({ name: 'brew' });
  }
  // A chat proposal (docs/api/chat.md §12, "Proposals"): /brew?proposal,
  // handed over by the card. Gone after a reload, so setup starts as usual.
  if (route.query.proposal !== undefined) {
    const proposal = chatProposals.take('brew');
    if (proposal && !loadError.value) {
      await nextTick();
      await applyProposal(proposal);
    }
    void router.replace({ name: 'brew' });
  }
  // An experiment's cup (docs/api/experiments.md §6d): /brew?experiment=<id>&option=<key>.
  const expId = typeof route.query.experiment === 'string' ? route.query.experiment : null;
  const optionKey = typeof route.query.option === 'string' ? route.query.option : null;
  if (expId && optionKey && !loadError.value) {
    try {
      const { experiment } = await experimentsApi.get(ws, expId);
      const option = experiment.options.find((o) => o.key === optionKey);
      if (experiment.userId !== auth.user?.id) experimentError.value = 'Only your own experiments can be brewed for.';
      else if (experiment.status !== 'open') experimentError.value = 'That experiment is finished. Reopen it to brew for it.';
      else if (!option) experimentError.value = 'That experiment has no such option.';
      else {
        await nextTick();
        await applyExperiment(experiment, option);
      }
    } catch (err) {
      experimentError.value = `Couldn't load that experiment: ${errorMessage(err)}`;
    }
    void router.replace({ name: 'brew' });
  }
});

// Recipe targets are the default starting point. Recipes are grinder-neutral,
// so their grind target is only a placeholder; the grind comes from chooseGrind.
watch(recipe, (r) => {
  draft.dose = r ? formatGrams(r.targetDoseGrams) : '';
  draft.water = r?.targetWaterGrams != null ? formatGrams(r.targetWaterGrams) : '';
  draft.ice = r?.targetIceGrams != null ? formatGrams(r.targetIceGrams) : '';
  draft.yieldGrams = ''; // measured after brewing
  draft.temp = tempText(r?.targetTempC, temperatureUnit.value);
  stepTempsFollow.value = r?.stepTempsFollowBrew ?? false;
  // Cold styles: where it steeps and how it's served, as the recipe says.
  draft.steepTemp = r?.steepTemp ?? '';
  draft.dilution = r?.dilutionRatio != null ? String(r.dilutionRatio) : '';
  draft.dilutedWith = r?.dilutionWith ?? '';
  resetWindow(r);
  resetBatch();
  sizeToBatch(); // a resized drink keeps its size with the new recipe
  // The recipe's default grinder, if it's still in use; else keep the current
  // (last used) one.
  const preferred = r?.defaultGrinderId;
  if (preferred && activeGrinders.value.some((x) => x.id === preferred)) draft.grinderId = preferred;
  setVessel(draft, newBrewVessel());
  draft.toolIds = startingTools();
  suggester.reset(); // a suggestion is for the recipe it was asked with
});

// Batch size (docs/features.md): the ratio defaults to the recipe's.
// - Filter: typing the dose or the water keeps the other and changes the
//   ratio; typing the ratio changes the water (the dose stays); a yield
//   (g or fl oz) sets both at the ratio.
// - Espresso: the dose moves the shot weight at the ratio; the shot weight
//   changes the ratio (the dose stays); the ratio moves the shot weight.
// Whatever was typed last is held. Pour targets scale with the water.
// - Flash chilled (docs/api/recipes.md §5): the ratio counts the ice, which
//   keeps its share of the water + ice as the batch scales.
const lead = ref<{ field: ScaleField; text: string }>({ field: 'dose', text: '' });
// null = the recipe's ratio. value is exact; text is what the box shows.
const ratio = ref<{ text: string; value: number } | null>(null);
// The hot water's share of water + ice (lib/scale.ts waterShare); null = the recipe's.
const share = ref<number | null>(null);
function resetBatch(): void {
  lead.value = { field: 'dose', text: recipe.value ? formatGrams(recipe.value.targetDoseGrams) : '' };
  ratio.value = null;
  share.value = null;
}
const shareNow = computed(() => share.value ?? (filterRecipe.value ? waterShare(filterRecipe.value.targetWaterGrams, filterRecipe.value.targetIceGrams) : 1));
function setLead(field: ScaleField, event: Event): void {
  setLeadText(field, (event.target as HTMLInputElement).value);
}
// Water or ice typed in the log form below (not by the batch): the batch
// keeps that split from then on, so the typed ice isn't thrown away. Ice
// emptied there means none this time.
function adoptTypedSplit(): void {
  const b = batch.value;
  const water = num(draft.water);
  const ice = num(draft.ice);
  if (!b || water === null || !(water > 0)) return;
  if (water !== b.water || ice !== b.ice) share.value = waterShare(water, ice);
}
function setLeadText(field: ScaleField, text: string): void {
  // The amount held is the last valid one (draft follows the batch/shot).
  // Filter ratios are water + ice per gram: the ice follows the water.
  if (!espresso.value) adoptTypedSplit();
  const water = num(draft.water);
  const linked =
    !espresso.value && field === 'dose'
      ? linkRatio('dose', amount(text), water === null ? null : ratioWater(water, num(draft.ice)))
      : !espresso.value && field === 'water'
        ? linkRatio('water', amount(text) / shareNow.value, num(draft.dose))
        : espresso.value && field === 'yield'
        ? linkRatio('yield', amount(text), num(draft.dose))
        : null;
  if (linked !== null) ratio.value = { text: formatRatio(linked), value: linked };
  lead.value = { field, text };
}
function setRatio(event: Event): void {
  const text = (event.target as HTMLInputElement).value;
  if (!espresso.value) adoptTypedSplit();
  ratio.value = { text, value: amount(text) };
}
// The scale slider (lib/scale.ts SCALE_SLIDER): the dose as a multiple of
// the recipe's, at the ratio as it is (a typed dose keeps the water
// instead). It sets the batch, not the drink size.
const scaleRecipeDose = computed(() => (filterRecipe.value ?? shotRecipe.value)?.targetDoseGrams ?? null);
const scaleDose = computed(() => batch.value?.dose ?? shot.value?.dose ?? null);
function setScale(event: Event): void {
  const d0 = scaleRecipeDose.value;
  if (d0 === null) return;
  if (!espresso.value) adoptTypedSplit();
  lead.value = { field: 'dose', text: formatGrams(sliderDose(Number((event.target as HTMLInputElement).value), d0)) };
}
const num = (text: string): number | null => {
  const n = amount(text);
  return Number.isFinite(n) ? n : null;
};
// Weighed before the timer: the grounds out are the dose, so they fill it in
// (as a typed dose: the water stays and the ratio changes). Without a
// recipe there's no batch, so the dose is set directly.
function setGroundOut(event: Event): void {
  const text = (event.target as HTMLInputElement).value;
  draft.groundOut = text;
  if (num(text) === null) return;
  if (filterRecipe.value || shotRecipe.value) setLeadText('dose', text);
  else draft.dose = text;
}
// Optional setup fields the workspace hides (Settings → Fields). Setup is
// always a new brew, so nothing recorded needs revealing.
const { show } = useFieldVisibility();
// The prep checklist on setup (docs/api/prep-tools.md §3d): the same ticks
// as the log form's, so they carry over and can still be changed there.
const setupTools = computed(() => (show('brew.prepTools') ? toolsFor(prepTools.value, { kind: recipe.value?.brewer.kind ?? null, brewerId: recipe.value?.brewer.id ?? null }, draft.toolIds) : []));
// Shown while typing, except mid-number ("2.").
const setupGrindError = computed(() => (draft.grind.trim().endsWith('.') ? '' : (parsed.value.errors.grind ?? '')));
const setupRetention = computed(() => grinderRetentionText(num(draft.beanIn), num(draft.groundOut)));
// A positive decimal, allowing a trailing "." while typing.
function amount(text: string): number {
  const t = text.trim().replace(',', '.');
  return t && /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : Number.NaN;
}

// Your measured yields for this bean + recipe give the best retention figure.
const measured = ref<MeasuredBrew[]>([]);
let measuredRequest = 0;
async function loadMeasured(): Promise<void> {
  const ws = workspaces.current?.id;
  const request = ++measuredRequest; // ignore answers to superseded choices
  let list: MeasuredBrew[] = [];
  if (ws && beanId.value && recipeId.value) {
    try {
      const { brewLogs } = await brewLogsApi.list(ws, { beanId: beanId.value, limit: 50 });
      list = toMeasured(brewLogs.filter((l) => l.recipe?.id === recipeId.value)).slice(0, 10);
    } catch {
      list = []; // the estimate falls back to roast level
    }
  }
  if (request === measuredRequest) measured.value = list;
}
watch([beanId, recipeId], () => void loadMeasured());

// What the log form's nudge buttons fill in on an empty box (lib/nudge.ts,
// docs/api/auth.md §1 nudgeButtons): your past brews give the extraction to
// expect TDS and Brix from, and this recipe's last time and temperature
// when it has no target. Only loaded when one of those buttons is on.
const myBrews = ref<BrewLog[]>([]);
const myRecipeBrews = ref<BrewLog[]>([]);
let myBrewsRequest = 0;
const nudgesNeedHistory = computed(() => (prefs.value.nudgeButtons ?? []).some((k) => k === 'tds' || k === 'brix' || k === 'time' || k === 'temp'));
async function loadMyBrews(): Promise<void> {
  const ws = workspaces.current?.id;
  const request = ++myBrewsRequest;
  let all: BrewLog[] = [];
  let forRecipe: BrewLog[] = [];
  if (ws && recipeId.value && nudgesNeedHistory.value) {
    try {
      [all, forRecipe] = await Promise.all([
        brewLogsApi.list(ws, { mine: true, limit: 100 }).then((r) => r.brewLogs),
        brewLogsApi.list(ws, { mine: true, recipeId: recipeId.value, limit: 50 }).then((r) => r.brewLogs),
      ]);
    } catch {
      all = []; // the buttons fall back to the defaults
      forRecipe = [];
    }
  }
  if (request === myBrewsRequest) {
    myBrews.value = all;
    myRecipeBrews.value = forRecipe;
  }
}
watch([recipeId, nudgesNeedHistory], () => void loadMyBrews());
const nudgeEy = computed(() =>
  expectedEy([...myRecipeBrews.value, ...myBrews.value.filter((l) => l.recipeId !== recipeId.value)], {
    recipeId: recipeId.value || null,
    methodKind: recipe.value?.brewer.kind ?? null,
    espresso: espresso.value,
  }),
);
const lastRecipeBrew = computed(() => myRecipeBrews.value.find((l) => !l.steeping) ?? null);
const nudgeTimeSec = computed(() => {
  const r = recipe.value;
  if (r?.expectedFinishMinSec != null && r.expectedFinishMaxSec != null) return Math.round((r.expectedFinishMinSec + r.expectedFinishMaxSec) / 2);
  return lastRecipeBrew.value?.actualTimeSec ?? null;
});
const nudgeTempC = computed(() => recipe.value?.targetTempC ?? lastRecipeBrew.value?.actualTempC ?? null);

// Then the brewer's own figure (docs/api/brewers.md §3): typed, or learned
// from its measured brews with any bean or recipe.
const retentionBrewer = computed(() => (filterRecipe.value ? (brewers.value.find((b) => b.id === recipe.value?.brewer.id) ?? null) : null));
const brewerMeasured = ref<MeasuredBrew[]>([]);
let brewerRequest = 0;
watch(
  () => retentionBrewer.value?.id ?? null,
  async (id) => {
    const ws = workspaces.current?.id;
    const request = ++brewerRequest;
    const list = ws && id ? await loadBrewerMeasured(ws, id) : [];
    if (request === brewerRequest) brewerMeasured.value = list;
  },
  { immediate: true },
);
const brewerInput = computed(() => (retentionBrewer.value ? { typed: retentionBrewer.value.groundsRetention, measured: brewerMeasured.value } : null));

// The recipe's yield is the estimate, but the brewer's brews point well away
// from it (a pressed OXO keeps far less than the roast default the recipe was
// estimated with): suggest updating the recipe, with its numbers as written.
const recipeYieldHint = computed(() => {
  const r = filterRecipe.value;
  const id = recipe.value?.id;
  const b = brewerRetention(brewerInput.value);
  if (retention.value.source.kind !== 'recipe' || !r || !id || r.expectedYieldGrams === null || !b) return null;
  const brewerYield = estimateYield(r.targetDoseGrams, ratioWater(r.targetWaterGrams, r.targetIceGrams), b.retention);
  if (!yieldMismatch(r.expectedYieldGrams, brewerYield)) return null;
  return { more: brewerYield > r.expectedYieldGrams, brewerYield, recipeYield: r.expectedYieldGrams, recipeId: id };
});

const retention = computed(() =>
  brewRetention({ roastLevel: bean.value?.roastLevel ?? null, recipeRoastLevel: recipeRoastLevel.value, recipe: filterRecipe.value, measured: measured.value, brewer: brewerInput.value }),
);
const customRatio = computed(() => ratio.value?.value);
const batch = computed(() => {
  if (!filterRecipe.value) return null;
  return scaleBatch(filterRecipe.value, { field: lead.value.field, value: amount(lead.value.text) }, retention.value.retention, customRatio.value, share.value ?? undefined);
});
const shot = computed(() => {
  const field = lead.value.field;
  if (!shotRecipe.value || (field !== 'dose' && field !== 'yield')) return null;
  return scaleShot(shotRecipe.value, { field, value: amount(lead.value.text) }, customRatio.value);
});
// Only when the amounts change: a new yield estimate (the measured retention
// loading) mustn't put back water or ice typed over in the log form.
watch(
  () => (batch.value ? `${batch.value.dose}|${batch.value.water}|${batch.value.ice}` : null),
  () => {
    const b = batch.value;
    if (!b) return;
    draft.dose = formatGrams(b.dose);
    draft.water = formatGrams(b.water);
    draft.ice = b.ice === null ? '' : formatGrams(b.ice);
  },
);
watch(shot, (s) => {
  if (s) draft.dose = formatGrams(s.dose);
});
// Setup can continue once there's a bean and the batch (or shot) makes
// sense; until then the buttons say what's missing. An empty category has
// nothing to brew yet ("Something else" logs without a recipe).
const setupMissingText = computed(() =>
  setupMissing({
    bean: !!bean.value,
    emptyCategory: !!chosenCategory.value?.empty,
    noRecipes: !!brewerId.value && !recipeChoices.value.length,
    sizeMissing: !!baseSize.value && !madeSize.value,
    batchInvalid: !!recipe.value && (espresso.value ? !shot.value : !batch.value),
    finishError: !longStyle.value && !!windowError.value.finish,
    steepError: longStyle.value && !!windowError.value.steep,
  }),
);
const setupReady = computed(() => !setupMissingText.value);
// The yield estimate in the person's volume unit(s) (fl oz, ml or both).
const yieldFields = computed(() =>
  volumeUnits(prefs.value.volumeUnit, prefs.value.showBothVolumes).map((u) => ({ field: (u === 'ml' ? 'yieldMl' : 'yieldOz') as ScaleField, label: VOLUME_LABELS[u] })),
);
function batchText(field: ScaleField): string {
  if (lead.value.field === field) return lead.value.text;
  if (espresso.value) return shot.value && (field === 'dose' || field === 'yield') ? formatGrams(shot.value[field]) : '';
  return batch.value ? formatGrams(batch.value[field]) : '';
}
const ratioShown = computed(() => {
  if (ratio.value !== null) return ratio.value.text;
  const r = filterRecipe.value ?? shotRecipe.value;
  if (!r) return '';
  const out = 'targetWaterGrams' in r ? ratioWater(r.targetWaterGrams, r.targetIceGrams) : r.expectedYieldGrams;
  return String(Math.round((out / r.targetDoseGrams) * 10) / 10);
});
const scaled = computed(() => {
  const r = recipe.value;
  if (!r) return false;
  if (espresso.value) {
    const s = shot.value;
    return !!s && (Math.abs(s.dose - r.targetDoseGrams) > 1e-9 || Math.abs(s.yield - (r.expectedYieldGrams ?? 0)) > 1e-9);
  }
  const b = batch.value;
  return !!b && (Math.abs(b.factor - 1) > 1e-9 || Math.abs(b.dose - r.targetDoseGrams) > 1e-9);
});
const retentionNote = computed(() => {
  const s = retention.value.source;
  if (s.kind === 'measured') return `from ${s.count === 1 ? 'your measured brew' : `${s.count} of your measured brews`} of this bean with this recipe`;
  const brewerName = retentionBrewer.value?.name ?? 'this brewer';
  if (s.kind === 'brewer') return `from ${s.count === 1 ? 'your measured brew' : `${s.count} of your measured brews`} with the ${brewerName}`;
  if (s.kind === 'brewerTyped') return `from the ${brewerName}'s grounds retention`;
  const roast = bean.value?.roastLevel
    ? `a ${ROAST_LEVELS[s.roastLevel].label.toLowerCase()} roast`
    : "a light roast (set the bean's roast level for a closer estimate)";
  return s.kind === 'recipe' ? `from the recipe's expected yield, adjusted for ${roast}` : `for ${roast}`;
});
// A deeper or shallower bed (more or less coffee) drains at a different speed.
const grindNote = computed(() => {
  if (espresso.value) return null; // a basket's dose range is narrow; dial in by taste instead
  const f = batch.value && recipe.value ? batch.value.dose / recipe.value.targetDoseGrams : 1;
  if (f >= 1.25) return 'Bigger batch than the recipe: a slightly coarser grind helps keep the brew time on target.';
  if (f <= 0.8) return 'Smaller batch than the recipe: a slightly finer grind helps keep the brew time on target.';
  return null;
});

// Grinders: pick from active ones, add inline, remember the last one per workspace.
const NEW_GRINDER = '__new__';
// The method being brewed: the recipe's brewer's, else the chosen coffee's.
// Grinders that can't grind for it are left out (docs/api/grinders.md §3b).
const brewKind = computed<MethodKind | null>(() => recipe.value?.brewer.kind ?? itemKind.value);
const activeGrinders = computed(() => grinders.value.filter((x) => !x.archivedAt && grinderCanDo(x, brewKind.value)));
// The picker also keeps the grinder already chosen (a repeat's, say).
const grinderPicks = computed(() => grinderChoices(grinders.value, brewKind.value, draft.grinderId));
const grinder = computed(() => grinders.value.find((x) => x.id === draft.grinderId) ?? null);
// A grinder picked earlier that can't do the new method is let go, unless
// it's the grinder of the brew being repeated.
watch(brewKind, (kind) => {
  const g = grinder.value;
  if (g && !grinderCanDo(g, kind) && repeatGrind.value?.grinderId !== g.id) draft.grinderId = '';
});
// The last brew's choices, remembered per workspace on this device; which
// ones is up to the person (Settings → Brew setup, lib/rememberSetup.ts).
const savedKey = (what: Remembered) => `brewlog.${what}.${workspaces.current?.id ?? ''}`;
const remembering = (key: RememberKey) => prefs.value.rememberSetup.includes(key);
function recall(what: Remembered): string | null {
  const key = rememberKeyFor(what);
  if (key && !remembering(key)) return null;
  try {
    return localStorage.getItem(savedKey(what));
  } catch {
    return null;
  }
}
function remember(what: Remembered, id: string): void {
  try {
    if (id) localStorage.setItem(savedKey(what), id);
  } catch {
    // Not remembering is fine.
  }
}

const newGrinderName = ref('');
const addingGrinder = ref(false);
const grinderError = ref('');
const newGrinderInput = ref<HTMLInputElement | null>(null);
async function onGrinderChange(): Promise<void> {
  if (draft.grinderId !== NEW_GRINDER) return;
  grinderError.value = '';
  await nextTick();
  newGrinderInput.value?.focus();
}
async function addGrinder(): Promise<void> {
  const ws = workspaces.current?.id;
  const name = newGrinderName.value.trim();
  if (!ws || !name) return;
  addingGrinder.value = true;
  grinderError.value = '';
  try {
    const { grinder: created } = await grindersApi.create(ws, name);
    grinders.value = [...grinders.value, created].sort((a, b) => a.name.localeCompare(b.name));
    draft.grinderId = created.id;
    newGrinderName.value = '';
  } catch (err) {
    grinderError.value =
      err instanceof ApiError && err.status === 409 ? 'That grinder already exists. Pick it from the list.' : errorMessage(err);
  } finally {
    addingGrinder.value = false;
  }
}

// Grind pre-fill: last setting for this grinder + recipe, else the suggestion's
// (same grinder only), else empty. Re-run whenever recipe or grinder changes.
const lastSetting = ref<{ grindSetting: number; grindRpm: number | null; timestamp: string } | null>(null);
// The grind of the brew being repeated, with the grinder and recipe it goes with.
const repeatGrind = ref<{ grinderId: string; recipeId: string; grind: string; rpm: string } | null>(null);
// The grind a chat proposal set, kept while its grinder and recipe are chosen.
const proposalGrind = ref<{ grinderId: string; recipeId: string; grind: string } | null>(null);
const grindSource = ref<GrindSource>('none');
let grindRequest = 0;
async function refreshGrind(): Promise<void> {
  const ws = workspaces.current?.id;
  const request = ++grindRequest; // ignore answers to superseded choices
  const grinderId = draft.grinderId === NEW_GRINDER ? '' : draft.grinderId;
  let last: { grindSetting: number; grindRpm: number | null; timestamp: string } | null = null;
  if (ws && grinderId && recipeId.value) {
    try {
      last = (await grindersApi.lastSetting(ws, grinderId, recipeId.value)).lastSetting;
    } catch {
      last = null; // pre-fill is a convenience; fall through
    }
  }
  if (request !== grindRequest) return;
  lastSetting.value = last;
  // A repeat keeps its brew's grind while its grinder and recipe are chosen.
  const kept = repeatGrind.value;
  if (kept && kept.grinderId === grinderId && kept.recipeId === recipeId.value) {
    draft.grind = kept.grind;
    draft.rpm = kept.rpm;
    grindSource.value = 'repeat';
    return;
  }
  const proposed = proposalGrind.value;
  if (proposed && proposed.grinderId === grinderId && proposed.recipeId === recipeId.value) {
    draft.grind = proposed.grind;
    draft.rpm = '';
    grindSource.value = 'proposal';
    return;
  }
  const choice = chooseGrind({
    lastSetting: remembering('grind') ? (last?.grindSetting ?? null) : null,
    suggestion: usedSuggestion.value,
    grinderId,
    recipe: recipe.value,
    grinder: grinder.value,
    kind: brewKind.value,
    style: recipe.value?.style?.brewsLike ?? null,
  });
  draft.grind = choice.value;
  grindSource.value = choice.source;
  // The speed goes with the setting it came with (variable-speed grinders).
  const rpm = choice.source === 'last' ? last?.grindRpm : choice.source === 'suggestion' ? usedSuggestion.value?.grindRpm : null;
  draft.rpm = rpm != null ? String(rpm) : '';
}
watch([recipeId, () => draft.grinderId], () => {
  if (draft.grinderId !== NEW_GRINDER) void refreshGrind();
});
// What the grinder's starting point was for: "cold brew", "espresso", "every method".
const grinderStartFor = computed(() => {
  const g = grinder.value;
  const start = g ? grinderStartingPoint(g, brewKind.value, recipe.value?.style?.brewsLike ?? null) : null;
  return startPointLabel(start?.point ?? null);
});
const grindPlaceholder = computed(() =>
  'e.g. 20',
);
// The grinder the suggestion was asked for, when it isn't the one chosen now.
const suggestedFor = computed(() => {
  const s = suggestion.value;
  if (!s || s.grindSetting === null || suggestionFitsGrinder(s, draft.grinderId === NEW_GRINDER ? '' : draft.grinderId)) return null;
  return grinders.value.find((g) => g.id === s.grinderId)?.name ?? 'another grinder';
});
watch(beanId, () => suggester.reset());

// Which earlier brews to send, as filters like Repeat a brew's: none is best
// match, falling back across recipes, brewers and similar beans. Each visit
// starts on the workspace's default (Settings → AI); a filter isn't kept.
const suggestFilters = reactive<SuggestFilters>({ bean: '', method: '' });
const suggestSource = computed<SuggestSource>(() => filtersToSource(suggestFilters));
const suggestFiltered = computed(() => suggestSource.value !== 'auto');
// Only mine (on by default, outside the filters, which Clear leaves alone):
// your own brews in the history and what's sent; off for a shop's shared history.
const onlyMine = ref(true);
function clearSuggestFilters(): void {
  Object.assign(suggestFilters, { bean: '', method: '' });
}
// The history panel: this bean on the recipe and brewer chosen now.
const historyBrewerId = computed(() => recipe.value?.brewer.id ?? (brewerId.value || null));
const suggestMax = ref(5);
const suggestAlts = ref<AlternativeKind[]>([]); // what else to suggest
watch(
  () => workspaces.current?.id,
  () => {
    Object.assign(suggestFilters, sourceToFilters(settings.value.suggestSource));
    const savedMax = Number(recall('suggestMax'));
    suggestMax.value = Number.isInteger(savedMax) && savedMax >= 1 && savedMax <= MAX_SUGGEST_BREWS ? savedMax : settings.value.suggestMaxBrews;
    const savedAlts = recall('suggestAlternatives'); // "none" when none were ticked
    suggestAlts.value = savedAlts === null ? [...settings.value.suggestAlternatives] : SUGGEST_ALTERNATIVES.filter((k) => savedAlts.split(',').includes(k));
  },
  { immediate: true },
);
// A source that needs a recipe or brewer can't run without one.
const suggestBlocked = computed(() => {
  if (!bean.value) return 'Choose a bean to ask the AI.';
  const needs = sourceNeeds(suggestSource.value);
  if (needs === 'recipe' && !recipe.value) return 'Pick a recipe to compare its brews.';
  if (needs === 'brewer' && !(recipe.value || brewerId.value)) return 'Pick a brewer to compare its brews.';
  return '';
});

function suggest(): void {
  const ws = workspaces.current?.id;
  const body = suggestBody();
  if (!ws || !body) return;
  remember('suggestMax', String(suggestMax.value));
  remember('suggestAlternatives', suggestAlts.value.join(',') || 'none');
  void suggester.ask(ws, body);
}
// What Suggest parameters asks with (and its preview, §8d).
function suggestBody(): SuggestionRequest | null {
  if (!bean.value || suggestBlocked.value) return null;
  return {
    beanId: bean.value.id,
    recipeId: recipe.value?.id ?? null,
    brewerId: recipe.value ? null : brewerId.value || null,
    grinderId: draft.grinderId && draft.grinderId !== NEW_GRINDER ? draft.grinderId : null,
    source: suggestSource.value,
    maxBrews: suggestMax.value,
    batch: plannedBatch(),
    note: suggestNote.value.trim() || undefined,
    alternatives: SUGGEST_ALTERNATIVES.filter((k) => suggestAlts.value.includes(k)),
    mine: onlyMine.value,
  };
}
// Something else the AI suggested, if it's still here to switch to.
function canSwitchTo(a: SuggestedAlternative): boolean {
  if (a.kind === 'bean') return beans.value.some((b) => b.id === a.id);
  return switchPlan(a.kind, a.id, { brewers: brewers.value, recipes: recipes.value, drink: drink.value }) !== null;
}
// Switches setup to it, as a repeat does (what → item → brewer → recipe).
// The values were for the setup before, so the suggestion goes: ask again.
async function switchTo(a: SuggestedAlternative): Promise<void> {
  if (a.kind === 'bean') {
    beanId.value = a.id;
  } else {
    const plan = switchPlan(a.kind, a.id, { brewers: brewers.value, recipes: recipes.value, drink: drink.value });
    if (!plan) return;
    what.value = plan.what;
    await nextTick();
    item.value = plan.item;
    await nextTick();
    brewerId.value = plan.brewerId;
    await nextTick();
    if (plan.recipeId) recipeId.value = plan.recipeId;
    await nextTick();
  }
  suggester.reset();
}
// One-off notes for the AI, this time only (docs/api/auth.md §1c).
const suggestNote = ref('');
const analyzeNote = ref('');
const previewing = ref<'suggest' | 'analysis' | null>(null);
async function loadPreview() {
  const ws = workspaces.current?.id;
  if (previewing.value === 'analysis') return savedLogId.value ? (await analysisApi.preview(savedLogId.value, analyzeNote.value.trim() || undefined)).request : null;
  const body = suggestBody();
  return ws && body ? (await suggestionsApi.preview(ws, body)).request : null;
}
// The batch as it stands: the barista's choice, which the AI keeps.
function plannedBatch(): SuggestionBatch {
  if (shotRecipe.value) return { doseGrams: shot.value?.dose ?? null, waterGrams: null, iceGrams: null, yieldGrams: shot.value?.yield ?? null };
  if (filterRecipe.value) return { doseGrams: batch.value?.dose ?? null, waterGrams: batch.value?.water ?? null, iceGrams: batch.value?.ice ?? null, yieldGrams: null };
  return { doseGrams: num(draft.dose), waterGrams: num(draft.water), iceGrams: num(draft.ice), yieldGrams: null };
}
// What was sent for the suggestion shown (docs/api/analysis.md §8c).
const showSent = ref(false);
async function loadSent() {
  const ws = workspaces.current?.id;
  const s = suggester.suggestion.value;
  return ws && s ? (await suggestionsApi.sent(ws, s.id)).request : null;
}
// A route's grind and temperature, shown before they're used.
function routeValues(p: RouteValues): string {
  const parts: string[] = [];
  if (p.grindSetting !== null) parts.push(`Grind ${formatGrind(p.grindSetting)}${p.grindRpm !== null ? ` at ${p.grindRpm} rpm` : ''}`);
  if (p.tempC !== null) parts.push(formatTemp(p.tempC, temperatureUnit.value));
  return parts.join(' · ');
}
// What the suggested ratio kept, for the card ("your 300 g of water").
const ratioKept = ref('');
// A new suggestion (or none) waits to be used; filling the brew in is a tap.
// By id: a vote saved on this one returns it again, and keeps the route used.
watch(() => suggestion.value?.id, () => {
  usedRoute.value = null;
  ratioKept.value = '';
});
// Likes and dislikes (§8b Feedback), in a dialog behind a small link, with
// Learn about me on (docs/api/auth.md §1d). Each saved vote returns the
// suggestion with it.
const canFeedback = computed(() => !!suggester.suggestion.value && !!workspaces.current && prefs.value.learnAboutMe);
const feedbackOpen = ref(false);
const feedbackSaving = ref(false);
const feedbackError = ref('');
const feedbackParts = computed((): FeedbackPart[] => {
  const s = suggester.suggestion.value;
  if (!s) return [];
  const routes = s.routes ?? [];
  const whole: FeedbackPart = { key: 'all', label: routes.length > 1 ? 'The suggestion as a whole' : 'This suggestion', vote: s.feedback?.suggestion?.vote ?? null, reason: s.feedback?.suggestion?.reason ?? '' };
  if (routes.length < 2) return [whole];
  return [whole, ...routes.map((r, i): FeedbackPart => ({ key: String(i), label: r.label, vote: s.feedback?.routes[i]?.vote ?? null, reason: s.feedback?.routes[i]?.reason ?? '' }))];
});
const feedbackMark = computed(() => {
  const f = suggester.suggestion.value?.feedback;
  const votes = [f?.suggestion, ...(f?.routes ?? [])].filter((v) => v);
  return votes.length ? votes.map((v) => (v!.vote === 'up' ? '👍' : '👎')).join('') : '';
});
async function saveFeedback(parts: FeedbackPart[]): Promise<void> {
  const s = suggester.suggestion.value;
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
      if (suggester.suggestion.value?.id === saved.id) suggester.suggestion.value = saved;
    }
    feedbackOpen.value = false;
  } catch (e) {
    feedbackError.value = errorMessage(e);
  } finally {
    feedbackSaving.value = false;
  }
}
function useSuggestion(route: number): void {
  const p = suggestion.value;
  if (!p) return;
  usedRoute.value = route;
  applySuggestion(withRoute(p, route));
}

function applySuggestion(p: StartingParameters): void {
  if (p.tempC !== null) draft.temp = tempText(p.tempC, temperatureUnit.value);
  ratioKept.value = p.ratio === null ? '' : applyRatio(p.ratio);
  repeatGrind.value = keptOverSuggestion(repeatGrind.value, p);
  proposalGrind.value = keptOverSuggestion(proposalGrind.value, p);
  void refreshGrind(); // the suggestion may now supply the grind
}
// A suggested ratio moves the batch around what's held (heldForRatio).
function applyRatio(r: number): string {
  if (shotRecipe.value || filterRecipe.value) {
    const held = heldForRatio({ espresso: !!shotRecipe.value, scaled: scaled.value, lead: lead.value.field });
    // The amount held now, from the batch as it stands (only dose or water switch).
    const now = held === 'dose' ? (shot.value ?? batch.value)?.dose : held === 'water' ? batch.value?.water : undefined;
    if (held !== lead.value.field && now !== undefined) lead.value = { field: held, text: formatGrams(now) };
  } else {
    // No recipe, so no batch: the water stays if there is one, else the dose.
    const water = num(draft.water);
    const dose = num(draft.dose);
    const ice = num(draft.ice) ?? 0;
    if (water !== null && water > 0) {
      draft.dose = formatGrams(Math.round(((water + ice) / r) * 10) / 10);
      return `${formatGrams(water)} g of water`;
    }
    if (dose !== null && dose > 0) {
      draft.water = formatGrams(Math.max(Math.round(dose * r - ice), 0));
      return `${formatGrams(dose)} g dose`;
    }
    return '';
  }
  ratio.value = { text: formatRatio(r), value: r };
  return heldText();
}
function heldText(): string {
  const { field, text } = lead.value;
  if (field === 'dose') return `${text} g dose`;
  if (field === 'water') return `${text} g of water`;
  if (field === 'yield') return `${text} g cup`;
  return field === 'yieldOz' ? `${text} fl oz cup` : `${text} ml cup`;
}

// Prep steps come first on the timer page, before Start (docs/api/recipes.md
// §5); the brew clock runs the brew steps after them.
const recipeSteps = computed(() => splitPrep(recipe.value?.steps ?? []));
// Pour targets follow the water; with the recipe's stepTimeScaling, the times
// of steps that scale do too, and the finish window moves by what they gain or lose
// (docs/api/recipes.md §5).
const timed = computed(() => {
  const factor = batch.value?.factor ?? 1;
  return scaleStepTimes(scaleSteps(recipeSteps.value.brew, factor), factor, espresso.value ? null : (recipe.value?.stepTimeScaling ?? null));
});
const timerSteps = computed(() => shiftStepTemps(timed.value.steps, stepTempShift.value));
// The temperature set up for this brew, or the recipe's.
const timerWaterTemp = computed(() => {
  const set = draft.temp.trim() ? parseTemp(draft.temp, temperatureUnit.value) : null;
  return set?.ok ? set.value : (recipe.value?.targetTempC ?? null);
});
// A recipe's step temps can follow this brew's water temp, by the same degrees
// (docs/api/recipes.md §5). Loaded from the recipe; this brew can change it.
const tempsFollowable = computed(() => !longStyle.value && recipe.value?.targetTempC != null && recipe.value.steps.some((s) => s.targetTempC !== null));
const stepTempShift = computed(() => {
  const target = recipe.value?.targetTempC ?? null;
  if (!stepTempsFollow.value || !tempsFollowable.value || target === null || timerWaterTemp.value === null) return null;
  return Math.round((timerWaterTemp.value - target) * 10) / 10 || null;
});
// "+0:37", "−0:12"
const timeShiftText = computed(() => `${timed.value.shiftSec < 0 ? '−' : '+'}${formatTime(Math.abs(timed.value.shiftSec))}`);
const timerDose = computed(() => (espresso.value ? shot.value?.dose : batch.value?.dose) ?? recipe.value?.targetDoseGrams ?? 0);
// What the log form compares the measured yield / shot weight with.
const expectedYield = computed(() => (espresso.value ? shot.value?.yield : batch.value?.yield) ?? recipe.value?.expectedYieldGrams ?? null);

// The timer: the espresso brewer's controls (for "can't set pressure" notes),
// the header line, the first-drop window, and the marks it records.
const machine = computed(() => (espresso.value ? (brewers.value.find((x) => x.id === recipe.value?.brewer.id) ?? null) : null));
const timerSubtitle = computed(() =>
  espresso.value && shot.value
    ? `${beanLabel.value} • ${formatGrams(shot.value.dose)} g → ${formatGrams(shot.value.yield)} g`
    : `${beanLabel.value} • ${formatGrams(timerDose.value)}g dose`,
);
const firstDropWindow = computed(() => {
  const r = recipe.value;
  return r && r.firstDropMinSec !== null && r.firstDropMaxSec !== null ? { min: r.firstDropMinSec, max: r.firstDropMaxSec } : null;
});
const marks = ref<Mark[]>([]);
// Finish offset (lib/finishOffset.ts): the recipe's, else its brewer's.
const finishOffset = computed(() => finishOffsetFor(recipe.value, brewers.value.find((b) => b.id === (recipe.value?.brewer.id ?? brewerId.value)) ?? null));
// The Finish tap before the offset came off, for the log form's Undo. Kept
// only until the brew is saved or left; never sent.
const finishTap = ref<{ seconds: number; marks: Mark[]; adjusted: number; takenOff: number } | null>(null);
// "Bloom ended 0:52 · Pour held 0:12 · Pour logged 1:30": the steps' real
// times, shown on the log form; a step's holds as one total, at its first.
const timerSec = ref(0); // the timer's time, where a hold left open ends
const stepMarksLine = computed(() =>
  marks.value
    .filter((m) => m.stepOrder !== null && (m.kind === 'step_end' || (m.kind === 'step_hold' && m === marks.value.find((h) => h.kind === 'step_hold' && h.stepOrder === m.stepOrder))))
    .map((m) => {
      const order = m.stepOrder ?? 0;
      const step = recipe.value?.steps[order - 1];
      const name = step ? stepTitle(step) : `Step ${order}`;
      if (m.kind === 'step_hold') return `${name} held ${formatTime(Math.floor(heldSec(marks.value, order, timerSec.value)))}`;
      return `${name} ${step?.advance === 'auto_log' ? 'logged' : 'ended'} ${formatMark(m.atSec)}`;
    })
    .join(' · '),
);

// An unfinished "add a new grinder" counts as no grinder once setup is done.
function leaveSetup(next: Stage): void {
  if (draft.grinderId === NEW_GRINDER) draft.grinderId = '';
  marks.value = [];
  finishTap.value = null;
  // Fixed here: the log form's temperature is what was measured, not this.
  brewTempShift.value = stepTempShift.value;
  stage.value = next;
}
// Long cold styles (lib/coldBrew.ts) have no timer: Start steep saves the brew
// as steeping, to finish from the journal when it's done.
const longStyle = computed(() => isLongStyle(recipe.value?.style?.brewsLike));
const coldStyle = computed(() => isColdStyle(recipe.value?.style?.brewsLike));
const steepStarted = ref<{ at: string; reminder: Reminder | null; minHours: number | null; window: string } | null>(null); // the steep just started
// "Sat, Oct 25, 8:00 AM", when the steep window opens.
const readyFrom = computed(() => {
  const s = steepStarted.value;
  return s && s.minHours !== null ? formatWhen(new Date(new Date(s.at).getTime() + s.minHours * 3_600_000).toISOString()) : '';
});

// The window this brew aims for (docs/api/brew-logs.md §6): the recipe's,
// which can be changed before it starts, and is saved with the brew. Long
// styles steep for hours (the ready reminder comes at its start); every other
// brew times against a target finish (espresso: the shot time). Both are set
// on setup.
const windowText = reactive({ steepFrom: '', steepTo: '', finishFrom: '', finishTo: '' });
// The recipe's finish window for this batch: with stepTimeScaling it moves by
// what the steps gain or lose. Followed until it's changed for this brew.
const recipeFinish = computed(() => shiftWindow(recipe.value?.expectedFinishMinSec ?? null, recipe.value?.expectedFinishMaxSec ?? null, timed.value.shiftSec));
const finishEdited = ref(false);
function setFinishText(min: number | null, max: number | null): void {
  windowText.finishFrom = min !== null ? formatTime(min) : '';
  windowText.finishTo = max !== null ? formatTime(max) : '';
}
watch(recipeFinish, (w) => {
  if (!finishEdited.value) setFinishText(w.min, w.max);
});
function resetWindow(r: Recipe | null = recipe.value): void {
  windowText.steepFrom = hoursText(r?.steepMinHours ?? null);
  windowText.steepTo = hoursText(r?.steepMaxHours ?? null);
  finishEdited.value = false;
  setFinishText(recipeFinish.value.min, recipeFinish.value.max);
}
const steepParsed = computed(() => parseSteepWindow(windowText.steepFrom, windowText.steepTo));
const finishParsed = computed(() => parseFinishWindow(windowText.finishFrom, windowText.finishTo, finishSpread(recipe.value?.brewer.kind)));
const windowError = computed(() => ({ steep: steepParsed.value.ok ? '' : steepParsed.value.error, finish: finishParsed.value.ok ? '' : finishParsed.value.error }));
const steepRange = computed(() => (steepParsed.value.ok ? steepParsed.value.value : null));
const finishRange = computed(() => (finishParsed.value.ok ? finishParsed.value.value : null));
const steepWindow = computed(() => steepWindowText(steepRange.value?.min ?? null, steepRange.value?.max ?? null));
// "The recipe's: 12–18 h", while it's been changed.
const recipeSteepNote = computed(() => {
  const r = recipe.value;
  const changed = (steepRange.value?.min ?? null) !== (r?.steepMinHours ?? null) || (steepRange.value?.max ?? null) !== (r?.steepMaxHours ?? null);
  return changed ? steepWindowText(r?.steepMinHours ?? null, r?.steepMaxHours ?? null) || 'none' : '';
});
// "The recipe's: 3:00–3:30", while it's been changed ("for this batch" when scaled).
const recipeFinishNote = computed(() => {
  const r = recipeFinish.value;
  const changed = (finishRange.value?.min ?? null) !== r.min || (finishRange.value?.max ?? null) !== r.max;
  return changed ? (formatFinishWindow(r.min, r.max) ?? 'none') : '';
});
// The timer's target: this brew's (the recipe's for the batch unless changed).
const timerFinish = computed(() => finishRange.value ?? { min: null, max: null });
// What's saved with the brew: the steep window for a long style, else the
// finish window the timer used.
function windowValues(): Pick<BrewLogInput, 'steepMinHours' | 'steepMaxHours' | 'expectedFinishMinSec' | 'expectedFinishMaxSec'> {
  if (longStyle.value) return { steepMinHours: steepRange.value?.min ?? null, steepMaxHours: steepRange.value?.max ?? null };
  return { expectedFinishMinSec: timerFinish.value.min, expectedFinishMaxSec: timerFinish.value.max };
}

// No recipe: what a repeat filled in, or else what was typed (brewTargets).
function plainTarget(values: Pick<BrewLogInput, 'actualDoseGrams' | 'actualWaterGrams' | 'actualIceGrams'>): Amounts | null {
  if (recipe.value) return null;
  return repeatFrom.value?.target ?? { dose: values.actualDoseGrams, water: values.actualWaterGrams, ice: values.actualIceGrams };
}

async function startSteep(): Promise<void> {
  submitted.value = true;
  if (windowError.value.steep) return;
  const ws = workspaces.current?.id;
  // Nothing's measured yet: time 0, no results or rating.
  const start = { ...draft, time: '0', yieldGrams: '', tds: '', rating: null, flavors: [], notes: '', drinkRating: null, drinkNotes: '' };
  const values = parseBrewDraft(start, recipe.value?.brewer.kind ?? null, false, temperatureUnit.value, grinders.value.find((g) => g.id === draft.grinderId) ?? null).values;
  if (!ws || !bean.value || !values) return;
  saving.value = true;
  saveError.value = '';
  try {
    const { brewLog, steepReminder } = await brewLogsApi.create(ws, {
      beanId: bean.value.id,
      recipeId: recipe.value?.id ?? null,
      drinkId: drink.value?.id ?? null,
      servingSize: drink.value ? (madeSize.value?.size ?? null) : null,
      servingUnit: drink.value ? (madeSize.value?.unit ?? null) : null,
      utcOffsetMinutes: -new Date().getTimezoneOffset(),
      ...values,
      ...brewTargets(batch.value, shot.value, plainTarget(values)),
      ...windowValues(),
      ...suggestionLink(),
      ...experimentLink(),
      steeping: true,
    });
    if (!experimentCup.value) rememberBrew(values);
    savedLogId.value = brewLog.id;
    steepStarted.value = {
      at: brewLog.timestamp,
      reminder: steepReminder ?? null,
      minHours: brewLog.steepMinHours,
      window: steepWindowText(brewLog.steepMinHours, brewLog.steepMaxHours),
    };
    stage.value = 'saved';
  } catch (err) {
    saveError.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

function logWithoutTimer(): void {
  draft.time = '';
  leaveSetup('log');
}
function onTimerComplete(tapSeconds: number, tapMarks: Mark[] = []): void {
  const { seconds, marks: timerMarks, takenOff } = applyFinishOffset(tapSeconds, tapMarks, finishOffset.value);
  finishTap.value = takenOff ? { seconds: tapSeconds, marks: tapMarks, adjusted: seconds, takenOff } : null;
  draft.time = formatTime(seconds);
  marks.value = afterPrep(timerMarks, recipeSteps.value.prep.length);
  timerSec.value = seconds;
  // The first drop goes in the log's field, where it can be fixed or typed in.
  const drop = timerMarks.find((m) => m.kind === 'first_drop');
  draft.firstDrop = drop ? String(drop.atSec) : '';
  stage.value = 'log';
  quickOpen.value = quickEntrySteps.value.length > 0;
}

// Quick entry (docs/api/auth.md §1 quickEntry): only after the timer's
// Finish, the person's chosen fields one at a time over the log form.
const quickOpen = ref(false);
const quickEntrySteps = computed(() =>
  quickSteps(userPrefs.value.quickEntry, {
    brewerId: recipe.value?.brewer.id ?? (brewerId.value || null),
    recipeId: recipe.value?.id ?? null,
    espresso: espresso.value,
    drinkTasting: drinkTasting.value,
    show,
  }),
);
function quickSave(): void {
  quickOpen.value = false;
  void save(); // errors show on the form, as from its own Save
}

// Abandoning a brew in progress (the timer, or a log not saved yet) asks
// first: leaving the page, reloading, or clicking Brew again in the header.
// After a save, clicking Brew goes straight back to setup.
const brewSession = useBrewSessionStore();
const inProgress = computed(() => stage.value === 'timing' || stage.value === 'log' || stage.value === 'steep');
watch(inProgress, (v) => (brewSession.inProgress = v), { immediate: true });
const abandonOpen = ref(false);
let abandonAnswer: ((abandon: boolean) => void) | null = null;
function askAbandon(): Promise<boolean> {
  abandonAnswer?.(false); // a second ask replaces the first
  abandonOpen.value = true;
  return new Promise((resolve) => (abandonAnswer = resolve));
}
function answerAbandon(abandon: boolean): void {
  abandonOpen.value = false;
  abandonAnswer?.(abandon);
  abandonAnswer = null;
}
onBeforeRouteLeave(() => (inProgress.value ? askAbandon() : true));
watch(
  () => brewSession.restartRequests,
  async () => {
    if (inProgress.value) {
      if (await askAbandon()) brewAgain();
    } else if (stage.value === 'saved') brewAgain();
  },
);
function warnOnUnload(event: BeforeUnloadEvent): void {
  if (!inProgress.value) return;
  event.preventDefault();
  event.returnValue = ''; // older browsers need it set
}
window.addEventListener('beforeunload', warnOnUnload);
onUnmounted(() => {
  window.removeEventListener('beforeunload', warnOnUnload);
  brewSession.inProgress = false;
});

// Log form
const saving = ref(false);
const saveError = ref('');
const submitted = ref(false);
const savedLogId = ref<string | null>(null);
const savedUnrated = ref(false);
const savedDueAt = ref<string | null>(null); // an automatic analysis on its way
// Settings → AI can keep unrated brews from the AI (the API refuses them).
const aiNeedsRating = computed(() => savedUnrated.value && aiHidden.value.includes('analyzeUnrated'));

// Rate later (docs/api/notifications.md §1b): a box on the log form when
// reminders are on (Settings → Notifications), ticked to start or not as set
// there, and greyed out while no service is on to deliver the reminder.
const auth = useAuthStore();
const notifyChannels = ref<{ enabled: boolean }[]>([]); // channels and Web Push devices
const userPrefs = computed(() => auth.user?.preferences ?? DEFAULT_PREFERENCES);
const deliverable = computed(() => canRemind(userPrefs.value, notifyChannels.value));
const rateLater = ref(false);
// A brew for guests is usually rated by them, later or not at all (backlog 67).
watch(
  () => draft.forGuests,
  (on) => {
    if (on) rateLater.value = false;
  },
);
watch(stage, (s) => {
  if (s === 'log') rateLater.value = userPrefs.value.rateLaterDefault && !draft.forGuests;
});
const reminder = ref<'queued' | 'off' | 'unavailable' | null>(null); // for the brew just saved
notificationsApi
  .list()
  .then((r) => (notifyChannels.value = [...r.channels, ...r.pushDevices]))
  .catch(() => (notifyChannels.value = [])); // without it, brews just save without Rate later

// What this brew used, for the next one (Settings → Brew setup).
function rememberBrew(values: Pick<BrewLogInput, 'grinderId' | 'waterProfileId' | 'toolIds' | 'actualYieldGrams' | 'vesselId'>): void {
  if (values.grinderId) remember('grinderId', values.grinderId);
  if (values.waterProfileId) remember('waterProfileId', values.waterProfileId);
  if (values.actualYieldGrams != null) remember('vesselId', values.vesselId ?? 'direct');
  remember(`prepTools.${brewerId.value || 'none'}`, storedTools(values.toolIds ?? []));
  if (drink.value && madeSize.value) remember(`size.${drink.value.id}`, storedSize(madeSize.value));
}
// New brews start on the water last used, if remembered, else the default (§3c).
const newBrewWater = () => stillActive(recall('waterProfileId'), waterProfiles.value) ?? defaultWaterProfileId(waterProfiles.value);
// What a new brew is weighed in: the recipe's default vessel, else the
// brewer's, else the one last used if remembered, else directly. A repeat
// that keeps its vessel sets it after this (applyRepeat).
const newBrewVessel = () =>
  firstActiveVessel(vessels.value, [recipe.value?.defaultVesselId, brewers.value.find((b) => b.id === brewerId.value)?.defaultVesselId, recall('vesselId')]);
// The prep a new brew starts with: the recipe's default prep (docs/api/recipes.md
// §5 prepToolIds, the active ones still offered for its brewer), else the tools
// last ticked with this brewer if remembered, else none. A repeat ticks its
// brew's instead (applyRepeat).
function startingTools(): string[] {
  const defaults = recipe.value ? recipePrep(prepTools.value, recipe.value) : [];
  return defaults.length ? defaults : (rememberedTools(recall(`prepTools.${brewerId.value || 'none'}`), prepTools.value) ?? []);
}

async function save(): Promise<void> {
  submitted.value = true;
  const ws = workspaces.current?.id;
  const values = parsed.value.values;
  if (!ws || !bean.value || !values) return;
  // Already rated after all: a normal save (no reminder, and the AI is offered).
  const remind = rateLater.value && deliverable.value && values.rating === null && (values.drinkRating ?? null) === null;
  saving.value = true;
  saveError.value = '';
  try {
    const { brewLog, reminder: outcome } = await brewLogsApi.create(ws, {
      beanId: bean.value.id,
      recipeId: recipe.value?.id ?? null,
      drinkId: drink.value?.id ?? null,
      servingSize: drink.value ? (madeSize.value?.size ?? null) : null,
      servingUnit: drink.value ? (madeSize.value?.unit ?? null) : null,
      // So the AI dates the brew by this device's calendar day, like freeze dates.
      utcOffsetMinutes: -new Date().getTimezoneOffset(),
      ...values,
      ...brewTargets(batch.value, shot.value, plainTarget(values)), // what it aimed for; a repeat restores it
      stepTempShiftC: brewTempShift.value,
      ...windowValues(),
      ...suggestionLink(),
      ...experimentLink(),
      ...(remind ? { remindToRate: true } : {}),
      // The steps' real times, plus the first drop from the log's field. A time
      // typed shorter than a tap drops that tap.
      marks: [
        ...(recipe.value ? marks.value.filter((m) => m.kind !== 'first_drop' && m.atSec <= values.actualTimeSec) : []),
        ...(parsed.value.firstDropSec !== null ? [{ kind: 'first_drop' as const, stepOrder: null, atSec: parsed.value.firstDropSec }] : []),
      ],
    });
    if (!experimentCup.value) rememberBrew(values);
    savedLogId.value = brewLog.id;
    savedUnrated.value = values.rating === null && (values.drinkRating ?? null) === null;
    savedDueAt.value = brewLog.analysisDueAt;
    // Auto-analyze queued it (docs/api/analysis.md §8): show it when it lands.
    if (brewLog.analysisDueAt) awaitAi(ws, brewLog.id, null, brewLog.analysisDueAt);
    reminder.value = remind ? (outcome ?? 'unavailable') : null;
    stage.value = 'saved';
  } catch (err) {
    saveError.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

// AI suggestion for next time
const { analysis, state: aiState, error: aiError, request: requestAi, awaitAuto: awaitAi, reset: resetAi } = useAnalysis();
function requestAnalysis(): void {
  const ws = workspaces.current?.id;
  if (ws && savedLogId.value) void requestAi(ws, savedLogId.value, null, analyzeNote.value.trim() || undefined);
}

// Back to the time as tapped. The note goes once the time is changed by hand.
const finishOffsetNote = computed(() => (finishTap.value && draft.time === formatTime(finishTap.value.adjusted) ? finishTap.value : null));
function undoFinishOffset(): void {
  const tap = finishTap.value;
  if (!tap) return;
  draft.time = formatTime(tap.seconds);
  marks.value = afterPrep(tap.marks, recipeSteps.value.prep.length);
  timerSec.value = tap.seconds;
  finishTap.value = null;
}

function brewAgain(): void {
  resetAi();
  finishTap.value = null;
  stage.value = 'setup';
  savedLogId.value = null;
  savedDueAt.value = null;
  reminder.value = null;
  steepStarted.value = null;
  draft.rating = null;
  draft.notes = '';
  draft.problemIds = [];
  draft.flavors = [];
  draft.drinkRating = null;
  draft.drinkNotes = '';
  submitted.value = false;
  suggester.reset();
  repeatFrom.value = null;
  repeatGrind.value = null;
  fromChat.value = null;
  proposalGrind.value = null;
  experimentCup.value = null;
  void loadRecent(); // the brew just saved is now the latest
  void refreshGrind(); // the brew just saved is now the "last setting"
}

// An experiment's cup: its bean and recipe (the option's own for a recipe
// experiment, else the base), then the baseline it holds steady, then the
// option's one change on top. The cup is saved
// with the experiment and option, and stays out of Insights and the AI's
// history unless countsAsBrew is ticked. Its values aren't remembered.
const experimentCup = ref<{ experiment: Experiment; option: ExperimentOption; missing: string[] } | null>(null);
const experimentCountsAsBrew = ref(false);
const experimentError = ref('');
async function applyExperiment(e: Experiment, o: ExperimentOption): Promise<void> {
  const missing: string[] = [];
  repeatFrom.value = null;
  fromChat.value = null;
  if (e.bean) {
    if (beans.value.some((b) => b.id === e.bean!.id && !b.archivedAt)) beanId.value = e.bean.id;
    else missing.push(`The coffee (${e.bean.roasterName} ${e.bean.beanName}) is archived.`);
  }
  await nextTick();
  const recipeTo = o.recipeId ?? e.recipe?.id ?? null;
  if (recipeTo) {
    const plan = switchPlan('recipe', recipeTo, { brewers: brewers.value, recipes: recipes.value, drink: drink.value });
    if (plan) {
      what.value = plan.what;
      await nextTick();
      item.value = plan.item;
      await nextTick();
      brewerId.value = plan.brewerId;
      await nextTick();
      recipeId.value = plan.recipeId;
      await nextTick();
    } else missing.push("The recipe is gone or archived.");
  }
  const b = e.baseline;
  if (e.grinder) {
    if (activeGrinders.value.some((g) => g.id === e.grinder!.id)) draft.grinderId = e.grinder.id;
    else missing.push(`The grinder (${e.grinder.name}) is archived, so the grind isn't set.`);
  }
  await nextTick();
  const tempC = o.tempC ?? b.tempC;
  if (tempC !== null) draft.temp = tempText(tempC, temperatureUnit.value);
  const dose = o.doseGrams ?? b.doseGrams;
  if (dose !== null) {
    if (shotRecipe.value || filterRecipe.value) lead.value = { field: 'dose', text: formatGrams(dose) };
    else draft.dose = formatGrams(dose);
  }
  const ratio = o.ratio ?? b.ratio;
  if (ratio !== null) applyRatio(ratio);
  const water = o.waterProfileId ?? b.waterProfile?.id;
  if (water) draft.waterProfileId = water;
  // The grind: the base, moved by the option's steps (after the grinder's own pre-fill).
  if (b.grindSetting !== null && draft.grinderId === e.grinder?.id) {
    await refreshGrind();
    const base = formatGrind(b.grindSetting);
    draft.grind = o.grindSteps !== undefined ? (stepGrind(base, o.grindSteps, grinder.value) ?? base) : base;
    draft.rpm = '';
    grindSource.value = 'none';
  }
  experimentCountsAsBrew.value = false;
  experimentCup.value = { experiment: e, option: o, missing };
}
function experimentLink(): { experimentId: string; experimentOption: string; experimentCountsAsBrew: boolean } | Record<string, never> {
  const c = experimentCup.value;
  return c ? { experimentId: c.experiment.id, experimentOption: c.option.key, experimentCountsAsBrew: experimentCountsAsBrew.value } : {};
}

// A chat proposal's next brew: its bean and recipe (switched to as an
// alternative is), then its grind, temperature and ratio, as a suggestion's
// are filled in. What's gone or archived since is named and left as it is.
const chatProposals = useChatProposalStore();
const fromChat = ref<{ title: string; missing: string[] } | null>(null);
async function applyProposal(p: ChatBrewProposal): Promise<void> {
  const missing: string[] = [];
  experimentCup.value = null;
  if (p.beanId) {
    if (beans.value.some((b) => b.id === p.beanId && !b.archivedAt)) beanId.value = p.beanId;
    else missing.push(`The bean (${p.beanLabel ?? 'unnamed'}) isn't in stock any more.`);
  }
  await nextTick();
  if (p.recipeId) {
    const plan = switchPlan('recipe', p.recipeId, { brewers: brewers.value, recipes: recipes.value, drink: drink.value });
    if (plan) {
      what.value = plan.what;
      await nextTick();
      item.value = plan.item;
      await nextTick();
      brewerId.value = plan.brewerId;
      await nextTick();
      recipeId.value = plan.recipeId;
      await nextTick();
    } else missing.push(`The recipe (${p.recipeLabel ?? 'unnamed'}) is gone or archived.`);
  }
  if (p.grinderId && p.grindSetting !== null) {
    if (activeGrinders.value.some((g) => g.id === p.grinderId)) {
      draft.grinderId = p.grinderId;
      proposalGrind.value = { grinderId: p.grinderId, recipeId: recipeId.value, grind: formatGrind(p.grindSetting) };
    } else missing.push(`The grinder (${p.grinderLabel ?? 'unnamed'}) is gone or archived, so the grind isn't set.`);
  }
  await nextTick();
  if (p.tempC !== null) draft.temp = tempText(p.tempC, temperatureUnit.value);
  if (p.ratio !== null) applyRatio(p.ratio);
  void refreshGrind();
  fromChat.value = { title: p.title, missing };
}

// Repeat a brew (lib/repeatBrew.ts): quick buttons for the latest brew of
// each of the last 3 things made, "Pick a brew…" for any other, and
// /brew?repeat=<id> from the journal. Setup is filled from the brew; the
// timer starts as usual.
// The quick repeat buttons, picked by the server over every brew
// (docs/api/brew-logs.md, GET …/repeats), grouped as Settings → Brew setup says.
const quickRepeats = ref<BrewLog[]>([]);
const pickerOpen = ref(false);
// target: a no-recipe repeat's filled-in amounts, saved as the new brew's
// target (brewTargets), whatever is typed over them.
const repeatFrom = ref<{ log: BrewLog; missing: string[]; target?: Amounts } | null>(null);
const repeatError = ref('');
// The repeated brew's notes, shown on the log form when you keep them as a reminder.
const repeatNotes = computed(
  () => !!repeatFrom.value && userPrefs.value.repeatKeeps.includes('notes') && !!(repeatFrom.value.log.tastingNotes || repeatFrom.value.log.drinkTastingNotes),
)
async function loadRecent(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  try {
    quickRepeats.value = (await brewLogsApi.repeats(ws, userPrefs.value.repeatButtonsBy)).brewLogs;
  } catch {
    quickRepeats.value = []; // the buttons are a shortcut; the picker still loads
  }
}
watch(() => userPrefs.value.repeatButtonsBy, () => void loadRecent());
// Each choice is set once the previous one's watcher has run (a drink picks
// its default brewer and recipe, a recipe resets the batch), so the brew's
// own choices win. Then its amounts, after the recipe has set its own.
async function applyRepeat(log: BrewLog): Promise<void> {
  pickerOpen.value = false;
  repeatError.value = '';
  fromChat.value = null;
  proposalGrind.value = null;
  experimentCup.value = null;
  const plan = repeatPlan(log, {
    beans: beans.value,
    brewers: brewers.value,
    drinks: drinks.value,
    recipes: recipes.value,
    grinders: grinders.value,
    waterProfiles: waterProfiles.value,
    vessels: vessels.value,
    guests: guests.value,
  });
  // Only mention what's gone if it would have been copied.
  const kept = new Set(userPrefs.value.repeatKeeps);
  repeatFrom.value = { log, missing: repeatMissing(plan, kept) };
  repeatGrind.value =
    plan.grinderId && log.actualGrindSetting !== null
      ? { grinderId: plan.grinderId, recipeId: plan.recipeId, grind: formatGrind(log.actualGrindSetting), rpm: log.grindRpm === null ? '' : String(log.grindRpm) }
      : null;
  // The bean and recipe are choices too; left out, setup keeps its bean and
  // the brewer's watcher picks its last recipe, as for a new brew.
  if (kept.has('bean') && plan.beanId) beanId.value = plan.beanId;
  what.value = plan.what;
  await nextTick();
  if (plan.item) item.value = plan.item;
  await nextTick();
  if (plan.brewerId) brewerId.value = plan.brewerId;
  await nextTick();
  if (kept.has('recipe') && plan.recipeId) recipeId.value = plan.recipeId;
  await nextTick();
  if (repeatGrind.value) repeatGrind.value.recipeId = recipeId.value; // another recipe if the brew's is gone
  // What else it copies is yours to choose (Settings → Brew setup,
  // repeatKeeps); what's left out is set as for a new brew.
  if (kept.has('size') && log.servingSize !== null && log.servingUnit && baseSize.value) {
    sizeText.value = formatGrams(log.servingSize);
    sizeUnit.value = log.servingUnit;
  } else startSize();
  // Filter: the brew's dose, water and ice (so the ratio and the ice are the
  // ones it had); espresso: its dose, with the shot weight at the recipe's ratio.
  // The ones it aimed for, not what was poured (repeatAmounts).
  const amounts = repeatAmounts(log);
  if (!kept.has('doseWater')) {
    resetBatch();
    sizeToBatch();
  } else if (filterRecipe.value && amounts.water !== null) {
    const r = ratioWater(amounts.water, amounts.ice) / amounts.dose;
    lead.value = { field: 'dose', text: formatGrams(amounts.dose) };
    ratio.value = { text: formatRatio(r), value: r };
    share.value = waterShare(amounts.water, amounts.ice);
  } else if (shotRecipe.value) {
    lead.value = { field: 'dose', text: formatGrams(amounts.dose) };
    ratio.value = null;
  } else {
    draft.dose = formatGrams(amounts.dose);
    draft.water = amounts.water === null ? '' : formatGrams(amounts.water);
    draft.ice = amounts.ice === null ? '' : formatGrams(amounts.ice);
    if (repeatFrom.value) repeatFrom.value.target = amounts;
  }
  draft.temp = tempText(kept.has('temp') ? log.actualTempC : (recipe.value?.targetTempC ?? null), temperatureUnit.value);
  stepTempsFollow.value = kept.has('temp') ? log.stepTempShiftC !== null : (recipe.value?.stepTempsFollowBrew ?? false);
  if (kept.has('grinder')) draft.grinderId = plan.grinderId; // else the one setup already has
  // The grind follows only on the brew's own grinder (repeatGrind checks it).
  if (!kept.has('grind')) repeatGrind.value = null;
  draft.waterProfileId = kept.has('waterProfile') && plan.waterProfileId ? plan.waterProfileId : newBrewWater();
  setVessel(draft, kept.has('vessel') ? plan.vessel : newBrewVessel());
  // Cold styles: where it steeped goes with the temperature; the dilution
  // has its own switch. Otherwise the recipe's (set when the recipe was chosen).
  if (kept.has('temp') && log.steepTemp) draft.steepTemp = log.steepTemp;
  if (kept.has('dilution') && log.dilutionRatio !== null) {
    draft.dilution = String(log.dilutionRatio);
    draft.dilutedWith = log.dilutedWith ?? '';
  }
  // The steep or finish window it aimed for; else the recipe's.
  if (kept.has('window') && longStyle.value && log.steepMinHours !== null && log.steepMaxHours !== null) {
    windowText.steepFrom = hoursText(log.steepMinHours);
    windowText.steepTo = hoursText(log.steepMaxHours);
  }
  if (kept.has('window') && !longStyle.value && log.expectedFinishMinSec !== null && log.expectedFinishMaxSec !== null) {
    setFinishText(log.expectedFinishMinSec, log.expectedFinishMaxSec);
    finishEdited.value = true;
  }
  const activeTools = new Set(prepTools.value.filter((t) => !t.archivedAt).map((t) => t.id));
  draft.toolIds = log.tools.map((t) => t.id).filter((id) => activeTools.has(id)); // always: that brew's prep, not the recipe's
  draft.problemIds = []; // what went wrong is noted for each brew
  draft.flavors = []; // tasted each brew
  // Who it's for; off, just you (as a new brew).
  const forWho = kept.has('forWho') ? { forMe: log.forMe, guestIds: plan.guestIds, unnamedGuests: log.unnamedGuests } : { forMe: true, guestIds: [], unnamedGuests: 0 };
  Object.assign(draft, forWho, { forGuests: !forWho.forMe || forWho.guestIds.length > 0 || forWho.unnamedGuests > 0 });
  draft.beanIn = kept.has('grinderWeights') && log.beanWeightInGrams !== null ? formatGrams(log.beanWeightInGrams) : '';
  draft.groundOut = kept.has('grinderWeights') && log.groundWeightOutGrams !== null ? formatGrams(log.groundWeightOutGrams) : '';
  await nextTick();
  void refreshGrind(); // applies repeatGrind (also when the grinder didn't change)
}

const beanLabel = computed(() => (bean.value ? `${bean.value.roasterName} ${bean.value.beanName}${batchSuffix(bean.value)}` : ''));
</script>

<template>
  <AppHeader />
  <main class="page">
    <WhatsNewCard />
    <p v-if="loading" class="muted" aria-live="polite">Loading…</p>
    <p v-else-if="loadError" class="form-error" role="alert">{{ loadError }}</p>

    <div v-else-if="beans.length === 0" class="card empty">
      <p>Add a bean (or unarchive one) first, then come back to brew.</p>
      <RouterLink v-if="workspaces.canEdit" class="btn btn-primary" :to="{ name: 'bean-new' }">Add bean</RouterLink>
    </div>

    <template v-else-if="!workspaces.canEdit">
      <RecapBanner />
      <p class="card muted">Viewers can't log brews. Ask an owner to make you a barista.</p>
    </template>

    <!-- 1. Setup -->
    <template v-else-if="stage === 'setup'">
      <RecapBanner />
      <h1>New brew</h1>
      <FridgeCard />
      <!-- Repeat a brew: fills setup from an earlier one (lib/repeatBrew.ts). -->
      <section v-if="quickRepeats.length" class="repeat" aria-labelledby="repeat-label">
        <span id="repeat-label" class="batch-label">Repeat a brew</span>
        <div class="repeat-row">
          <button v-for="l in quickRepeats" :key="l.id" class="btn btn-secondary repeat-btn" type="button" @click="applyRepeat(l)">
            <strong>{{ repeatLabel(l).made }}</strong>
            <span v-if="repeatLabel(l).recipe" class="small recipe">{{ repeatLabel(l).recipe }}</span>
            <span class="muted small">{{ repeatLabel(l).bean }} · {{ repeatLabel(l).when }}</span>
          </button>
          <button class="btn-link repeat-pick" type="button" @click="pickerOpen = true">Pick a brew…</button>
        </div>
        <p v-if="repeatFrom" class="muted small" aria-live="polite">
          Filled from your {{ repeatLabel(repeatFrom.log).made }} brew of {{ repeatLabel(repeatFrom.log).when }}.
          <template v-for="m in repeatFrom.missing" :key="m"> {{ m }}</template>
        </p>
      </section>
      <p v-if="repeatError" class="form-error" role="alert">{{ repeatError }}</p>
      <p v-if="experimentError" class="form-error" role="alert">{{ experimentError }}</p>
      <section v-if="experimentCup" class="card stack experiment-cup" aria-live="polite">
        <p>
          A cup for <RouterLink :to="{ name: 'experiment', params: { id: experimentCup.experiment.id } }">{{ experimentCup.experiment.name }}</RouterLink>:
          <strong>{{ optionName(experimentCup.option) }}</strong>. Keep everything else as it is.
          <template v-for="m in experimentCup.missing" :key="m"> {{ m }}</template>
        </p>
        <p v-if="experimentCup.option.restDays !== undefined" class="muted small">
          Brew it about {{ experimentCup.option.restDays }} days off roast<template v-if="bean && roastAgeDays(bean) !== null">; this coffee is {{ roastAgeDays(bean) }} days off roast today</template>.
        </p>
        <label class="checkbox">
          <input v-model="experimentCountsAsBrew" type="checkbox" />
          Count as a normal brew
        </label>
        <span class="hint">Otherwise it stays out of Insights and the AI's history; recaps count it as an experiment</span>
        <button type="button" class="btn-link small" @click="experimentCup = null">Not for the experiment</button>
      </section>
      <p v-if="fromChat" class="muted small" aria-live="polite">
        Filled from AI chat: {{ fromChat.title }}. Check it before you brew.
        <template v-for="m in fromChat.missing" :key="m"> {{ m }}</template>
      </p>
      <RepeatBrewPicker :open="pickerOpen" :beans="beans" :recipes="recipes" :brewers="brewers" @close="pickerOpen = false" @pick="applyRepeat" />
      <section class="card stack" aria-labelledby="brewing">
        <h2 id="brewing">What you're brewing</h2>
        <div class="field">
          <label for="bean">Bean<span class="req" aria-hidden="true">*</span></label>
          <select id="bean" aria-required="true" v-model="beanId">
            <option value="" disabled>Choose a bean…</option>
            <option v-for="b in beans" :key="b.id" :value="b.id">{{ pickerLabel(b) }}{{ restingUntil(b) ? ' (resting)' : '' }}</option>
          </select>
          <span v-if="beanRestingUntil && bean" class="hint"><span class="badge resting" :class="{ ready: restReady(bean) }">{{ restReady(bean) ? `Resting, ready since ${formatListDay(beanRestingUntil)}` : `Resting until ${formatListDay(beanRestingUntil)}` }}</span></span>
        </div>
        <div class="field">
          <label for="what">What are you making?<span class="req" aria-hidden="true">*</span></label>
          <select id="what" aria-required="true" v-model="what">
            <option v-for="c in whatList" :key="c.value" :value="c.value">{{ c.name }}</option>
            <option :value="NO_RECIPE">Something else (no recipe)</option>
          </select>
        </div>
        <div v-if="chosenCategory?.empty" class="card empty-category" role="status">
          <p>Nothing in {{ chosenCategory.name }} yet.</p>
          <p class="muted small">
            <RouterLink v-if="workspaces.canEdit" :to="{ name: 'drink-new', query: { category: chosenCategory.categoryId ?? undefined } }">Add a drink</RouterLink
            ><template v-else>Add a drink</template> to it (a V60 or espresso drink with ingredients, say). For a plain brew, pick its method above.
          </p>
        </div>
        <div v-else-if="chosenCategory" class="field">
          <label for="item">Drink<span class="req" aria-hidden="true">*</span></label>
          <select id="item" aria-required="true" v-model="item">
            <option v-for="d in items.drinks" :key="d.drink.id" :value="encodeDrink(d.drink.id)">{{ '\u2003'.repeat(d.depth) }}{{ drinkLabel(d.drink) }}</option>
          </select>
        </div>
        <div v-if="chosen && brewerList.length" class="field">
          <label for="brewer">Brewer<span class="req" aria-hidden="true">*</span></label>
          <select id="brewer" aria-required="true" v-model="brewerId">
            <option v-for="b in brewerList" :key="b.id" :value="b.id">{{ b.name }}</option>
          </select>
        </div>
        <div v-if="brewerId && !recipeChoices.length" class="card empty-category" role="status">
          <p>No recipes for {{ brewerList.find((b) => b.id === brewerId)?.name }} yet.</p>
          <p class="muted small">
            <RouterLink v-if="workspaces.canEdit" :to="{ name: 'recipe-new', query: { brewer: brewerId } }">Add a recipe</RouterLink
            ><template v-else>Ask an owner or barista to add a recipe</template> for it to brew with.
          </p>
        </div>
        <div v-else-if="brewerId" class="field">
          <label for="recipe">Recipe<span class="req" aria-hidden="true">*</span></label>
          <select id="recipe" aria-required="true" v-model="recipeId">
            <option v-for="r in recipeChoices" :key="r.id" :value="r.id">{{ r.name }}<template v-if="r.style && !(r.style.brewsLike === 'standard' && r.style.name === 'Standard')"> ({{ r.style.name.toLowerCase() }})</template><template v-if="r.id === drink?.defaultRecipeId"> (default)</template></option>
          </select>
        </div>
        <div v-if="baseSize" class="batch" role="group" aria-labelledby="size-label">
          <span id="size-label" class="batch-label">Size</span>
          <div class="size-row">
            <input id="drink-size" inputmode="decimal" :value="sizeText" aria-label="Drink size" @input="setSize" />
            <select :value="sizeUnit" aria-label="Size unit" @change="setSizeUnit(($event.target as HTMLSelectElement).value as ServingUnit)">
              <option v-for="(label, key) in SERVING_UNITS" :key="key" :value="key">{{ label }}</option>
            </select>
            <button v-if="sizeScale !== 1" class="btn-link small" type="button" @click="resetSize(); sizeToBatch()">Reset to {{ formatSize(baseSize) }}</button>
          </div>
          <p v-if="!madeSize" class="field-error">Enter a size.</p>
          <p v-else-if="sizeScale !== 1" class="muted small">
            ×{{ Math.round(sizeScale * 100) / 100 }} of {{ formatSize(baseSize) }}<template v-if="espresso">: the shot stays as the recipe says</template>
          </p>
        </div>
        <div v-if="drink && drink.ingredients.length" class="finish-with" aria-label="Finish with">
          <span class="batch-label">Finish with</span>
          <ul>
            <li v-for="c in drink.ingredients" :key="c.ingredientId">{{ ingredientLine(c, sizeScale) }}</li>
          </ul>
        </div>
        <div v-if="show('brew.grinder')" class="field">
          <label for="grinder">
            Grinder
            <RouterLink class="manage" :to="{ name: 'grinders' }">Manage</RouterLink>
          </label>
          <select id="grinder" v-model="draft.grinderId" @change="onGrinderChange">
            <option value="">No grinder</option>
            <option v-for="g in grinderPicks" :key="g.id" :value="g.id">{{ g.name }}{{ g.archivedAt ? ' (archived)' : '' }}</option>
            <option v-if="workspaces.canEdit" :value="NEW_GRINDER">+ Add a new grinder…</option>
          </select>
        </div>
        <div v-if="draft.grinderId === NEW_GRINDER" class="new-grinder">
          <div class="field grow">
            <label for="new-grinder">New grinder name<span class="req" aria-hidden="true">*</span></label>
            <input id="new-grinder" aria-required="true" ref="newGrinderInput" v-model="newGrinderName" maxlength="100" placeholder="e.g. Comandante C40" @keydown.enter.prevent="addGrinder" />
          </div>
          <button class="btn btn-secondary" type="button" :disabled="addingGrinder || !newGrinderName.trim()" @click="addGrinder">Add</button>
          <span v-if="grinderError" class="field-error full">{{ grinderError }}</span>
        </div>
      </section>

      <!-- Without a model, the bean's history on its own: it isn't the AI's. -->
      <section v-if="!aiAvailable && bean && workspaces.current" class="card stack" aria-labelledby="bean-history">
        <h2 id="bean-history">This bean so far</h2>
        <label class="checkbox small"><input v-model="onlyMine" type="checkbox" /> Only mine</label>
        <SuggestHistory :workspace-id="workspaces.current.id" :bean-id="bean.id" :recipe-id="recipe?.id ?? null" :brewer-id="historyBrewerId" :mine="onlyMine" />
      </section>

      <section v-if="aiAvailable" class="card stack" aria-labelledby="ai-suggestion">
        <h2 id="ai-suggestion">AI suggestion</h2>
        <fieldset class="suggest-alts" :disabled="!!suggestBlocked">
          <legend class="muted small">Also suggest</legend>
          <div class="suggest-alts-options">
            <label v-for="k in SUGGEST_ALTERNATIVES" :key="k" class="checkbox small">
              <input v-model="suggestAlts" type="checkbox" :value="k" />
              {{ ALTERNATIVE_LABELS[k] }}
            </label>
          </div>
        </fieldset>
        <label class="checkbox small"><input v-model="onlyMine" type="checkbox" /> Only mine</label>
        <SuggestHistory v-if="bean && workspaces.current" :workspace-id="workspaces.current.id" :bean-id="bean.id" :recipe-id="recipe?.id ?? null" :brewer-id="historyBrewerId" :mine="onlyMine" />
        <FilterBar :summary="filtersSummary(suggestFilters)" describe="Compare with">
          <div class="suggest-filters">
            <div class="field">
              <label for="suggest-bean">Bean</label>
              <select id="suggest-bean" v-model="suggestFilters.bean">
                <option v-for="(label, v) in BEAN_FILTER_LABELS" :key="v" :value="v">{{ label }}</option>
              </select>
            </div>
            <div class="field">
              <label for="suggest-method">Recipe or brewer</label>
              <select id="suggest-method" v-model="suggestFilters.method">
                <option v-for="(label, v) in METHOD_FILTER_LABELS" :key="v" :value="v">{{ label }}</option>
              </select>
            </div>
            <button v-if="suggestFiltered" class="btn-link small" type="button" @click="clearSuggestFilters">Clear filters</button>
          </div>
          <p class="muted small">No filters: best match, this bean first, then other recipes, brewers and similar beans. A filter sends only its own brews.</p>
        </FilterBar>
        <div class="suggest-pick">
          <div class="field suggest-max">
            <label for="suggest-max">Up to</label>
            <select id="suggest-max" v-model.number="suggestMax">
              <option v-for="n in MAX_SUGGEST_BREWS" :key="n" :value="n">{{ n }} {{ n === 1 ? 'brew' : 'brews' }}</option>
            </select>
          </div>
          <button class="btn btn-secondary" type="button" :disabled="suggester.state.value === 'waiting' || !!suggestBlocked" @click="suggest">
            {{ suggester.state.value === 'waiting' ? 'Asking the AI…' : 'Suggest parameters' }}
          </button>
        </div>
        <AiNoteField v-if="!suggestBlocked" id="suggest-note" v-model="suggestNote" />
        <button v-if="!suggestBlocked" class="btn-link small preview-link" type="button" @click="previewing = 'suggest'">Preview what's sent</button>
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
              <li v-if="usedRoute === null || usedRoute === i" class="route">
                <p v-if="suggestion.routes.length > 1" class="small">
                  <strong>{{ r.label }}</strong>
                  <span v-if="i === 0" class="muted"> · main pick</span>
                </p>
                <p v-if="r.why" class="small">{{ r.why }}</p>
                <p v-if="routeValues(r)" class="small">{{ routeValues(r) }}</p>
                <p v-if="r.ratio !== null" class="small">
                  Ratio 1:{{ formatRatio(r.ratio) }}<template v-if="usedRoute === i && ratioKept">, keeping your {{ ratioKept }}</template>.
                </p>
                <p v-else class="muted small">Your batch and its ratio stay as they are.</p>
                <p v-if="routeFindings(r.findings).length" class="muted small">Follows: {{ routeFindings(r.findings).join('; ') }}</p>
                <button v-if="usedRoute === null" class="btn btn-primary" type="button" @click="useSuggestion(i)">Use these values</button>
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
          <div v-if="suggestion.alternatives.length" class="alternatives">
            <p class="small"><strong>Or try</strong></p>
            <ul>
              <li v-for="a in suggestion.alternatives" :key="a.kind">
                <button v-if="canSwitchTo(a)" class="btn-link" type="button" @click="switchTo(a)">{{ a.name }}</button>
                <span v-else>{{ a.name }} <span class="muted small">(no longer here)</span></span>
                <span class="muted small"> · {{ a.why }}</span>
              </li>
            </ul>
            <p class="muted small">Tapping one switches to it; then ask again for its values.</p>
          </div>
          <p v-else-if="suggester.suggestion.value?.alternativesAsked?.length" class="muted small">Nothing else stood out to try.</p>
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
      </section>

      <section class="card stack" aria-labelledby="starting-point">
        <h2 id="starting-point">Batch and starting point</h2>
        <p v-if="recipe" class="muted recipe-summary">
          {{ formatDoseLine(recipe.targetDoseGrams, recipe.targetWaterGrams, recipe.expectedYieldGrams, recipe.targetIceGrams) }}
          <template v-if="recipe.targetTempC !== null"> · {{ formatTemp(recipe.targetTempC, temperatureUnit) }}</template>
          <template v-if="recipe.steps.length"> · {{ recipe.steps.length }} step{{ recipe.steps.length === 1 ? '' : 's' }}</template>
        </p>
        <div v-if="show('brew.scaleSlider') && scaleRecipeDose !== null" class="field scale-slider">
          <label for="batch-scale">
            Scale the recipe
            <output for="batch-scale" class="scale-factor">{{ scaleDose === null ? '' : factorText(scaleDose, scaleRecipeDose) }}</output>
          </label>
          <input
            id="batch-scale"
            type="range"
            :min="SCALE_SLIDER.min"
            :max="SCALE_SLIDER.max"
            :step="SCALE_SLIDER.step"
            :value="sliderPosition(scaleDose, scaleRecipeDose)"
            :aria-valuetext="scaleDose === null ? undefined : factorText(scaleDose, scaleRecipeDose)"
            @input="setScale"
          />
          <span class="scale-ends muted small" aria-hidden="true"><span>×{{ SCALE_SLIDER.min }}</span><span>×1</span><span>×{{ SCALE_SLIDER.max }}</span></span>
        </div>
        <div v-if="shotRecipe" class="batch" role="group" aria-labelledby="shot-label">
          <span id="shot-label" class="batch-label">Shot</span>
          <div class="batch-row">
            <div class="field">
              <label for="batch-dose">Dose (g)</label>
              <input id="batch-dose" inputmode="decimal" :value="batchText('dose')" @input="setLead('dose', $event)" />
            </div>
            <div class="field">
              <label for="batch-ratio">Ratio</label>
              <div class="ratio-input">
                <span aria-hidden="true">1 :</span>
                <input id="batch-ratio" inputmode="decimal" :value="ratioShown" aria-label="Shot weight per gram of coffee" @input="setRatio" />
              </div>
            </div>
            <div class="field">
              <label for="batch-yield">Shot (g)</label>
              <input id="batch-yield" inputmode="decimal" :value="batchText('yield')" @input="setLead('yield', $event)" />
            </div>
          </div>
          <p v-if="!shot" class="field-error">Enter positive amounts.</p>
          <button v-if="scaled" class="btn-link small batch-reset" type="button" @click="resetBatch">Reset to recipe</button>
        </div>
        <div v-else-if="filterRecipe" class="batch" role="group" aria-labelledby="batch-label">
          <span id="batch-label" class="batch-label">Batch size</span>
          <div class="batch-row">
            <div class="field">
              <label for="batch-dose">Dose (g)</label>
              <input id="batch-dose" inputmode="decimal" :value="batchText('dose')" @input="setLead('dose', $event)" />
            </div>
            <div class="field">
              <label for="batch-water">{{ batch?.ice != null ? 'Hot water (g)' : 'Water (g)' }}</label>
              <input id="batch-water" inputmode="decimal" :value="batchText('water')" @input="setLead('water', $event)" />
            </div>
            <div class="field">
              <label for="batch-ratio">Ratio</label>
              <div class="ratio-input">
                <span aria-hidden="true">1 :</span>
                <input id="batch-ratio" inputmode="decimal" :value="ratioShown" aria-label="Water (and ice) per gram of coffee" @input="setRatio" />
              </div>
            </div>
          </div>
          <div class="batch-row" :class="{ two: yieldFields.length === 2 }">
            <div v-for="f in yieldFields" :key="f.field" class="field">
              <label :for="`batch-${f.field}`">Yield ≈ ({{ f.label }})</label>
              <input :id="`batch-${f.field}`" inputmode="decimal" :value="batchText(f.field)" @input="setLead(f.field, $event)" />
            </div>
          </div>
          <p v-if="!batch" class="field-error">Enter positive amounts (the ratio must leave some coffee in the cup).</p>
          <p v-if="batch?.ice" class="small">Brew onto <strong>{{ formatGrams(batch.ice) }} g of ice</strong> in the server: the ratio and the yield count it, the pours don't.</p>
          <p v-if="batch" class="muted small">
            Yield estimated {{ retentionNote }}.
            <template v-if="scaled">
              Pours scale ×{{ Math.round(batch.factor * 100) / 100 }} with the water;
              <template v-if="timed.shiftSec">pour and wait times follow ({{ timeShiftText }} in all<template v-if="!finishEdited">, and the target finish</template>).</template>
              <template v-else>step times stay the same.</template>
            </template>
          </p>
          <button v-if="scaled" class="btn-link small batch-reset" type="button" @click="resetBatch">Reset to recipe</button>
          <p v-if="recipeYieldHint" class="note small">
            Your {{ retentionBrewer?.name }} brews yield {{ recipeYieldHint.more ? 'more' : 'less' }} than this recipe expects
            (≈{{ formatGrams(recipeYieldHint.brewerYield) }} g against {{ formatGrams(recipeYieldHint.recipeYield) }} g).
            <RouterLink v-if="workspaces.canEdit" :to="{ name: 'recipe-edit', params: { id: recipeYieldHint.recipeId } }">Update the recipe?</RouterLink>
          </p>
          <p v-if="grindNote" class="note small">{{ grindNote }}</p>
        </div>
        <div v-if="show('brew.temp') || show('brew.grind')" class="form-row">
          <div v-if="show('brew.temp')" class="field">
            <label for="setup-temp">Water temp ({{ TEMPERATURE_LABELS[temperatureUnit] }})</label>
            <input id="setup-temp" v-model="draft.temp" inputmode="decimal" :placeholder="temperatureUnit === 'f' ? 'e.g. 201' : 'e.g. 94'" />
            <label v-if="tempsFollowable && show('brew.stepTempsFollow')" class="checkbox">
              <input v-model="stepTempsFollow" type="checkbox" />
              Step temps follow
            </label>
            <span v-if="stepTempShift !== null" class="hint">Step temps {{ formatTempChange(stepTempShift, temperatureUnit) }}</span>
          </div>
          <div v-if="show('brew.grind')" class="field">
            <label for="setup-grind">Grind setting</label>
            <input id="setup-grind" v-model="draft.grind" inputmode="decimal" :placeholder="grindPlaceholder" :aria-invalid="!!setupGrindError" @input="grindSource = 'none'" />
            <span v-if="setupGrindError" class="field-error">{{ setupGrindError }}</span>
          </div>
        </div>
        <template v-if="show('brew.grind')">
          <p v-if="grindSource === 'last' && lastSetting" class="muted small grind-hint">
            Last time with {{ grinder?.name }} on {{ recipe?.name }}: {{ formatGrind(lastSetting.grindSetting) }} ({{ formatDay(lastSetting.timestamp) }})
          </p>
          <p v-else-if="grindSource === 'suggestion'" class="muted small grind-hint">The suggested grind for {{ grinder?.name }}.</p>
          <p v-else-if="grindSource === 'repeat' && repeatFrom" class="muted small grind-hint">
            From the brew you're repeating ({{ repeatLabel(repeatFrom.log).when }}). Adjust as you dial in.
          </p>
          <p v-else-if="grindSource === 'proposal'" class="muted small grind-hint">The grind proposed in AI chat for {{ grinder?.name }}. Adjust as you dial in.</p>
          <p v-else-if="grindSource === 'recipe'" class="muted small grind-hint">
            The recipe's approximate starting point for {{ grinder?.name }}. Adjust to taste; next time your own setting is used.
          </p>
          <p v-else-if="grindSource === 'grinder'" class="muted small grind-hint">
            {{ grinder?.name }}'s starting point for {{ grinderStartFor }}. Adjust to taste; next time your own setting is used.
          </p>
        </template>
        <div v-if="grinder?.variableSpeed && show('brew.rpm')" class="field">
          <label for="setup-rpm">Speed (RPM)</label>
          <input id="setup-rpm" v-model="draft.rpm" inputmode="numeric" :placeholder="grinder.rpmMin != null && grinder.rpmMax != null ? `${grinder.rpmMin}–${grinder.rpmMax}` : 'e.g. 900'" />
        </div>
        <div v-if="show('brew.grinderWeights')" class="form-row">
          <div class="field">
            <label for="setup-bean-in">Beans in (g)</label>
            <input id="setup-bean-in" v-model="draft.beanIn" inputmode="decimal" placeholder="Before grinding" />
          </div>
          <div class="field">
            <label for="setup-ground-out">Grounds out (g)</label>
            <input id="setup-ground-out" :value="draft.groundOut" inputmode="decimal" placeholder="Sets the dose" @input="setGroundOut" />
            <span v-if="setupRetention" class="hint">{{ setupRetention }}</span>
          </div>
        </div>
        <!-- Cold styles: fridge or room, the recipe's to start with. -->
        <div v-if="coldStyle && show('brew.steepTemp')" class="field">
          <label for="steep-temp">Steeping in</label>
          <select id="steep-temp" v-model="draft.steepTemp">
            <option value="">Not recorded</option>
            <option v-for="(label, key) in STEEP_TEMPS" :key="key" :value="key">{{ label }}</option>
          </select>
        </div>
        <!-- Long cold styles: the steep window for this brew, the recipe's to start with (the reminder comes at its start). -->
        <fieldset v-if="longStyle && show('brew.window')" class="window">
          <legend>Steep for</legend>
          <div class="window-row">
            <div class="field">
              <label for="steep-from">From (h)</label>
              <input id="steep-from" v-model="windowText.steepFrom" inputmode="decimal" placeholder="12" :aria-invalid="!!windowError.steep" />
            </div>
            <span class="dash" aria-hidden="true">–</span>
            <div class="field">
              <label for="steep-to">To (h)</label>
              <input id="steep-to" v-model="windowText.steepTo" inputmode="decimal" placeholder="18" :aria-invalid="!!windowError.steep" />
            </div>
          </div>
          <span v-if="windowError.steep" class="field-error">{{ windowError.steep }}</span>
          <span v-else-if="recipeSteepNote" class="hint">
            For this brew. The recipe's: {{ recipeSteepNote }}.
            <button class="btn-link small" type="button" @click="resetWindow()">Use it</button>
          </span>
          <span v-else-if="steepWindow" class="hint">You get a reminder when it opens (Settings → Notifications).</span>
        </fieldset>
        <!-- Every other brew: the timer's target for this brew (espresso: the shot time), the recipe's for the batch to start with. -->
        <fieldset v-if="!longStyle && show('brew.window')" class="window">
          <legend>{{ espresso ? 'Target shot time' : 'Target finish' }}</legend>
          <div class="window-row">
            <div class="field">
              <label for="finish-from">From</label>
              <TimeInput id="finish-from" v-model="windowText.finishFrom" placeholder="m:ss" :aria-invalid="!!windowError.finish" @input="finishEdited = true" />
            </div>
            <span class="dash" aria-hidden="true">–</span>
            <div class="field">
              <label for="finish-to">To</label>
              <TimeInput id="finish-to" v-model="windowText.finishTo" placeholder="m:ss" :aria-invalid="!!windowError.finish" @input="finishEdited = true" />
            </div>
          </div>
          <span v-if="windowError.finish" class="field-error">{{ windowError.finish }}</span>
          <span v-else-if="recipeFinishNote" class="hint">
            For this brew. The recipe's{{ timed.shiftSec ? ', for this batch' : '' }}: {{ recipeFinishNote }}.
            <button class="btn-link small" type="button" @click="resetWindow()">Use it</button>
          </span>
        </fieldset>
      </section>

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

      <div class="stack">
        <template v-if="longStyle">
          <button class="btn btn-primary btn-block" type="button" :disabled="!bean || !setupReady" @click="leaveSetup('steep')">Start steep</button>
          <button class="btn btn-secondary btn-block" type="button" :disabled="!bean || !setupReady" @click="logWithoutTimer">
            Log a finished one
          </button>
        </template>
        <template v-else>
          <button class="btn btn-primary btn-block" type="button" :disabled="!bean || !setupReady" @click="leaveSetup('timing')">
            {{ espresso ? 'Open shot timer' : timerSteps.length ? 'Open timer' : 'Open stopwatch' }}
          </button>
          <button class="btn btn-secondary btn-block" type="button" :disabled="!bean || !setupReady" @click="logWithoutTimer">
            Log a brew without the timer
          </button>
        </template>
        <p v-if="setupMissingText" class="muted small setup-missing" aria-live="polite">{{ setupMissingText }}</p>
      </div>
    </template>

    <!-- 2. Timer -->
    <template v-else-if="stage === 'timing'">
      <button class="btn-link cancel" type="button" @click="stage = 'setup'">← Cancel brew</button>
      <BrewTimer
        :recipe-name="recipe?.name ?? 'Brew'"
        :subtitle="timerSubtitle"
        :steps="timerSteps"
        :prep-steps="recipeSteps.prep"
        :espresso="espresso"
        :method-kind="recipe?.brewer.kind ?? itemKind"
        :flow-unit="recipe?.flowUnit ?? 'g_s'"
        :expected-finish-min-sec="timerFinish.min"
        :expected-finish-max-sec="timerFinish.max"
        :first-drop-window="firstDropWindow"
        :machine="machine"
        :water-temp-c="timerWaterTemp"
        :finish-offset-sec="finishOffset"
        @complete="onTimerComplete"
      />
    </template>

    <!-- 2b. Start a long cold brew: the recipe's steps as a checklist, then it's saved steeping. -->
    <section v-else-if="stage === 'steep'" class="stack">
      <button class="btn-link cancel" type="button" @click="stage = 'setup'">← Back to setup</button>
      <h1>Start the steep</h1>
      <p class="muted">
        {{ beanLabel }}<template v-if="recipe"> · {{ recipe.name }}</template> · {{ draft.dose }} g : {{ draft.water }} g<template v-if="draft.grind"> · grind {{ draft.grind }}</template>
      </p>
      <section v-if="recipeSteps.prep.length || timerSteps.length" class="card stack">
        <h2>Steps</h2>
        <label v-for="(st, i) in [...recipeSteps.prep, ...timerSteps]" :key="i" class="checkbox">
          <input type="checkbox" />
          {{ stepTitle(st) }}<template v-if="st.targetWaterGrams !== null"> · to {{ formatGrams(st.targetWaterGrams) }} g</template>
        </label>
      </section>
      <section class="card stack">
        <p class="muted small">
          <template v-if="draft.steepTemp">{{ draft.steepTemp === 'fridge' ? 'In the fridge' : 'At room temperature' }}. </template>
          <template v-if="steepWindow">Steep for {{ steepWindow }}<template v-if="recipeSteepNote"> (changed for this brew)</template>. </template>It's saved as steeping now; finish it from the journal when it's done, and rate it then.
        </p>
      </section>
      <p v-if="saveError" class="form-error" role="alert">{{ saveError }}</p>
      <button class="btn btn-primary btn-block" type="button" :disabled="saving" @click="startSteep">{{ saving ? 'Saving…' : 'Start steeping' }}</button>
    </section>

    <!-- 3. Log -->
    <form v-else-if="stage === 'log'" class="stack" novalidate @submit.prevent="save()">
      <h1>How was it?</h1>
      <p class="muted">
        {{ beanLabel }}<template v-if="drink"> · {{ drink.name }}</template><template v-if="madeSize"> · {{ formatSize(madeSize) }}</template
        ><template v-if="recipe"> · {{ recipe.name }}</template>
      </p>
      <FinishDrinkCard v-if="drink" :drink="drink" :factor="sizeScale" :size-label="madeSize ? formatSize(madeSize) : null" />
      <!-- Settings → Brew setup: the repeated brew's notes, as a reminder (not copied). -->
      <section v-if="repeatNotes" class="card notes-reminder">
        <h2>Last time ({{ repeatLabel(repeatFrom!.log).when }})</h2>
        <p v-if="repeatFrom!.log.tastingNotes">{{ repeatFrom!.log.tastingNotes }}</p>
        <p v-if="repeatFrom!.log.drinkTastingNotes"><span class="muted">The drink:</span> {{ repeatFrom!.log.drinkTastingNotes }}</p>
      </section>
      <section class="card">
        <p v-if="stepMarksLine" class="muted small marks-line">{{ stepMarksLine }}</p>
        <QuickEntryDialog v-model="draft" :open="quickOpen" :steps="quickEntrySteps" :espresso="espresso" :recipe-style="recipe?.style?.brewsLike ?? null" :vessels="vessels" :saving="saving" @save="quickSave" @full-form="quickOpen = false" />
        <BrewFields v-model="draft" :errors="parsed.errors" :show-errors="submitted" :grinders="grinders" :water-profiles="waterProfiles" :vessels="vessels" :prep-tools="prepTools" :problems="problems" :guests="guests" :method-kind="recipe?.brewer.kind ?? null" :brewer-id="recipe?.brewer.id ?? null" :expected-yield-grams="expectedYield" :espresso="espresso" :drink-tasting="drinkTasting" :recipe-style="recipe?.style?.brewsLike ?? null" :iced="recipe?.targetIceGrams != null" :concentrate="recipe?.dilutionRatio != null" :expected-ey="nudgeEy" :expected-time-sec="nudgeTimeSec" :expected-temp-c="nudgeTempC" :experiment="!!experimentCup">
          <template #time-note>
            <span v-if="finishOffsetNote" class="hint offset-note" aria-live="polite">
              {{ formatFinishOffset(finishOffsetNote.takenOff) }} offset
              <button class="btn-link small" type="button" @click="undoFinishOffset">Undo</button>
            </span>
          </template>
        </BrewFields>
      </section>
      <p v-if="saveError" class="form-error" role="alert">{{ saveError }}</p>
      <div v-if="userPrefs.rateReminders" class="rate-later">
        <label class="checkbox" :class="{ off: !deliverable }">
          <input v-model="rateLater" type="checkbox" :disabled="!deliverable" />
          Rate later: remind me in {{ formatDelay(userPrefs.rateReminderMinutes) }}
        </label>
        <p v-if="!deliverable" class="muted small">
          No notification service is on yet: <RouterLink :to="{ name: 'settings-notifications' }">set one up</RouterLink>.
        </p>
        <p v-else-if="rateLater" class="muted small">Leave the rating for now. If you rate it before saving, no reminder is sent.</p>
      </div>
      <button class="btn btn-primary btn-block" type="submit" :disabled="saving">{{ saving ? 'Saving…' : 'Save brew' }}</button>
    </form>

    <!-- 4. Saved -->
    <template v-else>
      <section class="card stack saved">
        <h1>{{ steepStarted ? 'Steeping ✓' : 'Brew saved ✓' }}</h1>
        <RouterLink v-if="experimentCup" class="btn btn-secondary" :to="{ name: 'experiment', params: { id: experimentCup.experiment.id } }">Back to {{ experimentCup.experiment.name }}</RouterLink>
        <!-- A long cold brew: finished and rated later, from the journal. -->
        <template v-if="steepStarted">
          <p v-if="readyFrom" class="muted">Ready from {{ readyFrom }} ({{ steepStarted.window }}).</p>
          <p v-if="steepStarted.reminder === 'queued'" class="muted">We'll remind you when it's ready to filter.</p>
          <p v-else-if="steepStarted.reminder" class="muted small">
            No reminder{{ steepStarted.reminder === 'off' ? ': steep reminders or every notification service are off (Settings → Notifications)' : ": it couldn't be set" }}.
          </p>
          <p class="muted">When it's done, open it in the journal and tap Finish to add the steep time, yield and how it tasted.</p>
        </template>
        <!-- Rate later: the AI waits for the rating, offered with it on the entry. -->
        <template v-else-if="reminder">
          <p v-if="reminder === 'queued'" class="muted">
            We'll remind you to rate it in {{ formatDelay(userPrefs.rateReminderMinutes) }}.<template v-if="aiAvailable"> The AI suggestion comes with the rating.</template>
          </p>
          <p v-else class="form-error" role="alert">
            The reminder couldn't be set{{ reminder === 'off' ? ': no notification service is on (Settings → Notifications)' : '' }}. Rate it from the journal when you're ready.
          </p>
        </template>
        <p v-else-if="aiNeedsRating && aiAvailable" class="muted">Rate it in the journal to get an AI suggestion: this workspace only analyzes rated brews.</p>
        <template v-else-if="aiAvailable">
          <p v-if="aiState === 'queued' && savedDueAt" class="muted" aria-live="polite">
            An AI suggestion for your next brew of {{ beanLabel }} is on its way at {{ formatClock(savedDueAt) }}. It'll show here and in the journal.
          </p>
          <p v-else-if="aiState !== 'waiting'" class="muted">Want a suggestion for your next brew of {{ beanLabel }}?</p>
          <AiNoteField v-if="aiState === 'idle' || aiState === 'error' || aiState === 'queued'" id="analyze-note" v-model="analyzeNote" />
          <button v-if="aiState === 'idle' || aiState === 'error' || aiState === 'queued'" :class="['btn', aiState === 'queued' ? 'btn-secondary' : 'btn-primary']" type="button" @click="requestAnalysis">
            {{ aiState === 'queued' ? 'Analyze now' : 'Get AI suggestion' }}
          </button>
          <button v-if="aiState === 'idle' || aiState === 'error' || aiState === 'queued'" class="btn-link small preview-link" type="button" @click="previewing = 'analysis'">
            Preview what's sent
          </button>
          <p v-if="aiState === 'error'" class="form-error" role="alert">{{ aiError }}</p>
          <p v-if="aiState === 'waiting'" class="muted" aria-live="polite">Analyzing your brew… this usually takes a few seconds.</p>
          <p v-if="aiState === 'slow'" class="muted" aria-live="polite">
            Still working on it. It'll show up in the journal.
          </p>
          <AnalysisCard v-if="analysis" :analysis="analysis" :can-rate="workspaces.canEdit" />
        </template>
      </section>
      <FinishDrinkCard v-if="drink" :drink="drink" :factor="sizeScale" :size-label="madeSize ? formatSize(madeSize) : null" />
      <div class="stack">
        <button class="btn btn-secondary btn-block" type="button" @click="brewAgain">Brew again</button>
        <RouterLink v-if="savedLogId" class="btn btn-secondary btn-block" :to="{ name: 'journal-entry', params: { id: savedLogId } }">
          View in journal
        </RouterLink>
      </div>
    </template>
  </main>

  <ConfirmDialog :open="abandonOpen" title="Abandon this brew?" @cancel="answerAbandon(false)">
    <p>The timer and anything you've entered for this brew will be lost.</p>
    <template #actions>
      <button class="btn btn-danger" type="button" @click="answerAbandon(true)">Abandon brew</button>
      <button class="btn btn-secondary" type="button" @click="answerAbandon(false)">Keep brewing</button>
    </template>
  </ConfirmDialog>
  <AiRequestDialog :open="previewing !== null" :load="loadPreview" preview @close="previewing = null" />
</template>

<style scoped>
/* Under Total time: the offset, with Undo beside it. */
.offset-note {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
}
.notes-reminder h2 {
  font-size: 1rem;
  margin: 0 0 var(--space-1);
}
.notes-reminder p {
  margin: 0;
  white-space: pre-line;
}
.rate-later {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.rate-later p {
  margin: 0;
}
.rate-later .checkbox.off {
  color: var(--text-muted);
}
.repeat {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.repeat p {
  margin: 0;
}
.repeat-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: stretch;
}
.repeat-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0;
  text-align: left;
  flex: 1 1 9rem;
  min-width: 0;
}
.repeat-btn .small {
  font-weight: 400;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}
.repeat-pick {
  align-self: center;
}
h1 {
  font-size: 1.5rem;
}
h2 {
  font-size: 1.1rem;
}
.prep-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
}
p {
  margin: 0;
}
.setup-missing {
  text-align: center;
}
.recipe-summary {
  font-size: 0.9rem;
  margin-top: calc(-1 * var(--space-2));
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
.advice {
  margin: 0;
  padding-left: 1.2rem;
}
.small {
  font-size: 0.85rem;
}
.batch {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.batch p {
  margin: 0;
}
.batch-reset {
  align-self: flex-start;
  margin: calc(-1 * var(--space-2)) 0 0 calc(-1 * var(--space-2));
}
.finish-with ul {
  margin: var(--space-1) 0 0;
  padding-left: var(--space-4);
}
.batch-label {
  font-weight: 600;
}
.empty-category {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.empty-category p {
  margin: 0;
}
.size-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}
.size-row input {
  width: 6rem;
}
.size-row select {
  width: auto;
}
.scale-slider label {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.scale-factor {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.scale-slider input[type='range'] {
  width: 100%;
  min-height: var(--tap);
  margin: 0;
  accent-color: var(--brand);
  /* A vertical swipe over it scrolls the page; only a sideways drag moves it. */
  touch-action: pan-y;
}
/* ×1 sits a third of the way along: (1 − 0.5) / (2 − 0.5). */
.scale-ends {
  display: grid;
  grid-template-columns: 1fr 2fr;
  position: relative;
}
.scale-ends span:nth-child(2) {
  position: absolute;
  left: calc(100% / 3);
  transform: translateX(-50%);
}
.scale-ends span:last-child {
  justify-self: end;
}
.batch-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2);
}
.batch-row.two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.batch-row input {
  width: 100%;
  min-width: 0;
}
.ratio-input {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}
.ratio-input span {
  color: var(--text-muted);
  white-space: nowrap;
}
.cancel {
  align-self: flex-start;
  margin: calc(-1 * var(--space-2)) 0 calc(-1 * var(--space-2)) calc(-1 * var(--space-2));
}
.manage {
  float: right;
  font-weight: 600;
  font-size: 0.85rem;
}
.new-grinder {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius);
  background: var(--brand-tint);
}
.grow {
  flex: 1;
  min-width: 10rem;
}
.full {
  flex-basis: 100%;
}
.note {
  color: var(--brand);
  background: var(--brand-tint);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius);
}
.window {
  border: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.window legend {
  font-weight: 600;
  font-size: 0.9rem;
  padding: 0;
  margin-bottom: var(--space-1);
}
.window-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: end;
  gap: var(--space-2);
}
.window .dash {
  padding-bottom: 0.6rem;
  color: var(--text-muted);
}
.grind-hint {
  margin-top: calc(-1 * var(--space-2));
}
.saved h1 {
  color: var(--success);
}
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
}
</style>
