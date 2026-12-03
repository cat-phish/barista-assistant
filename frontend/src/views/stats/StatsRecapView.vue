<script setup lang="ts">
// Insights → Recap (docs/api/recaps.md §11c): a week, month or year of brewing at a
// glance, with the period before for comparison. Its own period and
// Mine / Everyone switch, in the query (kind, start, mine=0), so a
// notification can link to one; the Insights filters don't apply.
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { statsApi } from '../../api/stats';
import type { StatsData } from '../../api/types';
import { errorMessage } from '../../api/client';
import { usePreferences } from '../../composables/usePreferences';
import { useStats } from '../../composables/useStats';
import { useAiAvailable } from '../../composables/useAiAvailable';
import RecapSummaryCard from '../../components/RecapSummaryCard.vue';
import { formatCaffeine } from '../../lib/caffeine';
import { localDateInput } from '../../lib/format';
import { markSeen, recapFigures } from '../../lib/recap';
import { justEnded, nextPeriod, periodLabel, periodOf, previousPeriod, type RecapKind } from '../../lib/recapPeriods';
import { formatWeight, localDay } from '../../lib/stats';
import { latestYear } from '../../lib/yearInCoffee';
import { startYearSong } from '../../lib/yearSong';
import { useAuthStore } from '../../stores/auth';
import { useWorkspaceStore } from '../../stores/workspace';

const route = useRoute();
const router = useRouter();
const workspaces = useWorkspaceStore();
const auth = useAuthStore();
const stats = useStats();
const { prefs, recipeRoastLevel, settings } = usePreferences();
// A viewer's Year in Coffee is the bar's, unless the owner keeps it from them.
const viewer = computed(() => !workspaces.canEdit);
const yearMine = computed(() => mine.value && !viewer.value);
const aiAvailable = useAiAvailable();
// Write summary only with a model set up (docs/api/recaps.md §11c).
const showSummary = aiAvailable;

const today = localDateInput();
const yearOnOffer = latestYear(today);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const KINDS: Record<RecapKind, { label: string; noun: string }> = {
  weekly: { label: 'Weekly', noun: 'week' },
  monthly: { label: 'Monthly', noun: 'month' },
  yearly: { label: 'Yearly', noun: 'year' },
};
const kinds = Object.keys(KINDS) as RecapKind[];
const kind = computed<RecapKind>(() => (kinds as string[]).includes(str(route.query.kind)) ? (str(route.query.kind) as RecapKind) : kinds[0]!);
const weekStartsOn = computed(() => prefs.value.weekStartsOn);
const current = computed(() => periodOf(kind.value, today, weekStartsOn.value));
// The period shown: the one ?start falls in, else the last whole one; never past this one.
const period = computed(() => {
  const start = str(route.query.start);
  const p = /^\d{4}-\d{2}-\d{2}$/.test(start) ? periodOf(kind.value, start, weekStartsOn.value) : justEnded(kind.value, today, weekStartsOn.value);
  return p.start > current.value.start ? current.value : p;
});
const previous = computed(() => previousPeriod(kind.value, period.value, weekStartsOn.value));
const inProgress = computed(() => period.value.start === current.value.start);
const mine = computed(() => route.query.mine !== '0');
const noun = computed(() => KINDS[kind.value].noun);

function go(change: { kind?: RecapKind; start?: string; mine?: boolean }): void {
  const k = change.kind ?? kind.value;
  const query: Record<string, string> = { kind: k };
  if (change.start ?? (change.kind ? undefined : period.value.start)) query.start = change.start ?? period.value.start;
  if (!(change.mine ?? mine.value)) query.mine = '0';
  void router.replace({ query });
}
const step = (dir: -1 | 1) => go({ start: (dir < 0 ? previousPeriod : nextPeriod)(kind.value, period.value, weekStartsOn.value).start });

// A notification's link names the workspace it's about (?ws=): switch to it
// if it's one of yours, then drop it from the address.
const linkedWs = str(route.query.ws);
if (linkedWs) {
  if (linkedWs !== workspaces.current?.id && workspaces.workspaces.some((w) => w.id === linkedWs)) workspaces.select(linkedWs);
  const { ws: _ws, ...rest } = route.query;
  void router.replace({ query: rest });
}

