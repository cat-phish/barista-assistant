<script setup lang="ts">
// Brew problems (docs/api/brew-problems.md §6b), one tab of Bar setup: the
// brew form's "What went wrong" checklist, in this order. Reorder here; add,
// edit (name, where it's offered), archive/restore and delete on
// BrewProblemFormView.
import { computed, onMounted, ref } from 'vue';
import { VueDraggable } from 'vue-draggable-plus';
import ReorderHandle from '../components/ReorderHandle.vue';
import { errorMessage } from '../api/client';
import { brewProblemsApi } from '../api/brewProblems';
import { brewersApi } from '../api/brewers';
import type { Brewer, BrewProblem } from '../api/types';
import AppHeader from '../components/AppHeader.vue';
import SetupTabs from '../components/SetupTabs.vue';
import { offeredLabel } from '../lib/prepTools';
import ListDataBar from '../components/ListDataBar.vue';
import { useAiAvailable } from '../composables/useAiAvailable';
import { useReorder } from '../composables/useReorder';
import { useSelection } from '../composables/useSelection';
import { useWorkspaceStore } from '../stores/workspace';

const workspaces = useWorkspaceStore();
const aiAvailable = useAiAvailable();
const problems = ref<BrewProblem[]>([]);
const brewers = ref<Brewer[]>([]); // for the badges' brewer names
const loading = ref(true);
const error = ref('');
const showArchived = ref(false);

const archivedCount = computed(() => problems.value.filter((t) => t.archivedAt).length);
const shown = computed(() => problems.value.filter((t) => !t.archivedAt || showArchived.value));

async function load(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  try {
    const [list, b] = await Promise.all([brewProblemsApi.list(ws), brewersApi.list(ws)]);
    problems.value = list.problems;
    brewers.value = b.brewers;
    if (archivedCount.value === 0) showArchived.value = false;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const busy = ref(false);
// Hidden archived items keep their slots and go in every save.
const reorderDisabled = computed(() => busy.value || !workspaces.canEdit || selection.selecting);
const { announcement: moveAnnouncement, onDragUpdate, move } = useReorder({
  items: problems,
  visible: () => shown.value,
  disabled: () => reorderDisabled.value || !workspaces.current,
  async save(next) {
    busy.value = true;
    error.value = '';
    try {
      problems.value = (await brewProblemsApi.reorder(workspaces.current?.id ?? '', next.map((item) => item.id))).problems;
      return true;
    } catch (err) {
      error.value = errorMessage(err);
      return false;
    } finally {
      busy.value = false;
    }
  },
});

// Select mode for exporting some problems (components/ExportBar.vue).
const selection = useSelection();
</script>

<template>
  <AppHeader />
  <main class="page wide">
    <div class="page-header">
      <h1>Bar setup</h1>
    </div>
    <SetupTabs />
    <p class="muted intro">What can go wrong while brewing, ticked on each brew in this order. Each shows on the brews it's offered for: every brew, or chosen methods and brewers<template v-if="aiAvailable">; the AI sees what you ticked</template>.</p>

    <p v-if="loading" class="muted" aria-live="polite">Loading problems…</p>
    <template v-else>
      <section class="card stack problems-card" aria-labelledby="problems-title" :inert="busy">
        <div class="head">
          <h2 id="problems-title">Brew problems</h2>
          <label v-if="archivedCount > 0" class="checkbox">
            <input v-model="showArchived" type="checkbox" :disabled="busy" />
            Show archived ({{ archivedCount }})
          </label>
        </div>
        <ListDataBar list="brew_problems" noun="brew problems" :selection="selection" :visible-ids="shown.map((t) => t.id)" @imported="load()" />
        <p v-if="workspaces.canEdit && shown.length > 1" class="muted small">Drag ⠿ to reorder, or use the arrow buttons.</p>
        <span class="visually-hidden" aria-live="polite">{{ moveAnnouncement }}</span>
        <VueDraggable v-if="shown.length" ref="reorder-list" :model-value="shown" tag="ol" class="problems"
          handle=".reorder-handle" :animation="150" ghost-class="drag-ghost"
          :disabled="reorderDisabled" :custom-update="onDragUpdate">
          <li v-for="(t, i) in shown" :key="t.id" :data-reorder-id="t.id">
            <div class="row">
              <div class="row-controls">
                <ReorderHandle v-if="workspaces.canEdit" :name="t.name" :disabled="reorderDisabled" @move="move(i, $event)" />
                <input v-if="selection.selecting" type="checkbox" :checked="selection.has(t.id)" :aria-label="`Select ${t.name}`" @change="selection.toggle(t.id)" />
              </div>
              <div class="details">
                <span class="name" :class="{ muted: t.archivedAt }">{{ t.name }}<template v-if="t.archivedAt"> (archived)</template></span>
                <span class="badge">{{ offeredLabel(t, brewers) }}</span>
              </div>
              <div v-if="workspaces.canEdit" class="actions">
                <button class="btn-link" type="button" :disabled="reorderDisabled || i === 0" :aria-label="`Move ${t.name} up`" @click="move(i, -1)">↑</button>
                <button class="btn-link" type="button" :disabled="reorderDisabled || i === shown.length - 1" :aria-label="`Move ${t.name} down`" @click="move(i, 1)">↓</button>
                <RouterLink class="btn-link" :to="{ name: 'brew-problem-edit', params: { id: t.id } }">Edit</RouterLink>
              </div>
            </div>
          </li>
        </VueDraggable>
        <p v-else class="muted small">No brew problems yet.</p>
        <RouterLink v-if="workspaces.canEdit" class="btn btn-secondary add" :to="{ name: 'brew-problem-new' }">Add problem</RouterLink>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      </section>
    </template>
  </main>
</template>

<style scoped>
.drag-ghost { opacity: 0.35; }
h2 {
  font-size: 1.1rem;
  margin: 0;
}
p {
  margin: 0;
}
.intro {
  margin-top: calc(-1 * var(--space-2));
}
.small {
  font-size: 0.85rem;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  flex-wrap: wrap;
}
.problems {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.problems-card {
  container-type: inline-size;
}
.row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-2);
}
.row-controls,
.actions {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  align-self: start;
}
.actions {
  white-space: nowrap;
}
.details {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
}
.details .badge {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
@container (max-width: 32rem) {
  .row {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .actions {
    grid-column: 1 / -1;
    justify-self: end;
  }
}
.add {
  align-self: flex-start;
}
.name {
  padding-top: calc((var(--tap) - 1lh) / 2);
  overflow-wrap: anywhere;
}
</style>
