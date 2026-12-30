<script setup lang="ts">
// Insights → Grinders (§3b): brews and coffee ground per grinder, over time,
// how each rates, what each keeps, and grind setting against rating and retention.
import { computed } from 'vue';
import ChartCard from '../../components/charts/ChartCard.vue';
import PinnedCharts from '../../components/charts/PinnedCharts.vue';
import ChartPeriod from '../../components/charts/ChartPeriod.vue';
import StatsChart from '../../components/charts/StatsChart.vue';
import { useStats, type ChartView } from '../../composables/useStats';
import { useChartKind } from '../../lib/chartKind';
import { axisDial, grindCell, grindTick } from '../../lib/grindChart';
import { hasTurns, PLAIN_DIAL } from '../../lib/grindDial';
import { brewGrinderRetention, retentionByGrinder } from '../../lib/grinderRetention';
import { countBy, meanBy, OTHER, seriesByKey } from '../../lib/stats';
import { barsHeight, meansOf, pieOf, seriesTable } from './charts';

const stats = useStats();
const brews = computed(() => stats.brews.value);
const nameOf = (id: string) => (id === OTHER ? OTHER : (stats.name(id) ?? 'Removed grinder'));
const withGrinder = computed(() => brews.value.filter((b) => b.grinderId !== null));
const without = computed(() => brews.value.length - withGrinder.value.length);

const share = computed(() => pieOf(countBy(brews.value, (b) => b.grinderId), nameOf, 'Brews'));
const useView = stats.chart('grinders');
const groundView = stats.chart('grinders-coffee');
const useKind = useChartKind('grinders');
const groundKind = useChartKind('grinders-coffee');
const over = (v: ChartView, value?: (b: (typeof brews.value)[number]) => number | null) =>
  seriesByKey(v.brews.value, v.axis.value.buckets, v.axis.value.granularity, (b) => b.grinderId, { value, weekStartsOn: v.axis.value.weekStartsOn }).map((s) => ({
    label: nameOf(s.key),
    data: s.data.map((n) => Math.round(n * 10) / 10),
  }));
const useOverTime = computed(() => over(useView));
const groundOverTime = computed(() => over(groundView, (b) => b.doseGrams));
const rating = computed(() => meansOf(meanBy(brews.value, (b) => b.grinderId, (b) => b.rating), nameOf));

// A grind setting only means something on its own grinder: one series each,
// the three most used (more colours than that blur together on a scatter).
const showGrind = computed(() => !stats.hidden.value.has('brew.grind'));
function grindAgainst(value: (b: (typeof brews.value)[number]) => number | null) {
  const used = countBy(withGrinder.value, (b) => b.grinderId)
    .slice(0, 3)
    .map((c) => ({
      label: nameOf(c.key),
      dial: stats.dial(c.key),
      data: withGrinder.value.flatMap((b) => {
        const y = value(b);
        return b.grinderId === c.key && b.grindSetting !== null && y !== null ? [{ x: b.grindSetting, y }] : [];
      }),
    }))
    .filter((s) => s.data.length > 0);
  const axis = axisDial(used.map((s) => s.dial));
  return {
    points: used.map(({ label, data }) => ({ label, data })),
    rows: used.flatMap((s) => s.data.map((p) => [s.label, grindCell(p.x, s.dial), p.y])),
    format: (n: number, series?: number) => grindTick(n, (series === undefined ? axis : used[series]?.dial) ?? PLAIN_DIAL),
    whole: !!axis && hasTurns(axis),
    title: axis ? 'Grind setting' : 'Grind setting (clicks from zero on a dial with turns)',
  };
}
const grind = computed(() => grindAgainst((b) => b.rating));

// Beans in minus grounds out (PREP-WEIGH-17 to 20), not the water the grounds hold.
const showRetention = computed(() => !stats.hidden.value.has('brew.grinderWeights'));
const retention = computed(() => retentionByGrinder(brews.value));
const grindRetention = computed(() => grindAgainst((b) => brewGrinderRetention(b)?.grams ?? null));
const noGrinderNote = computed(() => (without.value ? `; ${without.value} brew${without.value === 1 ? '' : 's'} without a grinder left out` : ''));
</script>

