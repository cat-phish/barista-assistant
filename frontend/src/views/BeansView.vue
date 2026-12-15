<script setup lang="ts">
// Beans (docs/api/beans.md §4) as a table, split into Active, Resting and
// Archived tabs: filter, sort by any of BEAN_SORT_COLUMNS (headers or the dropdown); a
// row expands to its details and actions. Archiving an unrated bean asks for a
// rating, and unrated archived beans keep asking until rated.
import { computed, onMounted, ref, watch } from 'vue';
import { beanProcessesApi } from '../api/beanProcesses';
import { beansApi, type BeanBrewSummary } from '../api/beans';
import { greenCoffeesApi } from '../api/greenCoffees';
import { ApiError, errorMessage } from '../api/client';
import type { Bean, BeanProcess, DefaultContainerState } from '../api/types';
import AppHeader from '../components/AppHeader.vue';
import BeanTabs from '../components/BeanTabs.vue';
import ContainerPicker from '../components/ContainerPicker.vue';
import WeighFields from '../components/WeighFields.vue';
import { useContainers } from '../composables/useContainers';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import ListControls from '../components/ListControls.vue';
import ListDataBar from '../components/ListDataBar.vue';
import { useSelection } from '../composables/useSelection';
import BeanReviewDialog from '../components/BeanReviewDialog.vue';
import BrewAverageHint from '../components/BrewAverageHint.vue';
import RatingInput from '../components/RatingInput.vue';
import RatingStars from '../components/RatingStars.vue';
import ColumnsDialog from '../components/ColumnsDialog.vue';
import TableHead from '../components/TableHead.vue';
import {
  beanFilter,
  beanFilterOptions,
  beanSortColumns,
  BLEND_TYPES,
  ROAST_TYPES,
  formatAltitude,
  formatPrice,
  formatPricePerGram,
  isBeanFilter,
  daysBetween,
  latestThaw,
  periodsLatestFirst,
  pricePerGram,
  roastAgeDays,
  beanState,
  beanStock,
  restReady,
  restingUntil,
  roastLabel,
  varietyLabel,
  batchSuffix,
  type BeanFilter,
  type BeanSortColumn,
} from '../lib/beans';
import { formatAdded, formatDay, formatListDay, localDateInput, toDateInput } from '../lib/format';
import type { FieldKey } from '../lib/fields';
import { useTableColumns, type TableColumn } from '../lib/tableColumns';
import { isSortKey, recallView, rememberView, sortBy, sortColumnOptions } from '../lib/listSort';
import { reviewChange } from '../lib/beanReview';
import { effectiveRoastAge } from '../lib/roastAge';
import { countResult, startEntry, toCount, type CountEntry } from '../lib/inventory';
import { formatWeight } from '../lib/stats';
import { formatStock, greenStockTotal } from '../lib/roasting';
import { usePreferences } from '../composables/usePreferences';
import { useAiAvailable } from '../composables/useAiAvailable';
import { useWorkspaceStore } from '../stores/workspace';
import { useFieldVisibility } from '../composables/useFieldVisibility';

const props = defineProps<{ state?: 'resting' | 'archived' }>(); // the Resting or Archived tab (route prop)

const workspaces = useWorkspaceStore();
const { altitudeUnit, roastScale, settings, prefs } = usePreferences();
const beans = ref<Bean[]>([]);
const processes = ref<BeanProcess[]>([]); // the workspace's list, for names
// Photos (docs/api/bean-photos.md §4c): the cover in the row, all of them in
// the details; one opens large. Hidden with the field (Settings → Fields).
const { show } = useFieldVisibility();
const photoSrc = (bean: Bean, photoId: string) => beansApi.photoUrl(workspaces.current?.id ?? '', bean.id, photoId);
const viewing = ref<{ bean: Bean; photoId: string } | null>(null);
const loading = ref(true);
const error = ref('');

const tab = computed(() => props.state ?? 'active');
const archived = computed(() => tab.value === 'archived');
const resting = computed(() => tab.value === 'resting');
const inTab = computed(() => beans.value.filter((b) => beanState(b) === tab.value));
// Active and Resting tabs: the stock on hand, resting coffee included
// (docs/api/beans.md §4, "Stock"), and with home roasting and the
// showGreenStock preference on, the green coffee left (docs/api/auth.md §1).
const stock = computed(() => beanStock(beans.value));
const showGreen = computed(() => settings.value.homeRoasting && prefs.value.showGreenStock);
const greenGrams = ref<number | null>(null); // null = not loaded (or failed): no figure
async function loadGreen(): Promise<void> {
  const id = workspaces.current?.id;
  if (!id || !showGreen.value) return;
  try {
    greenGrams.value = greenStockTotal((await greenCoffeesApi.list(id)).greenCoffees);
  } catch {
    greenGrams.value = null; // the bean figures still show
  }
}
watch(showGreen, () => void loadGreen());

// View choices, remembered per workspace and tab. The default matches the
// old list (by roaster).
const viewKey = (what: string) => `beans.${tab.value}.${what}.${workspaces.current?.id ?? ''}`;
const DEFAULT_SORT = 'roaster_asc';
const defaultSort = () => (resting.value ? 'ready_asc' : DEFAULT_SORT); // soonest ready first
const processName = (id: string | null) => (id ? (processes.value.find((p) => p.id === id)?.name ?? null) : null);
const BEAN_SORT_COLUMNS = computed(() => beanSortColumns(processName));
const sortChoices = sortColumnOptions(beanSortColumns());
const filter = ref<BeanFilter>('all');
const filterOptions = computed(() => beanFilterOptions(inTab.value, filter.value));
const sort = ref(defaultSort());
// The view is reused across tabs, so restore that tab's choices when it changes.
function restoreView(): void {
  const savedSort = recallView(viewKey('sort'));
  sort.value = isSortKey(savedSort, BEAN_SORT_COLUMNS.value) ? savedSort : defaultSort();
  const savedFilter = recallView(viewKey('filter'));
  filter.value = isBeanFilter(savedFilter) ? savedFilter : 'all';
  openId.value = null;
}
watch(tab, restoreView);
watch(sort, (v) => rememberView(viewKey('sort'), v));
watch(filter, (v) => rememberView(viewKey('filter'), v));

const filterName = computed(() => {
  const { label } = beanFilter(filter.value);
  return filter.value.includes(':') ? label : label.toLowerCase(); // a variety keeps its spelling
});
const shown = computed(() => sortBy(inTab.value.filter(beanFilter(filter.value).test), sort.value, BEAN_SORT_COLUMNS.value, (b) => b.beanName));
const unrated = computed(() => (archived.value ? inTab.value.filter((b) => b.rating === null) : []));

