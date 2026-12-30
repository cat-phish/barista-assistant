<script setup lang="ts">
// The coffee's brew history, counted without the AI (docs/api/analysis.md
// §8b, "suggest-history"): how often it was brewed, on which recipes and
// brewers, and the best (else latest) brew's grind and temperature on each,
// so coming back to a bean after weeks shows where it left off. The AI is
// sent the same counts.
import { computed, ref, watch } from 'vue';
import { suggestionsApi } from '../api/brews';
import type { BrewHistory, HistoryRow } from '../api/types';
import { formatGrind, formatListDay } from '../lib/format';
import { formatTemp } from '../lib/units';
import { usePreferences } from '../composables/usePreferences';

// mine: only the signed-in person's brews (Only mine, on by default).
const props = defineProps<{ workspaceId: string; beanId: string; recipeId: string | null; brewerId: string | null; mine: boolean }>();
const { temperatureUnit } = usePreferences();

const history = ref<BrewHistory | null>(null);
let asked = 0;
watch(
  () => [props.workspaceId, props.beanId, props.recipeId, props.brewerId, props.mine] as const,
  async ([ws, bean, recipeId, brewerId, mine]) => {
    const call = ++asked;
    try {
      const { history: h } = await suggestionsApi.history(ws, bean, { recipeId, brewerId, mine });
      if (call === asked) history.value = h;
    } catch {
      if (call === asked) history.value = null; // the panel is a help, not a must
    }
  },
  { immediate: true },
);

const day = (iso: string) => formatListDay(iso.slice(0, 10));
// One line: "Brewed 7× · last Oct 3 · House V60 4×, best 4.5★ at 18, 94 °C".
const line = computed(() => {
  const h = history.value;
  if (!h) return '';
  if (h.brews === 0) return 'First time with this bean';
  const parts = [`Brewed ${h.brews}×`];
  if (h.lastAt) parts.push(`last ${day(h.lastAt)}`);
  const r = h.recipes.find((x) => x.current);
  if (r) parts.push(`${r.name} ${r.brews}×${bestText(r)}`);
  else if (props.recipeId) parts.push('first time on this recipe');
  return parts.join(' · ');
});
function bestText(r: HistoryRow): string {
  const b = r.best;
  // The setting only means something on its grinder: "18 (C40)".
  const at = [b.grindSetting !== null ? `${formatGrind(b.grindSetting, b.grinderDial)}${b.grinder ? ` (${b.grinder})` : ''}` : null, b.tempC !== null ? formatTemp(b.tempC, temperatureUnit.value) : null].filter(Boolean).join(', ');
  if (b.rating !== null) return `, best ${b.rating}★${at ? ` at ${at}` : ''}`;
  return at ? `, last at ${at}` : '';
}
</script>

<template>
  <p v-if="line" class="history muted small" aria-live="polite">{{ line }}</p>
</template>

<style scoped>
.history {
  margin: 0;
}
</style>