<template>
  <div class="charts">
    <ChartCard chart-id="grinders.share" title="Brews by grinder" :note="`Brews with a grinder recorded${noGrinderNote}`" :empty="share.labels.length === 0" empty-text="No brews with a grinder yet." :table="share.table">
      <StatsChart kind="doughnut" label="Brews by grinder" :labels="share.labels" :series="share.series" />
    </ChartCard>

    <ChartCard chart-id="grinders.overTime" title="Grinders over time" note="Brews on each grinder" :empty="useOverTime.length === 0" empty-text="No brews with a grinder yet." :table="seriesTable('', useView.labels.value, useOverTime)" v-model:kind="useKind">
      <template #period><ChartPeriod :view="useView" label="Grinders over time" /></template>
      <StatsChart :kind="useKind" :stacked="useKind === 'bar'" label="Brews on each grinder over time" :labels="useView.labels.value" :series="useOverTime" :height="280" />
    </ChartCard>

    <ChartCard chart-id="grinders.coffee" title="Coffee ground" note="Grams through each grinder" :empty="groundOverTime.length === 0" empty-text="No brews with a grinder yet." :table="seriesTable('', groundView.labels.value, groundOverTime)" v-model:kind="groundKind">
      <template #period><ChartPeriod :view="groundView" label="Coffee ground per grinder" /></template>
      <StatsChart :kind="groundKind" :stacked="groundKind === 'bar'" label="Coffee ground on each grinder over time" :labels="groundView.labels.value" :series="groundOverTime" :format="(n) => `${n} g`" :height="280" />
    </ChartCard>

    <ChartCard chart-id="grinders.rating" title="Rating by grinder" note="Average rating; rated brews in brackets" :empty="rating.labels.length === 0" empty-text="No rated brews with a grinder yet." :table="rating.table">
      <StatsChart kind="bar" horizontal label="Average rating by grinder" :labels="rating.labels" :series="rating.series" :y-min="0" :y-max="5" :format="(n) => n.toFixed(1)" :height="barsHeight(rating.labels.length)" />
    </ChartCard>

    <ChartCard chart-id="grinders.grind"
      v-if="showGrind"
      title="Grind setting against rating"
      note="The three most used grinders"
      :empty="grind.points.length === 0"
      empty-text="No rated brews with a grind setting yet."
      :table="{ head: ['Grinder', 'Setting', 'Rating'], rows: grind.rows }"
    >
      <StatsChart kind="scatter" label="Grind setting against rating" :points="grind.points" :format-x="grind.format" :whole-x="grind.whole" :x-title="grind.title" y-title="Rating" :y-min="0" :y-max="5.5" :height="280" />
    </ChartCard>

    <ChartCard chart-id="grinders.retention"
      v-if="showRetention"
      title="Grinder retention"
      note="Average coffee left in the grinder (beans in minus grounds out); weighed brews in brackets"
      :empty="retention.length === 0"
      empty-text="No brews with a grinder, beans in and grounds out yet."
      :table="{ head: ['', 'Average (g)', 'Average (% of beans in)', 'Brews'], rows: retention.map((r) => [nameOf(r.key), r.grams, r.percent, r.n]) }"
    >
      <StatsChart
        kind="bar"
        horizontal
        label="Average grinder retention by grinder"
        :labels="retention.map((r) => `${nameOf(r.key)} (${r.n})`)"
        :series="[{ label: 'Average retention', data: retention.map((r) => r.grams) }]"
        :format="(n) => `${Math.round(n * 100) / 100} g`"
        :height="barsHeight(retention.length)"
      />
    </ChartCard>

    <ChartCard chart-id="grinders.grindRetention"
      v-if="showRetention && showGrind"
      title="Grind setting against retention"
      note="The three most used grinders"
      :empty="grindRetention.points.length === 0"
      empty-text="No brews with a grind setting, beans in and grounds out on these grinders yet."
      :table="{ head: ['Grinder', 'Setting', 'Retention (g)'], rows: grindRetention.rows }"
    >
      <StatsChart kind="scatter" label="Grind setting against grinder retention" :points="grindRetention.points" :format-x="grindRetention.format" :whole-x="grindRetention.whole" :x-title="grindRetention.title" y-title="Retention (g)" :y-min="0" :height="280" />
    </ChartCard>
    <PinnedCharts tab="grinders" />
  </div>
</template>

<style scoped>
.charts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr));
  gap: var(--space-3);
}
</style>