// One request covers the period and the one before it.
const data = ref<StatsData | null>(null);
const loading = ref(false);
const error = ref('');
let request = 0;
async function load(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  const n = ++request;
  loading.value = true;
  error.value = '';
  try {
    const res = await statsApi.get(ws, { from: previous.value.start, to: period.value.end, mine: mine.value });
    if (n === request) data.value = res;
  } catch (err) {
    if (n === request) error.value = errorMessage(err);
  } finally {
    if (n === request) loading.value = false;
  }
}
watch([() => period.value.start, kind, mine, () => workspaces.current?.id], () => void load(), { immediate: true });

// Opening the period just ended takes its banner off the brew page.
watch(
  [() => period.value.start, kind],
  () => {
    if (period.value.start !== justEnded(kind.value, today, weekStartsOn.value).start) return;
    const seen = markSeen(prefs.value.recapSeen, [{ kind: kind.value, period: period.value }]);
    if (seen[kind.value] !== prefs.value.recapSeen[kind.value]) auth.setPreferences({ recapSeen: seen }).catch(() => undefined);
  },
  { immediate: true },
);

const figures = computed(() => {
  const d = data.value;
  if (!d) return null;
  const inPrev = (day: string) => day >= previous.value.start && day <= previous.value.end;
  const prev = { ...d, brews: d.brews.filter((b) => inPrev(localDay(b))) };
  return recapFigures(d, prev, period.value, recipeRoastLevel.value, today);
});
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const stars = (r: number) => `${r % 1 ? r.toFixed(1) : r} ★`;
const brewsSub = computed(() => {
  const f = figures.value;
  if (!f) return '';
  const was = `${f.previousBrews} the ${noun.value} before`;
  // Experiment cups (docs/api/experiments.md §6d): those ticked to count are among the brews, the rest apart.
  const among = f.experiments?.amongBrews ?? 0;
  const apart = (f.experiments?.cups ?? 0) - among;
  const experiments = [among ? `${among} of them ${among === 1 ? 'an experiment' : 'experiments'}` : '', apart ? `plus ${plural(apart, 'experiment cup')}` : ''].filter(Boolean);
  return [...(f.brews ? [`on ${plural(f.daysBrewed, 'day')}`] : []), ...experiments, was].join(' · ');
});
const ratingSub = computed(() => {
  const f = figures.value;
  if (!f?.rating) return '';
  return `from ${plural(f.rating.n, 'rated brew')}${f.previousRating !== null ? ` · was ${f.previousRating.toFixed(1)}` : ''}`;
});
</script>

