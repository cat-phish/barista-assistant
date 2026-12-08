<script setup lang="ts">
// Insights → Beans: where the coffee came from and how it rated, spend over
// time, rating against roast age, and coffee used vs stock left per bean.
// Which beans: all of them unfiltered; with a filter, the ones it brewed.
import { computed, ref } from 'vue';
import type { CoffeeSpecies, OriginArea, RoastLevel, StatsBean, StatsBrew } from '../../api/types';
import ChartCard from '../../components/charts/ChartCard.vue';
import PinnedCharts from '../../components/charts/PinnedCharts.vue';
import ChartPeriod from '../../components/charts/ChartPeriod.vue';
import StatsChart from '../../components/charts/StatsChart.vue';
import { useStats } from '../../composables/useStats';
import { beanLabel, COFFEE_SPECIES, formatPrice } from '../../lib/beans';
import { ORIGIN_AREAS } from '../../lib/origins';
import { ROAST_LEVELS } from '../../lib/scale';
import { useChartKind } from '../../lib/chartKind';
import { boughtOn, brewRoastAge, bucketOf, countBy, formatWeight, meanBy, splitCountries, spendByCurrency } from '../../lib/stats';
import { barOf, barsHeight, meansOf, pairedBarsHeight, pieOf, usedAndLeftOf } from './charts';

const stats = useStats();
const brews = computed(() => stats.brews.value);
const filtered = computed(() => {
  const f = stats.filters.value;
  return f.range !== 'all' || !!f.bean || !!f.recipe || !!f.brewer || f.mine;
});
const beans = computed<StatsBean[]>(() => {
  if (!filtered.value) return stats.beans.value;
  const brewed = new Set(brews.value.map((b) => b.beanId));
  return stats.beans.value.filter((b) => brewed.has(b.id));
});
const scope = computed(() => (filtered.value ? 'Beans brewed with these filters' : 'Every bean'));

const same = (k: string) => k;
const country = computed(() => pieOf(countBy(beans.value, (b) => splitCountries(b.country)), same, 'Beans'));
const process = computed(() => pieOf(countBy(beans.value, (b) => b.processId), (id) => stats.name(id) ?? 'Removed process', 'Beans'));
const roaster = computed(() => pieOf(countBy(beans.value, (b) => b.roasterName.trim()), same, 'Beans'));
const area = computed(() => pieOf(countBy(beans.value, (b) => b.originArea), (k) => ORIGIN_AREAS[k as OriginArea]?.label ?? k, 'Beans'));

// docs/api/stats.md §11: the saved flavor labels on the filtered brew rows.
const flavorsByBean = computed(() => {
  const brewsByBean = new Map<string, StatsBrew[]>();
  for (const brew of brews.value) {
    if (!brew.flavors.length) continue;
    const group = brewsByBean.get(brew.beanId);
    if (group) group.push(brew);
    else brewsByBean.set(brew.beanId, [brew]);
  }

  return beans.value.flatMap((bean) => {
    const group = brewsByBean.get(bean.id);
    if (!group) return [];
    const flavors = countBy(group, (brew) => [...new Set(brew.flavors)]);
    return [{ id: bean.id, label: beanLabel(bean), flavors }];
  }).sort((a, b) => a.label.localeCompare(b.label));
});
// One bean's flavors at a time; starts on the bean with the most flavor picks.
const flavorBeanId = ref<string | null>(null);
const flavorBean = computed(() => {
  const list = flavorsByBean.value;
  const picked = list.find((b) => b.id === flavorBeanId.value);
  if (picked) return picked;
  const picks = (b: (typeof list)[number]) => b.flavors.reduce((s, f) => s + f.n, 0);
  return list.reduce<(typeof list)[number] | undefined>((best, b) => (!best || picks(b) > picks(best) ? b : best), undefined);
});
const flavorChart = computed(() => barOf(flavorBean.value?.flavors ?? [], same, 'Brews'));
const flavorTable = computed(() => ({
  head: ['Bean', 'Flavor', 'Brews'],
  rows: flavorsByBean.value.flatMap((b) => b.flavors.map((f) => [b.label, f.key, f.n])),
}));

