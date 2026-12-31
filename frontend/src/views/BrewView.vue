<script setup lang="ts">
// The brew flow: set up (bean, recipe, AI starting point) -> timer -> log -> saved
// (+ optional AI suggestion for next time). docs/api/README.md §6/§8,
// docs/timer_architecture.md.
import { computed, nextTick, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { beansApi } from '../api/beans';
import { brewLogsApi, type BrewLogInput } from '../api/brews';
import { ApiError, errorMessage } from '../api/client';
import { recipesApi } from '../api/recipes';
import { MAX_SUGGEST_BREWS, SUGGEST_ALTERNATIVES, type Bean, type BrewLog, type Recipe, type BrewerMethod, type SuggestionBatch, type SuggestionRequest, type SuggestedAlternative } from '../api/types';
import RepeatBrewPicker from '../components/RepeatBrewPicker.vue';
import FridgeCard from '../components/FridgeCard.vue';
import RecapBanner from '../components/RecapBanner.vue';
import ScaleBar from '../components/ScaleBar.vue';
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
import { isOldSetting } from '../lib/grindDial';
import { grinderCanDo, grinderChoices } from '../lib/grinderStart';
import { convertSize, defaultSize, formatSize, SERVING_UNITS, sizeFactor, type Size } from '../lib/servings';
import AppHeader from '../components/AppHeader.vue';
import BrewMoreOptions from '../components/BrewMoreOptions.vue';
import EasyRating from '../components/EasyRating.vue';
import EasyUntimed from '../components/EasyUntimed.vue';
import BrewSaved, { type SteepStarted } from '../components/BrewSaved.vue';
import BrewSetupBatch from '../components/BrewSetupBatch.vue';
import BrewSetupDetails from '../components/BrewSetupDetails.vue';
import BrewSetupPrep from '../components/BrewSetupPrep.vue';
import BrewSetupRatio from '../components/BrewSetupRatio.vue';
import BrewSetupSuggest, { type SuggestForm } from '../components/BrewSetupSuggest.vue';
import BrewFields from '../components/BrewFields.vue';
import QuickEntryDialog from '../components/QuickEntryDialog.vue';
import { quickSteps } from '../lib/quickEntry';
import BrewTimer from '../components/BrewTimer.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import FinishDrinkCard from '../components/FinishDrinkCard.vue';
import { afterPrep, formatMark, heldSec } from '../lib/marks';
import { applyFinishOffset, finishOffsetFor, formatFinishOffset } from '../lib/finishOffset';
import { recipePrep } from '../lib/prepTools';
import { pourTargets } from '../lib/pourRate';
import { splitPrep, stepTitle } from '../lib/steps';
import { useScaleFill } from '../composables/useScaleFill';
import { useBrewBatch } from '../composables/useBrewBatch';
import { useBrewWindow } from '../composables/useBrewWindow';
import { useEasyMode } from '../composables/useEasyMode';
import { parseEasyBrew, type UnsavedValue, useEasySave } from '../composables/useEasySave';
import { type BrewStage, useAbandonGuard } from '../composables/useAbandonGuard';
import { amountsValid, type BrewDraft, type BrewValues, emptyDraft, forWhoError, noAttributes, parseBrewDraft, type RatingPicks, ratingValues, setupErrors, setVessel } from '../lib/brewDraft';
import { firstActiveVessel } from '../lib/vessels';
import { hoursText, steepWindowText } from '../lib/coldBrew';
import { notificationsApi } from '../api/notifications';
import { canRemind, formatDelay } from '../lib/notifications';
import { useAuthStore } from '../stores/auth';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import { batchSuffix, beanLabel as pickerLabel, inBrewPicker, restReady, restingUntil, roastAgeDays } from '../lib/beans';
import { amount, formatGrams, formatGrind, formatListDay, formatTime, num, timerAmounts } from '../lib/format';
import { chooseGrind, sourceToFilters, startingParameters, withRoute, type GrindSource, type StartingParameters, keptOverSuggestion } from '../lib/suggest';
import { useParameterSuggestion } from '../composables/useParameterSuggestion';
import { startTriggerFor } from '../lib/startTrigger';
import { useScaleStore } from '../stores/scale';
import { useWorkspaceStore } from '../stores/workspace';
import { useChatProposalStore } from '../stores/chatProposal';
import type { ChatBrewProposal } from '../api/chats';
import { followsTarget, ratioText as formatRatio, ratioWater, scaleSteps, scaleStepTimes, resolveStepTemps, waterShare } from '../lib/scale';
import { parseTemp, tempText } from '../lib/units';
import { DEFAULT_PREFERENCES, usePreferences } from '../composables/usePreferences';

const workspaces = useWorkspaceStore();
const btScale = useScaleStore();
const route = useRoute();
const router = useRouter();
const { prefs, settings, temperatureUnit } = usePreferences();
const stage = ref<BrewStage>('setup');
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
// A route's values go into the brew only once its "Use these values" is
// tapped; the brew then records the suggestion and route it came from.
const usedRoute = ref<number | null>(null);
const usedSuggestion = computed(() => (suggestion.value && usedRoute.value !== null ? withRoute(suggestion.value, usedRoute.value) : null));
function suggestionLink(): { suggestionId: string; suggestionRoute: number } | Record<string, never> {
  const p = usedSuggestion.value;
  return p && usedRoute.value !== null ? { suggestionId: p.id, suggestionRoute: usedRoute.value } : {};
}

// Espresso recipes record dose → shot weight instead of water (docs/api/brew-logs.md §6).
const espresso = computed(() => recipe.value?.brewer.kind === 'espresso');

// Brew details: pre-filled from the recipe / suggestion, edited in the log form.
const draft = reactive(emptyDraft());
const { fill: fillFromScale, fromScale, undo: undoScaleFill } = useScaleFill(draft);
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

// The batch on setup, which the timer, the log form's targets and the save use too.
const brewBatch = useBrewBatch({ recipe, bean, brewers, espresso, draft });
const { lead, ratio, share, filterRecipe, shotRecipe, batch, shot, resetBatch, applyRatio, setupGroundOut } = brewBatch;

// Optional setup fields the workspace hides (Settings → Fields). Setup is
// always a new brew, so nothing recorded needs revealing.
const { show } = useFieldVisibility();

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
    badAmounts: easy.value && !amountsValid(draft, recipe.value?.brewer.kind ?? null, shot.value?.yield ?? null) ? (espresso.value ? 'shot' : 'water') : null,
    finishError: !longStyle.value && !!windowError.value.finish,
    steepError: longStyle.value && !!windowError.value.steep,
  }),
);
const setupReady = computed(() => !setupMissingText.value);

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
watch([recipeId, () => draft.grinderId], ([, now], [, was]) => {
  if (stage.value !== 'setup') return; // brewed already: the log form keeps what was used (grindKeeper)
  if (now !== was) draft.grind = ''; // typed for the other grinder's dial
  if (draft.grinderId !== NEW_GRINDER) void refreshGrind();
});
watch(beanId, () => suggester.reset());

