<script setup lang="ts">
// Do inventory (F-INVENTORY INVENTORY-11 to 14; docs/api/beans.md,
// "Inventory count"): weigh every bean that isn't archived. Like a brew on the
// timer, the round lives only on this page: Finish saves it in one request,
// and leaving with entries asks first, then forgets them.
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { onBeforeRouteLeave, useRouter } from 'vue-router';
import { beansApi } from '../api/beans';
import { errorMessage } from '../api/client';
import type { Bean } from '../api/types';
import AppHeader from '../components/AppHeader.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import ScaleBar from '../components/ScaleBar.vue';
import WeighFields from '../components/WeighFields.vue';
import { useContainers } from '../composables/useContainers';
import { batchSuffix, beanState } from '../lib/beans';
import { formatAdded } from '../lib/format';
import { countResult, isTouched, problemSummary, startEntry, toCount, type CountEntry } from '../lib/inventory';
import { useWorkspaceStore } from '../stores/workspace';

const workspaces = useWorkspaceStore();
const router = useRouter();
const { containers, containerError, containersLoading } = useContainers();

const beans = ref<Bean[]>([]);
const entries = reactive<Record<string, CountEntry>>({});
const loading = ref(true);
const error = ref('');
onMounted(async () => {
  const id = workspaces.current?.id;
  if (!id) return;
  try {
    beans.value = (await beansApi.list(id)).beans.filter((b) => b.archivedAt === null);
    for (const b of beans.value) entries[b.id] = startEntry(b);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
});

const rows = computed(() => beans.value.map((bean) => {
  const entry = entries[bean.id]!;
  return { bean, entry, result: countResult(bean, entry, containers.value) };
}));
const oneAtATime = ref(false);
const step = ref(0);
const visibleRows = computed(() => oneAtATime.value ? rows.value.slice(step.value, step.value + 1) : rows.value);
const countedCount = computed(() => rows.value.filter((r) => r.result.kind === 'weighed' || r.result.kind === 'matches').length);
const problemRows = computed(() => rows.value.filter((r): r is typeof r & { result: { kind: 'error'; error: string } } => r.result.kind === 'error'));
const problemMessage = computed(() => problemSummary(problemRows.value.map((r) => ({ name: title(r.bean), error: r.result.error }))));
const touched = computed(() => rows.value.some((r) => isTouched(r.bean, r.entry)));

const title = (b: Bean) => `${b.roasterName} ${b.beanName}${batchSuffix(b)}`;
const stateLabel = (b: Bean) => (b.frozen ? 'Frozen' : beanState(b) === 'resting' ? 'Resting' : null);
function toggle(entry: CountEntry, mark: 'matches' | 'skip'): void {
  entry.mark = entry.mark === mark ? null : mark;
}

const saving = ref(false);
const saveError = ref('');
let done = false;
async function finish(): Promise<void> {
  const id = workspaces.current?.id;
  if (!id || problemRows.value.length) return;
  const counts = rows.value.flatMap((r) => toCount(r.bean, r.entry, r.result) ?? []);
  saving.value = true;
  saveError.value = '';
  try {
    if (counts.length) await beansApi.count(id, counts);
    done = true;
    await router.push({ name: 'beans' });
  } catch (err) {
    saveError.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

// Leaving with entries asks first, as abandoning a brew does.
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
onBeforeRouteLeave(() => (touched.value && !done ? askAbandon() : true));
function warnOnUnload(event: BeforeUnloadEvent): void {
  if (!touched.value || done) return;
  event.preventDefault();
  event.returnValue = ''; // older browsers need it set
}
window.addEventListener('beforeunload', warnOnUnload);
onUnmounted(() => window.removeEventListener('beforeunload', warnOnUnload));
</script>

<template>
  <AppHeader />
  <main class="page">
    <div class="page-header">
      <h1>Do inventory</h1>
    </div>
    <p class="muted">Weigh each bean in its container, or mark it Matches if its stock is right. Skipped and blank rows stay as they are. Nothing is saved until you finish.</p>
    <ScaleBar />

    <p v-if="loading" class="muted" aria-live="polite">Loading beans…</p>
    <p v-else-if="error" class="form-error" role="alert">{{ error }}</p>
    <template v-else>
      <p v-if="containerError" class="form-error" role="alert">Could not load containers. {{ containerError }}</p>
      <p v-if="!rows.length" class="muted">No beans to count.</p>
      <div v-else class="data-actions" role="group" aria-label="Inventory view">
        <button class="btn" :class="oneAtATime ? 'btn-secondary' : 'btn-primary'" type="button" :aria-pressed="!oneAtATime" @click="oneAtATime = false">List</button>
        <button class="btn" :class="oneAtATime ? 'btn-primary' : 'btn-secondary'" type="button" :aria-pressed="oneAtATime" @click="oneAtATime = true">One at a time</button>
      </div>
      <p v-if="oneAtATime" class="muted small" aria-live="polite">Bean {{ step + 1 }} of {{ rows.length }}</p>
      <ul class="rows">
        <li v-for="{ bean, entry } in visibleRows" :key="bean.id" class="card stack" :class="{ skipped: entry.mark === 'skip' }">
          <div class="row-head">
            <strong>{{ title(bean) }}</strong>
            <span v-if="stateLabel(bean)" class="badge">{{ stateLabel(bean) }}</span>
            <span class="muted small">{{ bean.lastCountedAt ? `Last counted ${formatAdded(bean.lastCountedAt)}` : 'Not counted yet' }}</span>
          </div>
          <WeighFields :id="`count-${bean.id}`" :model-value="entry" @update:model-value="entries[bean.id] = $event" :bean="bean" :containers="containers" :containers-disabled="containersLoading || !!containerError" />
          <div class="data-actions">
            <button class="btn btn-secondary" type="button" :aria-pressed="entry.mark === 'matches'" @click="toggle(entry, 'matches')">Matches</button>
            <button class="btn btn-secondary" type="button" :aria-pressed="entry.mark === 'skip'" @click="toggle(entry, 'skip')">Skip</button>
          </div>
        </li>
      </ul>
      <div v-if="oneAtATime" class="data-actions">
        <button class="btn btn-secondary" type="button" :disabled="step === 0" @click="step--">Previous bean</button>
        <button class="btn btn-secondary" type="button" :disabled="step === rows.length - 1" @click="step++">Next bean</button>
      </div>
      <p v-if="problemMessage" class="form-error" role="alert">{{ problemMessage }}</p>
      <p v-if="saveError" class="form-error" role="alert">{{ saveError }}</p>
      <div class="data-actions">
        <button class="btn btn-primary" type="button" :disabled="saving || containersLoading || problemRows.length > 0" @click="finish">
          Finish{{ countedCount ? ` (${countedCount} counted)` : '' }}
        </button>
        <RouterLink class="btn btn-secondary" :to="{ name: 'beans' }">Cancel</RouterLink>
      </div>
    </template>
  </main>

  <ConfirmDialog :open="abandonOpen" title="Abandon this inventory?" @cancel="answerAbandon(false)">
    <p>Nothing you've entered here has been saved, and it will be lost.</p>
    <template #actions>
      <button class="btn btn-danger" type="button" @click="answerAbandon(true)">Abandon inventory</button>
      <button class="btn btn-secondary" type="button" @click="answerAbandon(false)">Keep counting</button>
    </template>
  </ConfirmDialog>
</template>

<style scoped>
.rows {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}
.row-head {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: baseline;
}
.skipped {
  opacity: 0.6;
}
</style>