<template>
  <div class="recap stack">
    <div class="recap-bar">
      <div class="seg" role="group" aria-label="Recap period">
        <button v-for="k in kinds" :key="k" type="button" class="btn" :class="k === kind ? 'btn-primary' : 'btn-secondary'" :aria-pressed="k === kind" @click="go({ kind: k })">
          {{ KINDS[k].label }}
        </button>
      </div>
      <div class="nav">
        <button type="button" class="btn btn-secondary" :aria-label="`Previous ${noun}`" @click="step(-1)">‹</button>
        <h2 class="period">{{ periodLabel(kind, period) }}<span v-if="inProgress" class="muted"> (so far)</span></h2>
        <button type="button" class="btn btn-secondary" :aria-label="`Next ${noun}`" :disabled="inProgress" @click="step(1)">›</button>
      </div>
      <label class="mine"><input type="checkbox" :checked="mine" @change="go({ mine: ($event.target as HTMLInputElement).checked })" /> Only my brews</label>
    </div>
    <RouterLink v-if="!viewer || settings.yearInCoffeeForViewers" class="card year-link" @click="startYearSong(auth.user)" :to="{ name: 'stats-year', query: { year: String(yearOnOffer), ...(yearMine ? {} : { mine: '0' }) } }">
      <strong>{{ yearMine ? 'Your' : 'The bar’s' }} {{ yearOnOffer }} in coffee</strong>
      <span class="muted">1 January to 6 December, as story slides ›</span>
    </RouterLink>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-else-if="loading && !figures" class="muted" aria-live="polite">Loading the recap…</p>
    <template v-else-if="figures">
      <p v-if="!figures.brews" class="card empty">No brews {{ inProgress ? `this ${noun} yet` : `in this ${noun}` }}{{ mine ? ' by you' : '' }}.</p>
      <div class="tiles" :class="{ stale: loading }">
        <section class="card tile">
          <h3>Brews</h3>
          <p class="value">{{ figures.brews }}</p>
          <p class="muted sub">{{ brewsSub }}</p>
        </section>
        <section v-if="figures.rating" class="card tile">
          <h3>Average rating</h3>
          <p class="value">{{ figures.rating.mean.toFixed(1) }} / 5</p>
          <p class="muted sub">{{ ratingSub }}</p>
        </section>
        <section v-if="figures.caffeineMg !== null" class="card tile">
          <h3>Caffeine</h3>
          <p class="value">{{ formatCaffeine(figures.caffeineMg) }}</p>
        </section>
        <section v-if="figures.volume" class="card tile">
          <h3>Volume drunk</h3>
          <p class="value">{{ figures.volume.estimated ? '≈ ' : '' }}{{ stats.formatVolume(figures.volume.ml) }}</p>
        </section>
        <section v-if="figures.forOthers" class="card tile">
          <h3>Brewed for others</h3>
          <p class="value">{{ figures.forOthers.estimated ? '≈ ' : '' }}{{ stats.formatVolume(figures.forOthers.ml) }}</p>
          <p class="muted sub">
            {{ plural(figures.forOthers.brews, 'brew') }}<template v-if="figures.forOthers.guests.length">, for {{ figures.forOthers.guests.slice(0, 3).map((g) => g.name).join(', ') }}{{ figures.forOthers.guests.length > 3 ? ' and more' : '' }}</template>
          </p>
        </section>
        <section v-if="figures.brews" class="card tile">
          <h3>Coffee used</h3>
          <p class="value">{{ formatWeight(figures.coffeeGrams) }}</p>
        </section>
        <section v-if="figures.topRecipe" class="card tile">
          <h3>Most brewed</h3>
          <p class="value small-value">{{ figures.topRecipe.name }}</p>
          <p class="muted sub">{{ plural(figures.topRecipe.brews, 'brew') }}<template v-if="figures.topBrewer"> · mostly on the {{ figures.topBrewer.name }}</template></p>
        </section>
      </div>

      <RecapSummaryCard
        v-if="showSummary"
        :recap-key="{ kind, periodStart: period.start, scope: mine ? 'mine' : 'all' }"
        :in-progress="inProgress"
        :has-brews="figures.brews > 0"
      />

      <section v-if="figures.best.length" class="card stack-sm">
        <h3>Best {{ figures.best.length === 1 ? 'brew' : 'brews' }}</h3>
        <ul class="plain">
          <li v-for="b in figures.best" :key="b.brewId">
            <RouterLink :to="{ name: 'journal-entry', params: { id: b.brewId } }">{{ stars(b.rating) }} {{ b.bean }}</RouterLink>
            <span class="muted"><template v-if="b.recipe"> · {{ b.recipe }}</template><template v-if="b.brewer"> on the {{ b.brewer }}</template></span>
          </li>
        </ul>
      </section>

      <section v-if="figures.beansBrewed.length || figures.beansAdded.length || figures.beansFinished.length || figures.newRecipes.length" class="card stack-sm">
        <h3>Beans and recipes</h3>
        <p v-if="figures.beansBrewed.length"><strong>Brewed:</strong> {{ figures.beansBrewed.map((b) => `${b.label} (${b.brews})`).join(', ') }}</p>
        <p v-if="figures.beansAdded.length"><strong>New beans:</strong> {{ figures.beansAdded.map((b) => b.label).join(', ') }}</p>
        <p v-if="figures.beansFinished.length"><strong>Finished:</strong> {{ figures.beansFinished.map((b) => b.label).join(', ') }}</p>
        <p v-if="figures.newRecipes.length"><strong>New recipes:</strong> {{ figures.newRecipes.map((r) => r.name).join(', ') }}</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.year-link {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 12px;
  text-decoration: none;
  color: var(--text);
  background: var(--brand-tint);
}
.recap-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-4);
}
.seg {
  display: flex;
  gap: var(--space-1);
}
.nav {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.period {
  margin: 0;
  font-size: 1.05rem;
  min-width: 9rem;
  text-align: center;
}
.mine {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}
.empty {
  margin: 0;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: var(--space-3);
}
.tile {
  padding: var(--space-3);
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
h3 {
  margin: 0;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.value {
  margin: 0;
  font-size: 1.5rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.small-value {
  font-size: 1.1rem;
}
.sub {
  margin: 0;
  font-size: 0.85rem;
}
.stack-sm {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.stack-sm p {
  margin: 0;
}
.plain {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.stale {
  opacity: 0.6;
}
</style>