// Which earlier brews to send, as filters like Repeat a brew's: none is best
// match, falling back across recipes, brewers and similar beans. Each visit
// starts on the workspace's default (Settings → AI); a filter isn't kept.
const suggestForm = reactive<SuggestForm>({ filters: { bean: '', method: '' }, onlyMine: true, max: 5, alternatives: [], note: '' });
watch(
  () => workspaces.current?.id,
  () => {
    Object.assign(suggestForm.filters, sourceToFilters(settings.value.suggestSource));
    const savedMax = Number(recall('suggestMax'));
    suggestForm.max = Number.isInteger(savedMax) && savedMax >= 1 && savedMax <= MAX_SUGGEST_BREWS ? savedMax : settings.value.suggestMaxBrews;
    const savedAlts = recall('suggestAlternatives'); // "none" when none were ticked
    suggestForm.alternatives = savedAlts === null ? [...settings.value.suggestAlternatives] : SUGGEST_ALTERNATIVES.filter((k) => savedAlts.split(',').includes(k));
  },
  { immediate: true },
);

function suggest(body: SuggestionRequest): void {
  const ws = workspaces.current?.id;
  if (!ws) return;
  remember('suggestMax', String(suggestForm.max));
  remember('suggestAlternatives', suggestForm.alternatives.join(',') || 'none');
  void suggester.ask(ws, body);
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

// The saved page's one-off note for the AI (docs/api/auth.md §1c).
const analyzeNote = ref('');

// The batch as it stands: the barista's choice, which the AI keeps and the timer's header shows.
function plannedBatch(): SuggestionBatch {
  if (shotRecipe.value) return { doseGrams: shot.value?.dose ?? null, waterGrams: null, iceGrams: null, yieldGrams: shot.value?.yield ?? null };
  if (filterRecipe.value) return { doseGrams: batch.value?.dose ?? null, waterGrams: batch.value?.water ?? null, iceGrams: batch.value?.ice ?? null, yieldGrams: null };
  return { doseGrams: num(draft.dose), waterGrams: num(draft.water), iceGrams: num(draft.ice), yieldGrams: null };
}
// What the suggested ratio kept, for the card ("your 300 g of water").
const ratioKept = ref('');
// A new suggestion (or none) waits to be used; filling the brew in is a tap.
// By id: a vote saved on this one returns it again, and keeps the route used.
watch(() => suggestion.value?.id, () => {
  usedRoute.value = null;
  ratioKept.value = '';
});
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

// Prep steps come first on the timer page, before Start (docs/api/recipes.md
// §5); the brew clock runs the brew steps after them. Their temperatures are
// this brew's: those that follow the water temp move with it.
const recipeSteps = computed(() => splitPrep(resolveStepTemps(recipe.value?.steps ?? [], timerWaterTemp.value)));
// Pour targets follow the water; with the recipe's stepTimeScaling, the times
// of steps that scale do too, and the finish window moves by what they gain or lose
// (docs/api/recipes.md §5).
const timed = computed(() => {
  const factor = batch.value?.factor ?? 1;
  return scaleStepTimes(scaleSteps(recipeSteps.value.brew, factor), factor, espresso.value ? null : (recipe.value?.stepTimeScaling ?? null));
});
const timerSteps = computed(() => timed.value.steps);
// The temperature set up for this brew, or the recipe's.
const timerWaterTemp = computed(() => {
  const set = draft.temp.trim() ? parseTemp(draft.temp, temperatureUnit.value) : null;
  return set?.ok ? set.value : (recipe.value?.targetTempC ?? null);
});
// How far that moves the step temps that follow it; null = none, or no difference.
const stepTempShift = computed(() => {
  const target = recipe.value?.targetTempC ?? null;
  if (target === null || timerWaterTemp.value === null || !recipe.value?.steps.some(followsTarget)) return null;
  return Math.round((timerWaterTemp.value - target) * 10) / 10 || null;
});
const timerDose = computed(() => (espresso.value ? shot.value?.dose : batch.value?.dose) ?? recipe.value?.targetDoseGrams ?? 0);
// What the log form compares the measured yield / shot weight with.
const expectedYield = computed(() => (espresso.value ? shot.value?.yield : batch.value?.yield) ?? recipe.value?.expectedYieldGrams ?? null);

// The timer: the espresso brewer's controls (for "can't set pressure" notes),
// the first-drop window, and the marks it records.
const machine = computed(() => (espresso.value ? (brewers.value.find((x) => x.id === recipe.value?.brewer.id) ?? null) : null));
const firstDropWindow = computed(() => {
  const r = recipe.value;
  return r && r.firstDropMinSec !== null && r.firstDropMaxSec !== null ? { min: r.firstDropMinSec, max: r.firstDropMaxSec } : null;
});
const marks = ref<Mark[]>([]);
const timerBrewer = computed(() => brewers.value.find((b) => b.id === (recipe.value?.brewer.id ?? brewerId.value)) ?? null);
// Finish offset (lib/finishOffset.ts): the recipe's, else its brewer's.
const finishOffset = computed(() => finishOffsetFor(recipe.value, timerBrewer.value));
// The Finish tap before the offset came off, for the log form's Undo. Kept
// only until the brew is saved or left; never sent.
const finishTap = ref<{ seconds: number; marks: Mark[]; adjusted: number; takenOff: number } | null>(null);
// "Bloom pour ended 0:52 · Pour held 0:12 · Pour logged 1:30": the steps' real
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
function leaveSetup(next: BrewStage): void {
  if (draft.grinderId === NEW_GRINDER) draft.grinderId = '';
  marks.value = [];
  finishTap.value = null;
  if (next !== 'untimed') dropUntimed(); // another brew, or another way to log it
  // Fixed here: the log form's temperature is what was measured, not this.
  brewTempShift.value = stepTempShift.value;
  stage.value = next;
}
// Long cold styles (lib/coldBrew.ts) have no timer: Start steep saves the brew
// as steeping, to finish from the journal when it's done.
const steepStarted = ref<SteepStarted | null>(null); // the steep just started

// The window this brew aims for (docs/api/brew-logs.md §6), set on setup.
const brewWindow = useBrewWindow(recipe, computed(() => timed.value.shiftSec));
const { windowText, finishEdited, windowError, steepWindow, recipeSteepNote, timerFinish, longStyle, setFinishText, resetWindow, windowValues } = brewWindow;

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
  const easyStart = easy.value ? easyBrew(start) : null;
  const values = easyStart ? easyStart.values : parseBrewDraft(start, recipe.value?.brewer.kind ?? null, false, temperatureUnit.value, grinder.value).values;
  if (!ws || !bean.value || !values) return;
  unsavedValues.value = easyStart?.unsaved ?? [];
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
  if (easy.value) return openUntimed();
  draft.time = '';
  leaveSetup('log');
}
function onTimerComplete(tapSeconds: number, tapMarks: Mark[] = [], scaleGrams: number | null = null): void {
  const { seconds, marks: timerMarks, takenOff } = applyFinishOffset(tapSeconds, tapMarks, finishOffset.value);
  finishTap.value = takenOff ? { seconds: tapSeconds, marks: tapMarks, adjusted: seconds, takenOff } : null;
  draft.time = formatTime(seconds);
  marks.value = afterPrep(timerMarks, recipeSteps.value.prep.length);
  timerSec.value = seconds;
  // The first drop goes in the log's field, where it can be fixed or typed in.
  const drop = timerMarks.find((m) => m.kind === 'first_drop');
  draft.firstDrop = drop ? String(drop.atSec) : '';
  fillFromScale(scaleGrams, brewKind.value);
  if (easy.value) return saveAtFinish();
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

const { abandonOpen, answerAbandon } = useAbandonGuard(stage, brewAgain);

// Log form
const saving = ref(false);
const saveError = ref('');
const submitted = ref(false);
const savedLogId = ref<string | null>(null);
const savedUnrated = ref(false);
const savedDueAt = ref<string | null>(null); // an automatic analysis on its way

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

// The brew as it's sent, from the log form or easy mode's Finish.
function brewInput(beanUsed: Bean, values: BrewValues, firstDropSec: number | null): BrewLogInput {
  return {
    beanId: beanUsed.id,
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
    // The steps' real times, plus the first drop from the log's field. A time
    // typed shorter than a tap drops that tap.
    marks: [
      ...(recipe.value ? marks.value.filter((m) => m.kind !== 'first_drop' && m.atSec <= values.actualTimeSec) : []),
      ...(firstDropSec !== null ? [{ kind: 'first_drop' as const, stepOrder: null, atSec: firstDropSec }] : []),
    ],
  };
}
function showSaved(brewLog: BrewLog, unrated = brewLog.rating === null && brewLog.drinkRating === null): void {
  savedLogId.value = brewLog.id;
  savedUnrated.value = unrated;
  savedDueAt.value = brewLog.analysisDueAt;
  stage.value = 'saved';
}

async function save(): Promise<void> {
  submitted.value = true;
  const ws = workspaces.current?.id;
  const values = parsed.value.values;
  if (!ws || !bean.value || !values) return;
  // Already rated after all: a normal save (no reminder, and the AI is offered).
  const unrated = values.rating === null && (values.drinkRating ?? null) === null;
  const remind = rateLater.value && deliverable.value && unrated;
  saving.value = true;
  saveError.value = '';
  try {
    const { brewLog, reminder: outcome } = await brewLogsApi.create(ws, {
      ...brewInput(bean.value, values, parsed.value.firstDropSec),
      ...(remind ? { remindToRate: true } : {}),
    });
    if (!experimentCup.value) rememberBrew(values);
    reminder.value = remind ? (outcome ?? 'unavailable') : null;
    showSaved(brewLog, unrated);
  } catch (err) {
    saveError.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

// Easy mode: Finish saves the brew by itself (useEasySave.ts). If something it
// can't be saved without is wrong after all, the log form asks for it.
const unsavedValues = ref<UnsavedValue[]>([]);
const toRate = shallowRef<BrewLog | null>(null); // just saved, on the rating page
const easySave = useEasySave((brewLog, input, outcome) => {
  rememberBrew({ ...input, actualYieldGrams: null }); // no vessel was chosen
  if (untimed.value) return showSaved(brewLog); // rated already
  reminder.value = input.remindToRate ? (outcome ?? 'unavailable') : null;
  toRate.value = brewLog;
  stage.value = 'rating';
});
const easyBrew = (from: BrewDraft, over: { fromScale?: boolean; repeated?: boolean } = {}) =>
  parseEasyBrew(from, {
    kind: recipe.value?.brewer.kind ?? null,
    shotGrams: expectedYield.value,
    fromScale: fromScale.value === 'yieldGrams',
    repeated: !!repeatFrom.value,
    waterProfileId: repeatFrom.value ? draft.waterProfileId : newBrewWater(),
    tempUnit: temperatureUnit.value,
    grinder: grinder.value,
    ...over,
  });
function saveEasy({ values, firstDropSec, unsaved }: ReturnType<typeof easyBrew>, rated?: Partial<BrewLogInput>): void {
  const ws = workspaces.current?.id;
  if (!ws || !bean.value || !values) {
    submitted.value = true;
    stage.value = 'log';
    return;
  }
  unsavedValues.value = unsaved;
  const forGuests = !values.forMe || !!values.guestIds?.length || !!values.unnamedGuests; // no reminder, as on the log form
  const remind = userPrefs.value.rateLaterDefault && deliverable.value && !forGuests;
  easySave.start(ws, { ...brewInput(bean.value, values, firstDropSec), ...(rated ?? (remind ? { remindToRate: true } : {})) }, !!rated);
  if (!rated) stage.value = 'saving';
}
const saveAtFinish = () => saveEasy(easyBrew(draft));
function doneRating(log: BrewLog): void {
  // The worker skips a rated brew's, and the server cancels it for a guest's.
  if (log.rating !== null || log.drinkRating !== null || log.quickTastes?.length || log.guests.length || log.unnamedGuests) reminder.value = null;
  showSaved(log);
}

// Easy mode without the timer (EASY-MODE-45 to 47): the rating page first, and
// Done saves the brew. What's picked there outlasts Back to setup, and so does
// a failed save, so the next Done changes that brew instead of saving a second.
const untimed = ref<(RatingPicks & { time: string }) | null>(null);
let untimedRepeat: typeof repeatFrom.value = null; // the brew its guests were copied from
function openUntimed(): void {
  if (!untimed.value || untimedRepeat !== repeatFrom.value) {
    untimedRepeat = repeatFrom.value;
    const { forGuests, forMe, guestIds, unnamedGuests } = untimedRepeat && !forWhoError(draft) ? draft : emptyDraft();
    untimed.value = { time: '', stars: null, tastes: [], ...untimed.value, forWho: { forGuests, forMe, guestIds: [...guestIds], unnamedGuests } };
  }
  leaveSetup('untimed');
}
function saveUntimed(): void {
  const picks = untimed.value;
  if (!picks) return;
  // An earlier timer's first drop isn't this brew's.
  const brewed = easyBrew({ ...draft, ...picks.forWho, time: picks.time, firstDrop: '' }, { fromScale: false, repeated: true });
  saveEasy(brewed, ratingValues(picks, drinkTasting.value));
}
function dropUntimed(): void {
  untimed.value = null;
  easySave.reset();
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

// Also the rating page's Undo: setup as it was, with what the brew repeated.
function backToSetup(): void {
  undoScaleFill();
  dropUntimed();
  unsavedValues.value = [];
  toRate.value = null;
  reminder.value = null;
  finishTap.value = null;
  stage.value = 'setup';
}
function brewAgain(): void {
  backToSetup();
  savedLogId.value = null;
  savedDueAt.value = null;
  steepStarted.value = null;
  draft.rating = null;
  draft.notes = '';
  draft.problemIds = [];
  draft.flavors = [];
  draft.drinkRating = null;
  draft.drinkNotes = '';
  Object.assign(draft, { beanIn: '', groundOut: '', yieldGrams: '', tds: '', jarWater: '', firstDrop: '', attributes: noAttributes(), forGuests: false, forMe: true, guestIds: [], unnamedGuests: 0 } satisfies Partial<BrewDraft>);
  analyzeNote.value = '';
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
    const base = grinder.value && isOldSetting(grinder.value, b.grindSetting) ? '' : formatGrind(b.grindSetting, grinder.value);
    draft.grind = o.grindSteps !== undefined ? (stepGrind(base, o.grindSteps, grinder.value) ?? base) : base;
    draft.rpm = '';
    grindSource.value = 'none';
  }
  experimentCountsAsBrew.value = false;
  experimentCup.value = { experiment: e, option: o, missing };
}
// Easy mode (docs/api/auth.md §1): setup's main choices, the rest under More
// options, which opens when a value folded in there has an error. A batch
// that makes no sense with a good amount typed last has a bad ratio.
const { easy, shotIn } = useEasyMode(experimentCup, stage);
const boxErrors = computed(() => setupErrors(draft, parsed.value.errors));
const foldedError = computed(
  () =>
    !!(longStyle.value ? windowError.value.steep : windowError.value.finish) ||
    (show('brew.rpm') && !!boxErrors.value.rpm) ||
    (show('brew.grinderWeights') && !!(boxErrors.value.beanIn || boxErrors.value.groundOut)) ||
    (ratio.value !== null && amount(lead.value.text) > 0 && !(espresso.value ? shot.value : batch.value)),
);
const suggestCard = computed(() => ({
  modelValue: suggestForm,
  suggester,
  suggestion: suggestion.value,
  usedRoute: usedRoute.value,
  ratioKept: ratioKept.value,
  bean: bean.value,
  recipe: recipe.value,
  brewerId: brewerId.value,
  grinders: grinders.value,
  grinderId: draft.grinderId === NEW_GRINDER ? '' : draft.grinderId,
  batch: plannedBatch(),
  canSwitchTo,
}));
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
      proposalGrind.value = grinder.value && isOldSetting(grinder.value, p.grindSetting) ? null : { grinderId: p.grinderId, recipeId: recipeId.value, grind: formatGrind(p.grindSetting, grinder.value) };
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
    plan.grinderId && log.actualGrindSetting !== null && !(log.grinder && isOldSetting(log.grinder, log.actualGrindSetting))
      ? { grinderId: plan.grinderId, recipeId: plan.recipeId, grind: formatGrind(log.actualGrindSetting, log.grinder), rpm: log.grindRpm === null ? '' : String(log.grindRpm) }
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
    <ScaleBar v-if="workspaces.canEdit && stage !== 'timing'" />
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

      <BrewSetupSuggest v-bind="suggestCard" :part="easy ? 'main' : undefined" @ask="suggest" @use="useSuggestion" @switch="switchTo" />

      <BrewSetupBatch
        v-model:grind-source="grindSource"
        :model-value="draft"
        :brew-batch="brewBatch"
        :brew-window="brewWindow"
        :recipe="recipe"
        :bean="bean"
        :grinder="grinder"
        :brew-kind="brewKind"
        :espresso="espresso"
        :last-setting="lastSetting"
        :repeated="repeatFrom?.log ?? null"
        :errors="boxErrors"
        :step-temp-shift="stepTempShift"
        :shot-unit="shotIn"
        :easy="easy"
      />

      <BrewMoreOptions v-if="easy" :blocked="foldedError">
        <div class="card stack folded-batch" role="group" aria-label="Batch details">
          <BrewSetupRatio v-if="filterRecipe || shotRecipe" :brew-batch="brewBatch" :espresso="espresso" />
          <BrewSetupDetails :model-value="draft" :brew-batch="brewBatch" :brew-window="brewWindow" :recipe="recipe" :grinder="grinder" :espresso="espresso" :errors="boxErrors" />
        </div>
        <BrewSetupPrep :model-value="draft" :recipe="recipe" :prep-tools="prepTools" />
        <BrewSetupSuggest v-bind="suggestCard" part="more" />
      </BrewMoreOptions>
      <BrewSetupPrep v-else :model-value="draft" :recipe="recipe" :prep-tools="prepTools" />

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
      <div class="timer-top">
        <button class="btn-link" type="button" @click="stage = 'setup'">← Cancel brew</button>
        <ScaleBar plain />
      </div>
      <BrewTimer
        :recipe-name="recipe?.name ?? 'Brew'"
        :bean-name="beanLabel"
        :amounts-line="timerAmounts(plannedBatch(), shotIn)"
        :steps="timerSteps"
        :pour-targets="pourTargets(recipeSteps.brew, timerSteps)"
        :prep-steps="recipeSteps.prep"
        :prep-weights="show('brew.grinderWeights') ? { beanIn: draft.beanIn, groundOut: draft.groundOut, doseGrams: timerDose } : null"
        :espresso="espresso"
        :method-kind="recipe?.brewer.kind ?? itemKind"
        :flow-unit="recipe?.flowUnit ?? 'g_s'"
        :expected-finish-min-sec="timerFinish.min"
        :expected-finish-max-sec="timerFinish.max"
        :first-drop-window="firstDropWindow"
        :machine="machine"
        :water-temp-c="timerWaterTemp"
        :planned-shot-grams="espresso ? expectedYield : null"
        :shot-unit="shotIn"
        :finish-offset-sec="finishOffset"
        :start-trigger="startTriggerFor(recipe, timerBrewer, btScale.firstPour)"
        @prep-weight="(records, text) => (records === 'beans_in' ? (draft.beanIn = text) : setupGroundOut(text))"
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
        <QuickEntryDialog :model-value="draft" :grinder="grinder" :open="quickOpen" :steps="quickEntrySteps" :espresso="espresso" :recipe-style="recipe?.style?.brewsLike ?? null" :vessels="vessels" :guests="guests" :saving="saving" :from-scale="fromScale" :weigh="brewKind === 'filter'" @save="quickSave" @full-form="quickOpen = false" />
        <BrewFields :model-value="draft" :errors="parsed.errors" :show-errors="submitted" :grinders="grinders" :water-profiles="waterProfiles" :vessels="vessels" :prep-tools="prepTools" :problems="problems" :guests="guests" :method-kind="recipe?.brewer.kind ?? null" :brewer-id="recipe?.brewer.id ?? null" :expected-yield-grams="expectedYield" :espresso="espresso" :drink-tasting="drinkTasting" :recipe-style="recipe?.style?.brewsLike ?? null" :iced="recipe?.targetIceGrams != null" :concentrate="recipe?.dilutionRatio != null" :expected-ey="nudgeEy" :expected-time-sec="nudgeTimeSec" :expected-temp-c="nudgeTempC" :experiment="!!experimentCup" :from-scale="fromScale" :weigh="brewKind === 'filter' && !saving">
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

    <!-- 3b. Easy mode: saved at Finish, without the log form. -->
    <section v-else-if="stage === 'saving'" class="card stack">
      <template v-if="easySave.error.value">
        <h1>Not saved yet</h1>
        <p class="form-error" role="alert">{{ easySave.error.value }}</p>
        <button class="btn btn-primary btn-block" type="button" @click="easySave.retry">Try again</button>
      </template>
      <h1 v-else role="status">Saving…</h1>
    </section>

    <!-- 3c. Easy mode without the timer: rated, then saved. -->
    <EasyUntimed
      v-else-if="stage === 'untimed' && untimed"
      v-model="untimed"
      :steep="longStyle"
      :drink-tasting="drinkTasting"
      :guests="guests"
      :saving="easySave.saving.value"
      :error="easySave.error.value"
      @save="saveUntimed"
      @back="stage = 'setup'"
    />

    <!-- 3d. The rating page after Finish. -->
    <EasyRating v-else-if="stage === 'rating' && toRate" :log="toRate" :guests="guests" :unsaved="unsavedValues" @done="doneRating" @undone="backToSetup" />

    <!-- 4. Saved -->
    <template v-else>
      <BrewSaved
        v-model:note="analyzeNote"
        :log-id="savedLogId"
        :bean-label="beanLabel"
        :drink="drink"
        :size-scale="sizeScale"
        :size-label="madeSize ? formatSize(madeSize) : null"
        :experiment="experimentCup?.experiment ?? null"
        :steep-started="steepStarted"
        :reminder="reminder"
        :unrated="savedUnrated"
        :due-at="savedDueAt"
        :unsaved-values="unsavedValues"
        @again="brewAgain"
      />
    </template>
  </main>

  <ConfirmDialog :open="abandonOpen" title="Abandon this brew?" @cancel="answerAbandon(false)">
    <p>The timer and anything you've entered for this brew will be lost.</p>
    <template #actions>
      <button class="btn btn-danger" type="button" @click="answerAbandon(true)">Abandon brew</button>
      <button class="btn btn-secondary" type="button" @click="answerAbandon(false)">Keep brewing</button>
    </template>
  </ConfirmDialog>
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
p {
  margin: 0;
}
/* Nothing to fold in it: no recipe, and the workspace hides the rest. */
.folded-batch:empty {
  display: none;
}
.setup-missing {
  text-align: center;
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
.cancel {
  align-self: flex-start;
  margin: calc(-1 * var(--space-2)) 0 calc(-1 * var(--space-2)) calc(-1 * var(--space-2));
}
.timer-top {
  display: flex;
  align-items: flex-start;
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
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
}
</style>
