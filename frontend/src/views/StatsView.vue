<script setup lang="ts">
// Statistics (docs/roadmap.md, "Insights"): the filters and the data, shared by
// every tab (child routes; composables/useStats.ts).
import AppHeader from '../components/AppHeader.vue';
import StatsFilters from '../components/StatsFilters.vue';
import StatsTabs from '../components/StatsTabs.vue';
import { computed, provide, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import LayoutEditor from '../components/charts/LayoutEditor.vue';
import { useAiAvailable } from '../composables/useAiAvailable';
import { usePreferences } from '../composables/usePreferences';
import { provideStats } from '../composables/useStats';
import { ASK_IN_CHAT } from '../lib/chartHarvest';
import { tabOfRoute } from '../lib/insightCharts';
import { CHART_PERIOD_PREFIX } from '../lib/statsRange';
import { useChatHandoverStore } from '../stores/chatHandover';

const stats = provideStats();
const route = useRoute();
// Add to chat on the chart cards, when the Chat tab shows (StatsTabs), and
// the tray bar gathering them from every tab (docs/api/chat.md §12).
const { settings } = usePreferences();
const aiAvailable = useAiAvailable();
const askable = computed(() => !!settings.value.aiChat && aiAvailable.value);
provide(ASK_IN_CHAT, askable);
const router = useRouter();
const tray = useChatHandoverStore();
const trayCount = computed(() => tray.pending.length);
function openChat(): void {
  void router.push({ name: 'stats-chat', query: Object.fromEntries(Object.entries(route.query).filter(([k]) => !k.startsWith(CHART_PERIOD_PREFIX))) });
}

// Edit layout, on every tab but Explore; closes on leaving the tab.
const tab = computed(() => tabOfRoute(route.name));
// Chat (docs/api/chat.md §12) has no charts, Recap (docs/api/recaps.md §11c)
// picks its own period, and Experiments (docs/api/experiments.md §6d) lists
// runs, so the filters and the brews they pick don't apply.
const chat = computed(() => route.name === 'stats-chat' || route.name === 'stats-recap' || route.name === 'stats-experiments');
const editing = ref(false);
watch(tab, () => (editing.value = false));
const hiddenCount = computed(() => {
  const t = tab.value;
  if (!t) return 0;
  const hidden = new Set(stats.layout.value[t]?.hidden ?? []);
  return stats.charts(t).filter((c) => hidden.has(c.id)).length;
});
</script>

<template>
  <AppHeader />
  <main class="page stats-page">
    <div class="page-header">
      <h1>Insights</h1>
    </div>
    <StatsFilters v-if="!chat" />
    <StatsTabs />
    <RouterView v-if="chat" />
    <template v-else>
    <p v-if="stats.pinError.value" class="form-error" role="alert">Your added charts: {{ stats.pinError.value }}</p>
    <p v-if="stats.error.value" class="form-error" role="alert">{{ stats.error.value }}</p>
    <p v-else-if="stats.loading.value && !stats.data.value" class="muted" aria-live="polite">Loading insights…</p>
    <div v-else-if="stats.data.value && stats.brews.value.length === 0 && stats.beans.value.length === 0" class="card empty">
      <p>No brews or beans yet. Log a brew and the insights fill in here.</p>
    </div>
    <template v-else-if="stats.data.value">
      <div v-if="tab && !editing" class="layout-bar">
        <button type="button" class="btn-link" @click="editing = true">Edit layout</button>
      </div>
      <LayoutEditor v-if="tab && editing" :tab="tab" @done="editing = false" />
      <RouterView :class="{ stale: stats.loading.value }" />
      <p v-if="tab && hiddenCount && !editing" class="muted hidden-note">
        {{ hiddenCount }}{{ tab === 'overview' ? '' : hiddenCount === 1 ? ' chart' : ' charts' }} hidden ·
        <button type="button" class="btn-link" @click="editing = true">Edit layout</button>
      </p>
    </template>
    <div v-if="askable && trayCount" class="chat-tray" role="status">
      <span>{{ trayCount }} {{ trayCount === 1 ? 'chart' : 'charts' }} for chat</span>
      <button type="button" class="btn-link" @click="tray.clear()">Clear</button>
      <button type="button" class="btn-primary" @click="openChat">Open chat</button>
    </div>
    </template>
  </main>
</template>

<style scoped>
.stats-page {
  max-width: 1080px;
}
.layout-bar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: calc(-1 * var(--space-2));
}
.hidden-note {
  margin: 0;
  font-size: 0.9rem;
}
.chat-tray {
  position: sticky;
  bottom: var(--space-3);
  z-index: 5;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-3);
  padding: var(--space-2) var(--space-3);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: 0 2px 8px rgb(0 0 0 / 0.15);
}
.chat-tray span {
  flex: 1;
  min-width: 0;
}
.stale {
  opacity: 0.6;
  transition: opacity 0.15s;
}
</style>
