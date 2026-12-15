<script setup lang="ts">
// Settings → Containers (docs/api/containers.md §3i).
import { computed, onMounted, ref } from 'vue';
import { errorMessage } from '../api/client';
import { containersApi, type Container } from '../api/containers';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import ListControls from '../components/ListControls.vue';
import ListDataBar from '../components/ListDataBar.vue';
import SettingsLayout from '../components/SettingsLayout.vue';
import TableHead from '../components/TableHead.vue';
import { useSelection } from '../composables/useSelection';
import { formatGrams, parseDecimal } from '../lib/format';
import { nameColumn, sortBy, sortColumnOptions, type SortColumns } from '../lib/listSort';
import { useTableColumns, type TableColumn } from '../lib/tableColumns';
import { useWorkspaceStore } from '../stores/workspace';

const workspaces = useWorkspaceStore();
const wsId = () => workspaces.current?.id ?? '';
const containers = ref<Container[]>([]);
const loading = ref(true);
const error = ref('');
const busy = ref(false);
const showArchived = ref(false);
const archivedCount = computed(() => containers.value.filter((c) => c.archivedAt).length);
const columns = {
  name: nameColumn<Container>(),
  weight: { label: 'Empty weight', value: (c) => c.weightGrams, asc: 'Lightest first', desc: 'Heaviest first' },
} satisfies SortColumns<Container>;
const TABLE: TableColumn<keyof typeof columns>[] = [
  { id: 'name', label: 'Name', track: 'minmax(0, 2fr)' },
  { id: 'weight', label: 'Empty weight', track: 'minmax(0, 1fr)', end: true },
];
const table = useTableColumns({ key: 'containers', workspace: wsId, columns: TABLE, sortColumns: columns });
const sort = ref('name_asc');
const sortChoices = sortColumnOptions(columns);
const shown = computed(() => sortBy(containers.value.filter((c) => !c.archivedAt || showArchived.value), sort.value, columns));
const selection = useSelection();
const openId = ref<string | null>(null);

function activateRow(id: string): void {
  if (selection.selecting) selection.toggle(id);
  else if (workspaces.canEdit) openId.value = openId.value === id ? null : id;
}