// Roast levels in their own order, light to dark, not by count.
const roast = computed(() => {
  const counts = countBy(beans.value, (b) => b.roastLevel);
  const levels = (Object.keys(ROAST_LEVELS) as RoastLevel[]).filter((l) => counts.some((c) => c.key === l));
  const n = (l: RoastLevel) => counts.find((c) => c.key === l)?.n ?? 0;
  return {
    labels: levels.map((l) => ROAST_LEVELS[l].label),
    series: [{ label: 'Beans', data: levels.map(n) }],
    table: { head: ['Roast', 'Beans'], rows: levels.map((l) => [ROAST_LEVELS[l].label, n(l)]) },
  };
});
const species = computed(() => barOf(countBy(beans.value, (b) => b.species ?? []), (k) => COFFEE_SPECIES[k as CoffeeSpecies]?.label ?? k, 'Beans'));
const varieties = computed(() => barOf(countBy(beans.value, (b) => (b.varieties ?? []).map((v) => v.trim())), same, 'Beans', 10));

// The brews' rating under each country of their bean (a blend counts under each).
const beanOf = (b: StatsBrew) => stats.bean(b.beanId);
const ratingByCountry = computed(() => meansOf(meanBy(brews.value, (b) => splitCountries(beanOf(b)?.country ?? null), (b) => b.rating), same));

// Spend over time, in the currency most bags were bought in (amounts are never converted).
const spendView = stats.chart('spend');
const spendKind = useChartKind('spend');
const spendAll = computed(() => spendByCurrency(beans.value, spendView.range.value.from ?? undefined, spendView.range.value.to ?? undefined));
const spendCurrency = computed(() => spendAll.value[0]?.currency ?? null);
const spend = computed(() => {
  const { buckets, granularity, from, to, weekStartsOn } = spendView.axis.value;
  const index = new Map(buckets.map((k, i) => [k, i]));
  const data = buckets.map(() => 0);
  for (const b of beans.value) {
    const day = boughtOn(b);
    if (b.priceCurrency !== spendCurrency.value || b.priceAmount === null || day < from || day > to) continue;
    const i = index.get(bucketOf(day, granularity, weekStartsOn));
    if (i !== undefined) data[i] = Math.round((data[i]! + b.priceAmount) * 100) / 100;
  }
  return data;
});
const spendLabels = computed(() => spendView.labels.value);
const otherCurrencies = computed(() => spendAll.value.slice(1).map((s) => formatPrice(s.amount, s.currency)).join(', '));

const roastAge = computed(() =>
  brews.value.flatMap((b) => {
    const age = brewRoastAge(b, beanOf(b));
    return age !== null && b.rating !== null ? [{ x: age, y: b.rating }] : [];
  }),
);

// Coffee used in these brews against what's left on the shelf now.
const usage = computed(() => {
  const used = new Map<string, number>();
  for (const b of brews.value) used.set(b.beanId, (used.get(b.beanId) ?? 0) + b.doseGrams);
  return beans.value
    .filter((b) => used.has(b.id) || (b.archivedAt === null && b.inventoryWeightGrams > 0))
    .map((b) => ({ id: b.id, label: beanLabel(b), used: used.get(b.id) ?? 0, left: b.inventoryWeightGrams, archived: b.archivedAt !== null }))
    .sort((a, b) => b.used - a.used || b.left - a.left);
});
const USAGE_BARS = 10;
const usageChart = computed(() => usedAndLeftOf(usage.value, USAGE_BARS));
</script>