async function load(): Promise<void> {
  const id = workspaces.current?.id;
  if (!id) return;
  try {
    const [b, p] = await Promise.all([beansApi.list(id), beanProcessesApi.list(id)]);
    beans.value = b.beans;
    processes.value = p.processes;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}
onMounted(async () => {
  restoreView();
  void loadGreen();
  await load();
});

const replace = (updated: Bean) => (beans.value = beans.value.map((b) => (b.id === updated.id ? updated : b)));

// One row open at a time.
const openId = ref<string | null>(null);
const toggle = (id: string) => (openId.value = openId.value === id ? null : id);

// Delete flow (docs/api/beans.md §4 frontend requirement): confirm, try the
// plain DELETE, and only if the server reports brew logs, ask again with the count.
const pending = ref<Bean | null>(null);
const brewLogCount = ref<number | null>(null);
const busy = ref(false);
const dialogError = ref('');
const understood = ref(false); // deleting the history needs "I understand" (CLAUDE.md rule 7)

function askDelete(bean: Bean): void {
  pending.value = bean;
  brewLogCount.value = null;
  understood.value = false;
  dialogError.value = '';
}
function closeDialog(): void {
  pending.value = null;
}

async function run(action: () => Promise<unknown>): Promise<void> {
  busy.value = true;
  dialogError.value = '';
  try {
    await action();
    closeDialog();
    await load();
  } catch (err) {
    dialogError.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}

async function confirmDelete(): Promise<void> {
  const ws = workspaces.current?.id;
  const bean = pending.value;
  if (!ws || !bean) return;
  busy.value = true;
  dialogError.value = '';
  try {
    await beansApi.remove(ws, bean.id);
    closeDialog();
    await load();
  } catch (err) {
    const count = err instanceof ApiError && err.status === 409 ? err.body?.brewLogCount : undefined;
    if (typeof count === 'number') brewLogCount.value = count; // switch to the stronger warning
    else dialogError.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}

// A bean with history is better archived (or, archived already, hidden).
function keepInstead(): Promise<void> {
  const ws = workspaces.current?.id;
  const bean = pending.value;
  if (!ws || !bean) return Promise.resolve();
  return run(() => beansApi.update(ws, bean.id, bean.archivedAt ? { showOnPublicMenu: false } : { archived: true }));
}

function deleteEverything(): Promise<void> {
  const ws = workspaces.current?.id;
  const bean = pending.value;
  if (!ws || !bean) return Promise.resolve();
  return run(() => beansApi.remove(ws, bean.id, true));
}

// Archive and unarchive. Archiving an unrated bean goes through the rating
// dialog first; a rated one is archived straight away.
const busyId = ref<string | null>(null);
const rowError = ref('');
async function setArchived(bean: Bean, archived: boolean): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  busyId.value = bean.id;
  rowError.value = '';
  try {
    replace((await beansApi.update(ws, bean.id, { archived })).bean);
    openId.value = null;
  } catch (err) {
    rowError.value = errorMessage(err);
  } finally {
    busyId.value = null;
  }
}
function askArchive(bean: Bean): void {
  if (bean.rating !== null) void setArchived(bean, true);
  else openRating(bean, 'archive');
}

// Rating dialog: 'archive' rates (optionally) and archives; 'rate' only rates.
const rateTarget = ref<Bean | null>(null);
const rateMode = ref<'archive' | 'rate'>('rate');
const rateValue = ref<number | null>(null);
const rateError = ref('');
const rateSummary = ref<BeanBrewSummary | null>(null);
const rateReview = ref('');
// "Suggest with AI" (docs/api/analysis.md §8e) needs brews to read.
const suggestingReview = ref(false);
const aiAvailable = useAiAvailable();
const canSuggestReview = computed(() => aiAvailable.value && settings.value.beanReviews && workspaces.canEdit && (rateSummary.value?.brewCount ?? 0) > 0);
// What the dialog would change besides the rating.
const rateReviewChange = computed(() => (rateTarget.value && show('bean.review') ? reviewChange(rateReview.value, rateTarget.value.review) : {}));
const rating = ref(false);
function openRating(bean: Bean, mode: 'archive' | 'rate'): void {
  rateTarget.value = bean;
  rateMode.value = mode;
  rateValue.value = null;
  rateError.value = '';
  rateSummary.value = null;
  rateReview.value = bean.review ?? '';
  suggestingReview.value = false;
  const ws = workspaces.current?.id;
  if (!ws) return;
  beansApi
    .brewSummary(ws, bean.id)
    .then((summary) => {
      if (rateTarget.value?.id === bean.id) rateSummary.value = summary;
    })
    .catch(() => undefined); // only a hint
}
async function saveRating(withRating: boolean): Promise<void> {
  const ws = workspaces.current?.id;
  const bean = rateTarget.value;
  if (!ws || !bean) return;
  const value = withRating ? rateValue.value : null;
  if (rateMode.value === 'rate' && value === null && !('review' in rateReviewChange.value)) return;
  rating.value = true;
  rateError.value = '';
  try {
    const input = {
      ...(value !== null ? { rating: value } : {}),
      ...rateReviewChange.value,
      ...(rateMode.value === 'archive' ? { archived: true } : {}),
    };
    replace((await beansApi.update(ws, bean.id, input)).bean);
    rateTarget.value = null;
    openId.value = null;
  } catch (err) {
    rateError.value = errorMessage(err);
  } finally {
    rating.value = false;
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const beanTitle = (b: Bean) => `${b.roasterName} ${b.beanName}${batchSuffix(b)}`;

// The open period, if frozen now (bean.frozen says whether there is one).
function openFreeze(bean: Bean) {
  return bean.frozen ? (bean.freezePeriods.find((p) => p.thawedOn === null) ?? null) : null;
}


// Table columns, each a sort column (BEAN_SORT_COLUMNS): shown, hidden and
// moved in the Columns dialog, resizable from the header (ColumnResizers);
// the same on every tab. A phone starts from roaster, roast and stock under
// the name, rating beside it; the frozen mark sits by the name there, so its
// column is wide-only. A field the workspace hides takes its column along
// (Age goes with the roast date). The Sort by dropdown still has every column.
const TABLE: TableColumn<BeanSortColumn>[] = [
  { id: 'name', label: 'Coffee', track: 'minmax(0, 1.6fr)' },
  { id: 'frozen', label: 'Frozen', header: '❄', title: 'Frozen', class: 'center', track: '1.5rem', wideOnly: true },
  { id: 'roaster', label: 'Roaster', track: 'minmax(0, 1.2fr)' },
  { id: 'roast', label: 'Roast', track: 'minmax(0, 1fr)' },
  { id: 'batch', label: 'Batch no.', header: 'Batch', track: '3.5rem', phone: false },
  { id: 'process', label: 'Process', track: 'minmax(0, 1.1fr)', phone: false },
  { id: 'roastDate', label: 'Roast date', header: 'Roasted', title: 'Roast date', track: '4.5rem', phone: false },
  { id: 'age', label: 'Age', title: 'Days off roast (not counting frozen days)', track: '3.25rem', phone: false },
  { id: 'decaf', label: 'Caf / decaf', header: 'Caf', title: 'Caffeinated / decaf', track: '3.5rem', phone: false },
  { id: 'stock', label: 'Stock', track: '4rem' },
  { id: 'added', label: 'Added', title: 'Date added', track: '4.5rem', phone: false },
  { id: 'rating', label: 'Rating', track: '5.5rem', end: true },
];
const COLUMN_FIELDS: Partial<Record<BeanSortColumn, FieldKey>> = {
  roast: 'bean.roastLevel',
  batch: 'bean.batchNumber',
  process: 'bean.process',
  roastDate: 'bean.roastDate',
  age: 'bean.roastDate',
  decaf: 'bean.decaf',
};
const table = useTableColumns({
  key: 'beans',
  workspace: () => workspaces.current?.id ?? '',
  columns: TABLE,
  sortColumns: beanSortColumns(), // the headers' first click; the values come from BEAN_SORT_COLUMNS
  available: (id) => {
    const field = COLUMN_FIELDS[id as BeanSortColumn];
    return !field || show(field);
  },
});
const choosingColumns = ref(false);

// "12 d" off roast, frozen days excluded; "–" without a roast date.
function ageCell(bean: Bean): string {
  const days = roastAgeDays(bean);
  return days === null ? '–' : `${days} d`;
}
const beanCell = (bean: Bean, id: string): string => {
  if (id === 'roaster') return bean.roasterName;
  if (id === 'roast') return roastLabel(bean, roastScale.value) ?? '–';
  if (id === 'batch') return bean.batchNumber ?? '–';
  if (id === 'process') return processName(bean.processId) ?? '–';
  if (id === 'roastDate') return bean.roastDate ? formatListDay(bean.roastDate) : '–';
  if (id === 'age') return ageCell(bean);
  if (id === 'decaf') return bean.decaf ? 'Decaf' : 'Caf';
  if (id === 'stock') return `${bean.inventoryWeightGrams} g`;
  return formatAdded(bean.createdAt);
};

// "Colombia · Huila · Finca El Paraíso · 1,950 m"
function originLabel(bean: Bean): string | null {
  const parts = [bean.country, bean.region, bean.producer, bean.altitudeMasl === null ? null : formatAltitude(bean.altitudeMasl, altitudeUnit.value)];
  return parts.filter((p) => p).join(' · ') || null;
}

// "21.50 USD · 0.063 USD/g", or just the price without a bag weight.
function priceLabel(bean: Bean): string | null {
  if (bean.priceAmount === null || bean.priceCurrency === null) return null;
  const perGram = pricePerGram(bean);
  return formatPrice(bean.priceAmount, bean.priceCurrency) + (perGram ? ` · ${formatPricePerGram(perGram)}` : '');
}

// "9 days off roast", or while frozen "age paused at 9 days" (docs/api/beans.md §4).
function ageLabel(bean: Bean): string | null {
  if (!bean.roastDate) return null;
  const { ageDays, daysFrozen } = effectiveRoastAge(bean.roastDate, bean.freezePeriods, localDateInput());
  if (ageDays < 0) return 'roasts in the future';
  if (openFreeze(bean)) return `age paused at ${plural(ageDays, 'day')}`;
  const base = ageDays === 0 ? 'roasted today' : `${plural(ageDays, 'day')} off roast`;
  return daysFrozen > 0 ? `${base} (not counting ${plural(daysFrozen, 'day')} frozen)` : base;
}

// All state dialogs share the current pick. Until it is changed, a usable
// state default wins, then the bean's existing container.
const { containers, containerError, containersLoading } = useContainers();
const dialogContainer = ref<string | null>();
const containerPickerDisabled = computed(() => containersLoading.value || !!containerError.value);
function containerFor(bean: Bean, state: DefaultContainerState): string | null {
  if (dialogContainer.value !== undefined) return dialogContainer.value;
  const defaultId = settings.value.defaultContainers[state];
  return defaultId && containers.value.some((c) => c.id === defaultId && !c.archivedAt) ? defaultId : bean.containerId;
}
const containerChange = (bean: Bean, state: DefaultContainerState) => {
  const selected = containerFor(bean, state);
  return selected === bean.containerId ? undefined : selected;
};

// Weigh one bean (F-INVENTORY INVENTORY-15): the same row as Do inventory.
const weighTarget = ref<Bean | null>(null);
const weighEntry = ref<CountEntry>({ containerId: null, gross: '', mark: null });
const weighError = ref('');
const weighing = ref(false);
const weighResult = computed(() => (weighTarget.value ? countResult(weighTarget.value, weighEntry.value, containers.value) : null));
function askWeigh(bean: Bean): void {
  weighTarget.value = bean;
  weighEntry.value = startEntry(bean);
  weighError.value = '';
}
async function saveWeigh(matches: boolean): Promise<void> {
  const id = workspaces.current?.id;
  const bean = weighTarget.value;
  if (!id || !bean) return;
  const entry: CountEntry = { ...weighEntry.value, mark: matches ? 'matches' : null };
  const count = toCount(bean, entry, countResult(bean, entry, containers.value));
  if (!count) return;
  weighing.value = true;
  weighError.value = '';
  try {
    const { beans: [updated] } = await beansApi.count(id, [count]);
    if (updated) replace(updated);
    weighTarget.value = null;
  } catch (err) {
    weighError.value = errorMessage(err);
  } finally {
    weighing.value = false;
  }
}

// Freeze / thaw dialog
const freezeTarget = ref<Bean | null>(null);
const freezeDate = ref('');
const freezeError = ref('');
const freezing = ref(false);
const freezeAction = computed(() => (freezeTarget.value && openFreeze(freezeTarget.value) ? 'thaw' : 'freeze'));
// Same limits as the API: not before the roast / last thaw / freeze start, not in the future.
const freezeMin = computed(() => {
  const bean = freezeTarget.value;
  if (!bean) return '';
  const open = openFreeze(bean);
  if (open) return open.frozenOn;
  const lastThaw = latestThaw(bean.freezePeriods);
  const roast = toDateInput(bean.roastDate);
  return lastThaw > roast ? lastThaw : roast;
});

// Freeze history, oldest first as the API sends it: "Oct 3 – Oct 10 · 7 days".
function periodLabel(p: Bean['freezePeriods'][number]): string {
  const end = p.thawedOn ?? localDateInput();
  const days = daysBetween(p.frozenOn, end);
  return `${formatDay(p.frozenOn)} – ${p.thawedOn ? formatDay(p.thawedOn) : 'now'} · ${plural(days, 'day')}`;
}
const latestPeriodId = (bean: Bean) => periodsLatestFirst(bean.freezePeriods)[0]?.id ?? null;

// Correcting the latest period (docs/api/beans.md §4): its dates, un-thaw
// ("Still frozen"), or delete it. Same limits as the API.
const editTarget = ref<Bean | null>(null);
const editFrozenOn = ref('');
const editThawedOn = ref('');
const editStillFrozen = ref(false);
const confirmRemove = ref(false);
const editError = ref('');
const editing = ref(false);
const editMin = computed(() => {
  const bean = editTarget.value;
  if (!bean) return '';
  const previousThaw = periodsLatestFirst(bean.freezePeriods)[1]?.thawedOn ?? '';
  const roast = toDateInput(bean.roastDate);
  return previousThaw > roast ? previousThaw : roast;
});
const editProblem = computed(() => {
  const today = localDateInput();
  if (!editFrozenOn.value) return 'Pick the day it was frozen.';
  if (editMin.value && editFrozenOn.value < editMin.value) return `It can't be frozen before ${formatDay(editMin.value)}.`;
  if (editFrozenOn.value > today) return "It can't be frozen in the future.";
  if (editStillFrozen.value) return '';
  if (!editThawedOn.value) return 'Pick the day it was thawed, or tick Still frozen.';
  if (editThawedOn.value < editFrozenOn.value) return "It can't be thawed before it was frozen.";
  if (editThawedOn.value > today) return "It can't be thawed in the future.";
  return '';
});

function askEditFreeze(bean: Bean): void {
  const latest = periodsLatestFirst(bean.freezePeriods)[0];
  if (!latest) return;
  editTarget.value = bean;
  editFrozenOn.value = latest.frozenOn;
  editThawedOn.value = latest.thawedOn ?? '';
  editStillFrozen.value = latest.thawedOn === null;
  confirmRemove.value = false;
  editError.value = '';
}

async function saveFreezeEdit(action: 'save' | 'remove'): Promise<void> {
  const ws = workspaces.current?.id;
  const bean = editTarget.value;
  if (!ws || !bean) return;
  if (action === 'save' && editProblem.value) return;
  editing.value = true;
  editError.value = '';
  try {
    const { bean: updated } =
      action === 'remove'
        ? await beansApi.removeLatestFreeze(ws, bean.id)
        : await beansApi.editLatestFreeze(ws, bean.id, { frozenOn: editFrozenOn.value, thawedOn: editStillFrozen.value ? null : editThawedOn.value });
    replace(updated);
    editTarget.value = null;
  } catch (err) {
    editError.value = errorMessage(err);
  } finally {
    editing.value = false;
  }
}

function askFreeze(bean: Bean): void {
  dialogContainer.value = undefined;
  freezeTarget.value = bean;
  freezeDate.value = localDateInput();
  freezeError.value = '';
}

async function confirmFreeze(): Promise<void> {
  const ws = workspaces.current?.id;
  const bean = freezeTarget.value;
  if (!ws || !bean || !freezeDate.value) return;
  freezing.value = true;
  freezeError.value = '';
  try {
    const { bean: updated } =
      freezeAction.value === 'freeze'
        ? await beansApi.freeze(ws, bean.id, freezeDate.value, containerChange(bean, 'frozen'))
        : await beansApi.thaw(ws, bean.id, freezeDate.value, containerChange(bean, 'thawed'));
    replace(updated);
    freezeTarget.value = null;
  } catch (err) {
    freezeError.value = errorMessage(err);
  } finally {
    freezing.value = false;
  }
}
// Resting (docs/api/beans.md §4, "Resting"): an active, unfrozen bean rests
// until a day; a resting one is made active, or frozen, which makes it active.
const restTarget = ref<Bean | null>(null);
const restOn = ref('');
const restInPicker = ref(true);
const restError = ref('');
const restSaving = ref(false);
const plusDays = (n: number) => {
  const [y, m, d] = localDateInput().split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
};
function askRest(bean: Bean): void {
  dialogContainer.value = undefined;
  restTarget.value = bean;
  restOn.value = bean.restingUntil ?? plusDays(7);
  restInPicker.value = bean.restingUntil ? bean.restInBrewPicker : prefs.value.restingInBrewPickerDefault;
  restError.value = '';
}
async function saveRest(): Promise<void> {
  const ws = workspaces.current?.id;
  const bean = restTarget.value;
  if (!ws || !bean || !restOn.value) return;
  restSaving.value = true;
  restError.value = '';
  try {
    replace((await beansApi.update(ws, bean.id, { restingUntil: restOn.value, restInBrewPicker: restInPicker.value, containerId: containerChange(bean, 'resting') })).bean);
    restTarget.value = null;
    openId.value = null;
  } catch (err) {
    restError.value = errorMessage(err);
  } finally {
    restSaving.value = false;
  }
}
const activateTarget = ref<Bean | null>(null);
const activateError = ref('');
const activating = ref(false);
function askActivate(bean: Bean): void {
  dialogContainer.value = undefined;
  activateTarget.value = bean;
  activateError.value = '';
}
async function activate(freeze: boolean): Promise<void> {
  const ws = workspaces.current?.id;
  const bean = activateTarget.value;
  if (!ws || !bean) return;
  activating.value = true;
  activateError.value = '';
  try {
    const containerId = containerChange(bean, 'madeActive');
    const { bean: updated } = freeze
      ? await beansApi.freeze(ws, bean.id, localDateInput(), containerId)
      : await beansApi.update(ws, bean.id, { restingUntil: null, containerId });
    replace(updated);
    activateTarget.value = null;
    openId.value = null;
  } catch (err) {
    activateError.value = errorMessage(err);
  } finally {
    activating.value = false;
  }
}
const restBadge = (bean: Bean) => (restReady(bean) ? 'Ready' : 'Resting');

// Select mode for exporting some items (components/ExportBar.vue).
const selection = useSelection();
</script>

<template>
  <AppHeader />
  <main class="page wide">
    <div class="page-header">
      <h1>Beans</h1>
      <div v-if="workspaces.canEdit" class="data-actions">
        <RouterLink class="btn btn-secondary" :to="{ name: 'beans-inventory' }">Do inventory</RouterLink>
        <RouterLink class="btn btn-primary" :to="{ name: 'bean-new' }">Add bean</RouterLink>
      </div>
    </div>
    <BeanTabs />

    <p v-if="loading" class="muted" aria-live="polite">Loading beans…</p>
    <p v-else-if="error" class="form-error" role="alert">{{ error }}</p>
    <template v-else>
      <div v-if="inTab.length === 0" class="card empty">
        <template v-if="archived">
          <p>No archived beans.</p>
          <p>Archive a bean when it's finished: it leaves the brew picker and the menu, and its brews stay in the journal.</p>
        </template>
        <template v-else-if="resting">
          <p>No resting beans.</p>
          <p>Rest a fresh bag until it's ready to brew: you can get a reminder that morning (Settings → Notifications). Home roasts rest here too.</p>
        </template>
        <template v-else>
          <p>{{ beans.length ? 'No active beans.' : 'No beans yet.' }}</p>
          <p v-if="workspaces.canEdit">Add the coffee you're brewing to start logging brews.</p>
        </template>
      </div>

      <template v-else>
        <dl v-if="!archived" class="stock" aria-label="Coffee in stock">
          <div><dt>Stock</dt><dd>{{ formatWeight(stock.total) }}</dd></div>
          <div>
            <dt>Ready</dt>
            <dd>
              {{ formatWeight(stock.ready) }}<span v-if="stock.frozen" class="stock-frozen" :title="`${formatWeight(stock.frozen)} frozen`"> (<span aria-hidden="true">❄ </span><span class="visually-hidden">frozen </span>{{ formatWeight(stock.frozen) }})</span>
            </dd>
          </div>
          <div><dt>Resting</dt><dd>{{ formatWeight(stock.resting) }}</dd></div>
          <div v-if="showGreen && greenGrams !== null"><dt>Green</dt><dd>{{ formatStock(greenGrams) }}</dd></div>
        </dl>

        <section v-if="unrated.length && workspaces.canEdit" class="card rate-prompt" aria-labelledby="rate-prompt-title">
          <h2 id="rate-prompt-title">{{ unrated.length === 1 ? '1 archived bean needs' : `${unrated.length} archived beans need` }} a rating</h2>
          <p class="muted small">How it was helps you decide whether to buy it again.</p>
          <ul>
            <li v-for="b in unrated" :key="b.id">
              <span>{{ beanTitle(b) }}</span>
              <button class="btn-link" type="button" @click="openRating(b, 'rate')">Rate</button>
            </li>
          </ul>
        </section>

        <ListControls v-model:filter="filter" v-model:sort="sort" :sort-columns="sortChoices" :id-prefix="`beans-${tab}`" filter-label="Show" :filter-options="filterOptions" />

        <ListDataBar list="beans" noun="beans" :selection="selection" :visible-ids="shown.map((x) => x.id)" @imported="load()">
          <template v-if="shown.length">
            <button v-if="table.widths.resized" class="btn-link widths-reset" type="button" @click="table.widths.reset()">Reset widths</button>
            <button class="btn-link" type="button" @click="choosingColumns = true">Columns…</button>
          </template>
        </ListDataBar>
        <ColumnsDialog :open="choosingColumns" :state="table" noun="bean" @close="choosingColumns = false" />
        <p v-if="rowError" class="form-error" role="alert">{{ rowError }}</p>
        <p v-if="shown.length === 0" class="card empty">No {{ filterName }} {{ archived ? 'archived ' : resting ? 'resting ' : '' }}beans.</p>
        <div v-else class="data-table" :style="{ '--cols': table.widths.template }">
          <TableHead v-model:sort="sort" :state="table" />
          <div v-for="bean in shown" :key="bean.id" class="data-item" :class="{ open: openId === bean.id }">
            <button class="data-row" type="button" :aria-expanded="selection.selecting ? undefined : openId === bean.id" :aria-pressed="selection.selecting ? selection.has(bean.id) : undefined" @click="selection.selecting ? selection.toggle(bean.id) : toggle(bean.id)">
              <span class="data-td primary"><span v-if="selection.selecting" class="tick" aria-hidden="true">{{ selection.has(bean.id) ? '☑' : '☐' }}</span>
                <img v-if="show('bean.photos') && bean.photos[0]" class="cover-thumb" :src="photoSrc(bean, bean.photos[0].id)" alt="" loading="lazy" />
                {{ bean.beanName }}{{ batchSuffix(bean) }}<span v-if="openFreeze(bean)" class="frozen-mark phone-only" aria-label="frozen"> ❄</span>
                <span v-if="restingUntil(bean)" class="badge resting" :class="{ ready: restReady(bean) }" :title="`Ready ${formatListDay(restingUntil(bean)!)}`">{{ restBadge(bean) }}</span>
              </span>
              <span v-for="col in table.shown.slice(1)" :key="col.id" class="data-td" :class="[col.class, { end: table.isEnd(col) }]" :title="col.id === 'decaf' ? (bean.decaf ? 'Decaf' : 'Caffeinated') : undefined">
                <span v-if="col.id === 'frozen'"><span v-if="openFreeze(bean)" class="frozen-mark" title="Frozen" aria-label="Frozen">❄</span></span>
                <template v-else-if="col.id === 'rating'">
                  <RatingStars v-if="bean.rating !== null" :rating="bean.rating" />
                  <span v-else class="muted">{{ archived ? 'Unrated' : '–' }}</span>
                </template>
                <template v-else>{{ beanCell(bean, col.id) }}</template>
              </span>
            </button>
            <div v-if="openId === bean.id" class="data-details">
              <div class="badges">
                <span v-if="openFreeze(bean)" class="badge frozen">Frozen</span>
                <span v-if="restingUntil(bean)" class="badge resting">{{ restReady(bean) ? `Ready since ${formatListDay(restingUntil(bean)!)}` : `Resting until ${formatListDay(restingUntil(bean)!)}` }}</span>
                <span v-if="restingUntil(bean)" class="badge">{{ bean.restInBrewPicker ? 'In the brew picker' : 'Not in the brew picker' }}</span>
                <span v-if="bean.decaf" class="badge">Decaf</span>
                <span v-if="bean.roastType" class="badge">{{ ROAST_TYPES[bean.roastType].label }} roast</span>
                <span v-if="bean.blendType" class="badge">{{ BLEND_TYPES[bean.blendType].label }}</span>
                <span v-if="!bean.showOnPublicMenu" class="badge">Hidden from menu</span>
              </div>
              <ul v-if="show('bean.photos') && bean.photos.length" class="photo-strip">
                <li v-for="(photo, i) in bean.photos" :key="photo.id">
                  <button type="button" class="photo-open" :aria-label="`Open photo ${i + 1} of ${bean.photos.length}`" @click="viewing = { bean, photoId: photo.id }">
                    <img :src="photoSrc(bean, photo.id)" alt="" loading="lazy" />
                  </button>
                </li>
              </ul>
              <p v-if="bean.flavorProfile" class="flavor">{{ bean.flavorProfile }}</p>
              <p class="facts">
                <span v-if="ageLabel(bean)">{{ ageLabel(bean) }}</span>
                <span v-if="bean.roastWeightLossPercent !== null">{{ bean.roastWeightLossPercent }}% roast loss</span>
                <span v-if="openFreeze(bean)" class="frozen-since">Frozen since {{ formatDay(openFreeze(bean)!.frozenOn) }}</span>
                <span v-if="originLabel(bean)">{{ originLabel(bean) }}</span>
                <span v-if="varietyLabel(bean)">{{ varietyLabel(bean) }}</span>
                <span v-if="priceLabel(bean)">{{ priceLabel(bean) }}</span>
                <a v-if="bean.website" :href="bean.website" target="_blank" rel="noopener noreferrer">Website</a>
              </p>
              <div v-if="bean.freezePeriods.length" class="freezes">
                <span class="muted small">Freeze history</span>
                <ul>
                  <li v-for="p in bean.freezePeriods" :key="p.id">
                    <span :class="{ 'frozen-since': p.thawedOn === null }">{{ periodLabel(p) }}</span>
                    <button v-if="workspaces.canEdit && p.id === latestPeriodId(bean)" class="btn-link" type="button" @click="askEditFreeze(bean)">Edit</button>
                  </li>
                </ul>
              </div>
              <p class="facts muted small">
                <span>Added {{ formatAdded(bean.createdAt) }}</span>
                <span v-if="bean.purchaseDate">Purchased {{ formatDay(bean.purchaseDate) }}</span>
                <span v-if="bean.greenSupplier">Green from {{ bean.greenSupplier }}</span>
                <span v-if="bean.archivedAt">Archived {{ formatAdded(bean.archivedAt) }}</span>
                <span>{{ bean.lastCountedAt ? `Last counted ${formatAdded(bean.lastCountedAt)}` : 'Not counted yet' }}</span>
              </p>
              <p v-if="bean.review" class="notes">{{ bean.review }}</p>
              <p v-if="bean.notes" class="notes muted">{{ bean.notes }}</p>
              <div v-if="workspaces.canEdit" class="data-actions">
                <template v-if="bean.archivedAt">
                  <button v-if="bean.rating === null" class="btn-link" type="button" @click="openRating(bean, 'rate')">Rate</button>
                  <button class="btn-link" type="button" :disabled="busyId === bean.id" @click="setArchived(bean, false)">Unarchive</button>
                </template>
                <template v-else-if="restingUntil(bean)">
                  <button class="btn-link" type="button" @click="askWeigh(bean)">Weigh…</button>
                  <button class="btn-link" type="button" @click="askActivate(bean)">Make active…</button>
                  <button class="btn-link" type="button" @click="askRest(bean)">Change rest…</button>
                  <button class="btn-link" type="button" :disabled="busyId === bean.id" @click="askArchive(bean)">Archive</button>
                </template>
                <template v-else>
                  <button class="btn-link" type="button" @click="askWeigh(bean)">Weigh…</button>
                  <button class="btn-link" type="button" @click="askFreeze(bean)">{{ openFreeze(bean) ? 'Thaw' : 'Freeze' }}</button>
                  <button v-if="!openFreeze(bean)" class="btn-link" type="button" @click="askRest(bean)">Rest…</button>
                  <button class="btn-link" type="button" :disabled="busyId === bean.id" @click="askArchive(bean)">Archive</button>
                </template>
                <RouterLink class="btn-link" :to="{ name: 'bean-new', query: { from: bean.id } }">Duplicate</RouterLink>
                <RouterLink class="btn-link" :to="{ name: 'bean-edit', params: { id: bean.id } }">Edit</RouterLink>
                <button class="btn-link danger" type="button" @click="askDelete(bean)">Delete</button>
              </div>
            </div>
          </div>
        </div>
      </template>
    </template>
  </main>

  <ConfirmDialog
    :open="rateTarget !== null"
    :title="rateMode === 'archive' ? 'Archive this bean?' : 'Rate this bean'"
    @cancel="rateTarget = null"
  >
    <p v-if="rateMode === 'archive'">
      {{ rateTarget && beanTitle(rateTarget) }} will leave the brew picker and the menu; its brews stay in the journal.
      How was it? A rating helps you decide whether to buy it again.
    </p>
    <p v-else>How was {{ rateTarget && beanTitle(rateTarget) }}?</p>
    <RatingInput v-model="rateValue" name="archive-rating" label="Rating" />
    <BrewAverageHint :summary="rateSummary" />
    <div v-if="show('bean.review')" class="field rate-review">
      <div class="rate-review-head">
        <label for="rate-review">Review</label>
        <button v-if="canSuggestReview" class="btn-link small" type="button" @click="suggestingReview = true">Suggest with AI</button>
      </div>
      <textarea id="rate-review" v-model="rateReview" rows="3" maxlength="2000" placeholder="e.g. Bright and juicy on the V60, a bit thin as espresso. Would buy again." />
    </div>
    <p v-if="rateError" class="form-error" role="alert">{{ rateError }}</p>
    <template #actions>
      <template v-if="rateMode === 'archive'">
        <button class="btn btn-primary" type="button" :disabled="rating || rateValue === null" @click="saveRating(true)">Rate and archive</button>
        <button class="btn btn-secondary" type="button" :disabled="rating" @click="saveRating(false)">Skip rating</button>
      </template>
      <button v-else class="btn btn-primary" type="button" :disabled="rating || (rateValue === null && !('review' in rateReviewChange))" @click="saveRating(true)">Save</button>
      <button class="btn btn-secondary" type="button" :disabled="rating" @click="rateTarget = null">Cancel</button>
    </template>
  </ConfirmDialog>
  <BeanReviewDialog
    v-if="rateTarget && rateSummary"
    :open="suggestingReview"
    :bean-id="rateTarget.id"
    :summary="rateSummary"
    offer-rating
    @close="suggestingReview = false"
    @use-review="(text) => (rateReview = text)"
    @use-rating="(value) => (rateValue = value)"
  />

  <ConfirmDialog :open="editTarget !== null" title="Edit the latest freeze" @cancel="editTarget = null">
    <form id="freeze-edit-form" class="stack" @submit.prevent="saveFreezeEdit('save')">
      <p class="muted small">Fix a date you got wrong; the roast age is worked out again everywhere<template v-if="aiAvailable">, including for the AI</template>.</p>
      <div class="field">
        <label for="edit-frozen-on">Frozen on<span class="req" aria-hidden="true">*</span></label>
        <input id="edit-frozen-on" aria-required="true" v-model="editFrozenOn" type="date" :min="editMin || undefined" :max="localDateInput()" required />
      </div>
      <label class="checkbox">
        <input v-model="editStillFrozen" type="checkbox" />
        Still frozen
      </label>
      <div v-if="!editStillFrozen" class="field">
        <label for="edit-thawed-on">Thawed on<span class="req" aria-hidden="true">*</span></label>
        <input id="edit-thawed-on" aria-required="true" v-model="editThawedOn" type="date" :min="editFrozenOn || undefined" :max="localDateInput()" required />
      </div>
      <p v-if="editProblem" class="field-error">{{ editProblem }}</p>
      <p v-if="confirmRemove" class="form-error" role="alert">Delete this freeze? Its days will count toward the roast age again.</p>
      <p v-if="editError" class="form-error" role="alert">{{ editError }}</p>
    </form>
    <template #actions>
      <template v-if="confirmRemove">
        <button class="btn btn-danger" type="button" :disabled="editing" @click="saveFreezeEdit('remove')">Delete freeze</button>
        <button class="btn btn-secondary" type="button" :disabled="editing" @click="confirmRemove = false">Keep it</button>
      </template>
      <template v-else>
        <button class="btn btn-primary" type="submit" form="freeze-edit-form" :disabled="editing || !!editProblem">Save</button>
        <button class="btn btn-danger" type="button" :disabled="editing" @click="confirmRemove = true">Delete this freeze</button>
        <button class="btn btn-secondary" type="button" :disabled="editing" @click="editTarget = null">Cancel</button>
      </template>
    </template>
  </ConfirmDialog>

  <ConfirmDialog
    :open="pending !== null"
    :title="brewLogCount === null ? 'Delete this bean?' : 'This bean has brew history'"
    @cancel="closeDialog"
  >
    <p v-if="brewLogCount === null">
      {{ pending?.roasterName }} {{ pending?.beanName }} will be removed.
    </p>
    <p v-else>
      Deleting it will also permanently delete its
      <strong>{{ brewLogCount }} brew log{{ brewLogCount === 1 ? '' : 's' }}</strong> and their AI suggestions.
      {{ pending?.archivedAt ? 'Consider hiding it from the menu instead.' : 'Consider archiving it instead: it leaves the brew picker and the menu, and its brews stay.' }}
    </p>
    <label v-if="brewLogCount !== null" class="checkbox">
      <input v-model="understood" type="checkbox" />
      I understand
    </label>
    <p v-if="dialogError" class="form-error" role="alert">{{ dialogError }}</p>
    <template #actions>
      <template v-if="brewLogCount === null">
        <button class="btn btn-danger" type="button" :disabled="busy" @click="confirmDelete">Delete</button>
      </template>
      <template v-else>
        <button class="btn btn-primary" type="button" :disabled="busy" @click="keepInstead">{{ pending?.archivedAt ? 'Hide from menu instead' : 'Archive instead' }}</button>
        <button class="btn btn-danger" type="button" :disabled="busy || !understood" @click="deleteEverything">Delete bean and history</button>
      </template>
      <button class="btn btn-secondary" type="button" :disabled="busy" @click="closeDialog">Cancel</button>
    </template>
  </ConfirmDialog>

  <ConfirmDialog :open="weighTarget !== null" :title="weighTarget ? `Weigh ${beanTitle(weighTarget)}` : 'Weigh'" @cancel="weighTarget = null">
    <form v-if="weighTarget" id="weigh-form" class="stack" @submit.prevent="saveWeigh(false)">
      <p class="muted small">Put it on the scale in its container. Stock becomes the weight minus the container.</p>
      <WeighFields id="weigh" v-model="weighEntry" :bean="weighTarget" :containers="containers" :containers-disabled="containerPickerDisabled" />
      <p v-if="containerError" class="form-error" role="alert">Could not load containers. {{ containerError }}</p>
      <p v-if="weighError" class="form-error" role="alert">{{ weighError }}</p>
    </form>
    <template #actions>
      <button class="btn btn-primary" type="submit" form="weigh-form" :disabled="weighing || containersLoading || weighResult?.kind !== 'weighed'">Save</button>
      <button class="btn btn-secondary" type="button" :disabled="weighing || containersLoading" @click="saveWeigh(true)">Matches</button>
      <button class="btn btn-secondary" type="button" :disabled="weighing" @click="weighTarget = null">Cancel</button>
    </template>
  </ConfirmDialog>

  <ConfirmDialog
    :open="freezeTarget !== null"
    :title="freezeAction === 'freeze' ? 'Freeze this bean?' : 'Thaw this bean?'"
    @cancel="freezeTarget = null"
  >
    <form id="freeze-form" class="stack" @submit.prevent="confirmFreeze">
      <p v-if="freezeAction === 'freeze'">
        Its roast age stops counting while frozen and picks up again when you thaw it.
      </p>
      <p v-else>Its roast age starts counting again from where it paused.</p>
      <div class="field">
        <label for="freeze-date">{{ freezeAction === 'freeze' ? 'Frozen on' : 'Thawed on' }}<span class="req" aria-hidden="true">*</span></label>
        <input id="freeze-date" aria-required="true" v-model="freezeDate" type="date" :min="freezeMin || undefined" :max="localDateInput()" required />
      </div>
      <ContainerPicker v-if="freezeTarget" id="freeze-container" :model-value="containerFor(freezeTarget, freezeAction === 'freeze' ? 'frozen' : 'thawed')"
        :containers="containers" :existing-id="freezeTarget.containerId" :disabled="containerPickerDisabled"
        @update:model-value="dialogContainer = $event" />
      <p v-if="containerError" class="form-error" role="alert">Could not load containers. {{ containerError }}</p>
      <p v-if="freezeError" class="form-error" role="alert">{{ freezeError }}</p>
    </form>
    <template #actions>
      <button class="btn btn-primary" type="submit" form="freeze-form" :disabled="freezing || containersLoading || !freezeDate">
        {{ freezeAction === 'freeze' ? 'Freeze' : 'Thaw' }}
      </button>
      <button class="btn btn-secondary" type="button" :disabled="freezing" @click="freezeTarget = null">Cancel</button>
    </template>
  </ConfirmDialog>

  <ConfirmDialog :open="restTarget !== null" :title="restTarget?.restingUntil ? 'Change the rest' : 'Rest this bean?'" @cancel="restTarget = null">
    <form id="rest-form" class="stack" @submit.prevent="saveRest">
      <p>{{ restTarget && beanTitle(restTarget) }} moves to Resting while it ages. It stays there until you make it active.</p>
      <div class="field">
        <label for="rest-on">Ready on<span class="req" aria-hidden="true">*</span></label>
        <input id="rest-on" v-model="restOn" aria-required="true" type="date" required />
      </div>
      <label class="checkbox">
        <input v-model="restInPicker" type="checkbox" />
        Show in the brew picker while resting
      </label>
      <p class="muted small">You get a reminder the morning it's ready, if rest reminders are on in Settings → Notifications.</p>
      <ContainerPicker v-if="restTarget" id="rest-container" :model-value="containerFor(restTarget, 'resting')"
        :containers="containers" :existing-id="restTarget.containerId" :disabled="containerPickerDisabled"
        @update:model-value="dialogContainer = $event" />
      <p v-if="containerError" class="form-error" role="alert">Could not load containers. {{ containerError }}</p>
      <p v-if="restError" class="form-error" role="alert">{{ restError }}</p>
    </form>
    <template #actions>
      <button class="btn btn-primary" type="submit" form="rest-form" :disabled="restSaving || containersLoading || !restOn">{{ restTarget?.restingUntil ? 'Save' : 'Rest' }}</button>
      <button class="btn btn-secondary" type="button" :disabled="restSaving" @click="restTarget = null">Cancel</button>
    </template>
  </ConfirmDialog>

  <ConfirmDialog :open="activateTarget !== null" title="Make this bean active?" @cancel="activateTarget = null">
    <p>
      {{ activateTarget && beanTitle(activateTarget) }} moves to Active.
      Freeze it to stop its roast age here; it stays active while frozen.
    </p>
    <ContainerPicker v-if="activateTarget" id="active-container" :model-value="containerFor(activateTarget, 'madeActive')"
      :containers="containers" :existing-id="activateTarget.containerId" :disabled="containerPickerDisabled"
      @update:model-value="dialogContainer = $event" />
    <p v-if="containerError" class="form-error" role="alert">Could not load containers. {{ containerError }}</p>
    <p v-if="activateError" class="form-error" role="alert">{{ activateError }}</p>
    <template #actions>
      <button class="btn btn-primary" type="button" :disabled="activating || containersLoading" @click="activate(false)">Make active</button>
      <button class="btn btn-secondary" type="button" :disabled="activating || containersLoading" @click="activate(true)">Freeze and make active</button>
      <button class="btn btn-secondary" type="button" :disabled="activating" @click="activateTarget = null">Cancel</button>
    </template>
  </ConfirmDialog>

  <ConfirmDialog :open="viewing !== null" :title="viewing ? `${viewing.bean.roasterName} ${viewing.bean.beanName}` : ''" @cancel="viewing = null">
    <img v-if="viewing" class="photo-large" :src="photoSrc(viewing.bean, viewing.photoId)" alt="" />
    <template #actions>
      <button class="btn btn-secondary" type="button" @click="viewing = null">Close</button>
    </template>
  </ConfirmDialog>
</template>

<style scoped>
.cover-thumb {
  width: 32px;
  height: 32px;
  object-fit: cover;
  border-radius: var(--radius);
  vertical-align: middle;
  margin-right: var(--space-2);
  background: var(--brand-tint);
}
.photo-strip {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  gap: var(--space-2);
  overflow-x: auto;
}
.photo-open {
  display: block;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--brand-tint);
  overflow: hidden;
  cursor: zoom-in;
}
.photo-open img {
  display: block;
  width: 88px;
  height: 88px;
  object-fit: cover;
}
.photo-large {
  display: block;
  width: 100%;
  max-height: 70vh;
  object-fit: contain;
  border-radius: var(--radius);
}
p {
  margin: 0;
}
.small {
  font-size: 0.9rem;
}
.center {
  text-align: center;
}
.phone-only {
  display: none;
}
@media (max-width: 560px) {
  .phone-only {
    display: inline;
  }
}
.frozen-mark,
.frozen-since {
  color: var(--frozen);
}
.badges {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
}
.badges:empty {
  display: none;
}
.badge.frozen {
  background: var(--frozen-tint);
  color: var(--frozen);
}
.freezes ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.freezes li {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 0.9rem;
}
.flavor {
  font-style: italic;
  font-size: 0.95rem;
}
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
  font-size: 0.95rem;
}
.facts.small {
  font-size: 0.85rem;
}
.rate-review {
  margin-top: var(--space-3);
}
.rate-review-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-2);
}
.notes {
  font-size: 0.9rem;
  white-space: pre-line;
}
.stock {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
  margin: 0 0 var(--space-2);
  font-size: 0.9rem;
}
.stock div {
  display: flex;
  gap: var(--space-1);
}
.stock dt {
  color: var(--text-muted);
}
.stock dd {
  margin: 0;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.stock-frozen {
  font-weight: 400;
  color: var(--text-muted);
}
.rate-prompt {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  border-left: 4px solid var(--brand);
}
.rate-prompt h2 {
  font-size: 1rem;
}
.rate-prompt ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.rate-prompt li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
}
</style>