async function load(): Promise<void> {
  const ws = wsId();
  if (!ws) return;
  error.value = '';
  try {
    containers.value = (await containersApi.list(ws)).containers;
    if (!archivedCount.value) showArchived.value = false;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const formOpen = ref(false);
const editingId = ref<string | null>(null);
const name = ref('');
const weight = ref('');
const formError = ref('');

function openForm(container?: Container): void {
  editingId.value = container?.id ?? null;
  name.value = container?.name ?? '';
  weight.value = container ? formatGrams(container.weightGrams) : '';
  formError.value = '';
  formOpen.value = true;
}

async function save(): Promise<void> {
  formError.value = '';
  const trimmed = name.value.trim();
  if (!trimmed) {
    formError.value = 'Enter a name.';
    return;
  }
  const grams = parseDecimal(weight.value, { min: 0, max: 10000, scale: 2, exclusiveMin: true, exclusiveMax: true });
  if (!grams.ok) {
    formError.value = `Empty weight: ${grams.error}`;
    return;
  }
  busy.value = true;
  try {
    const input = { name: trimmed, weightGrams: grams.value };
    if (editingId.value) await containersApi.update(wsId(), editingId.value, input);
    else await containersApi.create(wsId(), input);
    formOpen.value = false;
    await load();
  } catch (err) {
    formError.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}

async function setArchived(container: Container): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const updated = await containersApi.update(wsId(), container.id, { archived: !container.archivedAt });
    containers.value = containers.value.map((c) => c.id === updated.container.id ? updated.container : c);
    if (!archivedCount.value) showArchived.value = false;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}

const deleting = ref<Container | null>(null);
const deleteError = ref('');
function cancelDelete(): void {
  if (busy.value) return;
  deleting.value = null;
  deleteError.value = '';
}

async function remove(): Promise<void> {
  if (!deleting.value) return;
  busy.value = true;
  deleteError.value = '';
  try {
    await containersApi.remove(wsId(), deleting.value.id);
    deleting.value = null;
    await load();
  } catch (err) {
    deleteError.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <SettingsLayout title="Containers">
    <p class="muted">Record the empty weights of jars, tins and bags you use to store coffee beans.</p>
    <p v-if="loading" class="muted" aria-live="polite">Loading containers…</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>

    <button v-if="workspaces.canEdit && !formOpen && !selection.selecting" class="btn btn-primary add" type="button" :disabled="busy" @click="openForm()">Add container</button>

    <form v-if="workspaces.canEdit && formOpen" class="card stack" @submit.prevent="save">
      <div class="field">
        <label for="container-name">Name<span class="req" aria-hidden="true">*</span></label>
        <input id="container-name" v-model="name" maxlength="100" required aria-required="true" />
      </div>
      <div class="field">
        <label for="container-weight">Empty weight (g)<span class="req" aria-hidden="true">*</span></label>
        <input id="container-weight" v-model="weight" inputmode="decimal" required aria-required="true" />
      </div>
      <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>
      <div class="data-actions">
        <button class="btn btn-primary" type="submit" :disabled="busy">{{ editingId ? 'Save container' : 'Add container' }}</button>
        <button class="btn btn-secondary" type="button" :disabled="busy" @click="formOpen = false">Cancel</button>
      </div>
    </form>

    <template v-if="!loading">
      <ListControls v-if="containers.length" v-model:sort="sort" v-model:show-archived="showArchived" :sort-columns="sortChoices" id-prefix="containers" :archived-count="archivedCount" />
      <ListDataBar list="containers" noun="containers" :selection="containers.length ? selection : undefined" :visible-ids="shown.map((c) => c.id)" @imported="load" />
      <p v-if="!shown.length && !error" class="muted">{{ containers.length ? 'No active containers.' : 'No containers yet.' }}</p>
      <div v-if="shown.length" class="data-table" :style="{ '--cols': table.widths.template }">
        <TableHead v-model:sort="sort" :state="table" />
        <div v-for="container in shown" :key="container.id" class="data-item" :class="{ open: openId === container.id }">
          <component :is="workspaces.canEdit || selection.selecting ? 'button' : 'div'" class="data-row"
            :type="workspaces.canEdit || selection.selecting ? 'button' : undefined"
            :aria-expanded="workspaces.canEdit && !selection.selecting ? openId === container.id : undefined"
            :aria-pressed="selection.selecting ? selection.has(container.id) : undefined"
            @click="activateRow(container.id)">
            <span class="data-td primary">
              <span v-if="selection.selecting" class="tick" aria-hidden="true">{{ selection.has(container.id) ? '☑' : '☐' }}</span>
              {{ container.name }}<span v-if="container.archivedAt" class="muted"> (archived)</span>
            </span>
            <span class="data-td end">{{ formatGrams(container.weightGrams) }} g</span>
          </component>
          <div v-if="workspaces.canEdit && !selection.selecting && openId === container.id" class="data-details">
            <div class="data-actions">
              <button class="btn-link" type="button" :disabled="busy || formOpen" @click="openForm(container)">Edit</button>
              <button class="btn-link" type="button" :disabled="busy || formOpen" @click="setArchived(container)">{{ container.archivedAt ? 'Restore' : 'Archive' }}</button>
              <button class="btn-link" type="button" :disabled="busy || formOpen" @click="deleting = container">Delete</button>
            </div>
          </div>
        </div>
      </div>
    </template>

    <ConfirmDialog :open="deleting !== null" :title="`Delete ${deleting?.name ?? 'container'}?`" @cancel="cancelDelete">
      <p>This will remove the container from the workspace.</p>
      <p v-if="deleteError" class="form-error" role="alert">{{ deleteError }}</p>
      <template #actions>
        <button class="btn btn-danger" type="button" :disabled="busy" @click="remove">Delete</button>
        <button class="btn btn-secondary" type="button" :disabled="busy" @click="cancelDelete">Cancel</button>
      </template>
    </ConfirmDialog>
  </SettingsLayout>
</template>

<style scoped>
div.data-row {
  cursor: default;
}
.add {
  align-self: flex-start;
}
</style>