<template>
  <div class="charts">
    <ChartCard chart-id="beans.flavors" title="Flavors by bean" note="Brews with each flavor picked; the 10 most common" :empty="!flavorBean" empty-text="No flavor picks in these brews." :table="flavorTable">
      <template #period>
        <div v-if="flavorsByBean.length > 1" class="field flavor-bean">
          <label for="flavor-bean">Bean</label>
          <select id="flavor-bean" :value="flavorBean?.id" @change="flavorBeanId = ($event.target as HTMLSelectElement).value">
            <option v-for="b in flavorsByBean" :key="b.id" :value="b.id">{{ b.label }}</option>
          </select>
        </div>
      </template>
      <StatsChart kind="bar" horizontal :label="`Flavors of ${flavorBean?.label ?? ''}`" :labels="flavorChart.labels" :series="flavorChart.series" :height="barsHeight(flavorChart.labels.length)" />
    </ChartCard>

    <ChartCard chart-id="beans.country" title="Beans by country" :note="`${scope}; a blend counts under each country`" :empty="country.labels.length === 0" empty-text="No countries recorded yet." :table="country.table">
      <StatsChart kind="doughnut" label="Beans by country" :labels="country.labels" :series="country.series" />
    </ChartCard>

    <ChartCard chart-id="beans.process" title="Beans by process" :note="scope" :empty="process.labels.length === 0" empty-text="No processes recorded yet." :table="process.table">
      <StatsChart kind="doughnut" label="Beans by process" :labels="process.labels" :series="process.series" />
    </ChartCard>

    <ChartCard chart-id="beans.roaster" title="Beans by roaster" :note="scope" :empty="roaster.labels.length === 0" empty-text="No beans yet." :table="roaster.table">
      <StatsChart kind="doughnut" label="Beans by roaster" :labels="roaster.labels" :series="roaster.series" />
    </ChartCard>

    <ChartCard chart-id="beans.ratingByCountry" title="Rating by country" note="Average brew rating; the number of rated brews in brackets" :empty="ratingByCountry.labels.length === 0" empty-text="No rated brews of beans with a country yet." :table="ratingByCountry.table">
      <StatsChart
        kind="bar"
        horizontal
        label="Average rating by country"
        :labels="ratingByCountry.labels"
        :series="ratingByCountry.series"
        :y-min="0"
        :y-max="5"
        :format="(n) => n.toFixed(1)"
        :height="barsHeight(ratingByCountry.labels.length)"
      />
    </ChartCard>

    <ChartCard chart-id="beans.origin" title="Origin" :note="scope" :empty="area.labels.length === 0" empty-text="No origins recorded yet." :table="area.table">
      <StatsChart kind="doughnut" label="Beans by origin area" :labels="area.labels" :series="area.series" />
    </ChartCard>

    <ChartCard chart-id="beans.roast" title="Roast level" :note="scope" :empty="roast.labels.length === 0" empty-text="No roast levels recorded yet." :table="roast.table">
      <StatsChart kind="bar" label="Beans by roast level" :labels="roast.labels" :series="roast.series" :height="200" />
    </ChartCard>

    <ChartCard chart-id="beans.species" title="Species" :note="scope" :empty="species.labels.length === 0" empty-text="No species recorded yet." :table="species.table">
      <StatsChart kind="bar" horizontal label="Beans by species" :labels="species.labels" :series="species.series" :height="barsHeight(species.labels.length)" />
    </ChartCard>

    <ChartCard chart-id="beans.varieties" title="Varieties" :note="`${scope}; the 10 most common`" :empty="varieties.labels.length === 0" empty-text="No varieties recorded yet." :table="varieties.table">
      <StatsChart kind="bar" horizontal label="Beans by variety" :labels="varieties.labels" :series="varieties.series" :height="barsHeight(varieties.labels.length)" />
    </ChartCard>

    <ChartCard chart-id="beans.spend"
      title="Spent on beans"
      :note="spendCurrency ? `${spendCurrency} by the day bought${otherCurrencies ? `; also ${otherCurrencies}` : ''}` : undefined"
      :empty="!spendCurrency"
      empty-text="No bean prices in this period."
      :table="{ head: ['', spendCurrency ?? ''], rows: spendLabels.map((l, i) => [l, spend[i]!.toFixed(2)]) }"
      v-model:kind="spendKind"
    >
      <template #period><ChartPeriod :view="spendView" label="Spent on beans" /></template>
      <StatsChart :kind="spendKind" label="Spent on beans over time" :labels="spendLabels" :series="[{ label: spendCurrency ?? '', data: spend }]" :format="(n) => n.toFixed(2)" />
    </ChartCard>

    <ChartCard chart-id="beans.roastAge"
      title="Rating against roast age"
      note="Days since roasting on the brew day, frozen days left out"
      :empty="roastAge.length === 0"
      empty-text="No rated brews of beans with a roast date yet."
      :table="{ head: ['Roast age (days)', 'Rating'], rows: roastAge.map((p) => [p.x, p.y]) }"
    >
      <StatsChart kind="scatter" label="Rating against roast age" :points="[{ label: 'Brews', data: roastAge }]" x-title="Days since roasting" y-title="Rating" :y-min="0" :y-max="5.5" />
    </ChartCard>

    <ChartCard chart-id="beans.usage"
      title="Coffee used and stock left"
      :note="`Used in these brews, left on the shelf now; the ${USAGE_BARS} most used`"
      :empty="usage.length === 0"
      empty-text="No beans brewed or in stock."
      :table="usageChart.table"
    >
      <StatsChart kind="bar" horizontal label="Coffee used and stock left by bean" :labels="usageChart.labels" :series="usageChart.series" :format="formatWeight" :height="pairedBarsHeight(usageChart.labels.length)" />
    </ChartCard>
    <PinnedCharts tab="beans" />
  </div>
</template>

<style scoped>
.charts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr));
  gap: var(--space-3);
}
.flavor-bean {
  margin-bottom: var(--space-2);
}
</style>
