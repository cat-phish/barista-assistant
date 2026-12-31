<script setup lang="ts">
// Grinder editor (docs/api/grinders.md §3b), a page of its own like recipes: add
// a grinder, or edit one (route param). Only the name is required.
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import { errorMessage } from '../api/client';
import { type DialChoice, grindersApi, type LearnedOffset, type NewBurrs, type Recalibrate, type SentSettings, type UsualMove } from '../api/grinders';
import AppHeader from '../components/AppHeader.vue';
import CalibrationOffset from '../components/CalibrationOffset.vue';
import DialChangeDialog, { type DialAnswer } from '../components/DialChangeDialog.vue';
import DeleteSection from '../components/DeleteSection.vue';
import GrinderFields from '../components/GrinderFields.vue';
import GrinderLookup from '../components/GrinderLookup.vue';
import NewBurrsDialog from '../components/NewBurrsDialog.vue';
import RecalibrateDialog from '../components/RecalibrateDialog.vue';
import TypicalSettings from '../components/TypicalSettings.vue';
import type { Grinder } from '../api/types';
import { useAiAvailable } from '../composables/useAiAvailable';
import { usePreferences } from '../composables/usePreferences';
import { dropsOffset, type ParsedGrinder, parseDialChange, sentSettings } from '../lib/dialChange';
import { parseDial, restyleSaved, sameDial } from '../lib/dialForm';
import { grinderForm, METHOD_KINDS, parseGrinderForm } from '../lib/equipment';
import { type Dial, hasTurns } from '../lib/grindDial';
import { useWorkspaceStore } from '../stores/workspace';

const props = defineProps<{ id?: string }>(); // set when editing (route param)
const workspaces = useWorkspaceStore();
const aiAvailable = useAiAvailable();
const { settings } = usePreferences();
// As saved (editing only).
const saved = ref<Grinder | null>(null);
const settingsDial = shallowRef<Dial | null>(null); // the dial its settings are written in on the form
const deleteUsage = () => grindersApi.usage(workspaces.current?.id ?? '', props.id ?? '');
const deleteIt = () => grindersApi.remove(workspaces.current?.id ?? '', props.id ?? '');
const router = useRouter();
const editing = computed(() => props.id !== undefined);

const form = ref(grinderForm());
const formDial = computed(() => parseDial(form.value).dial);
// The new dial, when it gives settings saved on the old one another meaning (GRIND-DIAL-20).
const newDial = computed(() => {
  const dial = formDial.value;
  return dial && settingsDial.value && !sameDial(settingsDial.value, dial) ? dial : null;
});
const hasSettings = ref(false); // whether anything is saved on the old one, asked when saving a new dial
const parsed = computed<ParsedGrinder>(() => {
  if (saved.value && newDial.value && hasSettings.value) return parseDialChange(form.value, saved.value);
  const offsetDropped = !!saved.value && dropsOffset(form.value, saved.value);
  return { ...parseGrinderForm(offsetDropped ? { ...form.value, offsetMode: 'learned' } : form.value), askUsual: false, dropsOffset: offsetDropped };
});
// Learned on the saved dial, so not shown beside a new one (docs/specs/features/F-USUAL-GRIND.md).
const usualMoves = ref<UsualMove[]>([]);
const usualLines = computed(() => {
  const grinder = saved.value;
  if (!grinder || newDial.value) return [];
  return usualMoves.value.map(({ method, move }) => {
    const unit = hasTurns(grinder) ? (move === 1 ? ' click' : ' clicks') : '';
    return `You usually move about ${move}${unit} for ${method === 'other' ? 'other methods' : METHOD_KINDS[method].label.toLowerCase()}`;
  });
});
const learnedOffset = ref<LearnedOffset | null>(null); // from the saved dial and typical settings
const asking = ref(false); // the dial change dialog
const recalibrating = ref(false); // the Recalibrate dialog
const changingBurrs = ref(false); // the New burrs dialog
// Both work on what is saved, so changes on the form are saved or dropped first.
const changed = computed(() => !!saved.value && JSON.stringify(form.value) !== JSON.stringify(grinderForm(saved.value)));
const recalibrate = (body: Recalibrate) => grindersApi.recalibrate(workspaces.current?.id ?? '', props.id ?? '', body);
const addBurrs = (body: NewBurrs) => grindersApi.newBurrs(workspaces.current?.id ?? '', props.id ?? '', body);
const lookUp = () => grindersApi.lookup(workspaces.current?.id ?? '', props.id ?? '');
const loading = ref(true);
const saving = ref(false);
const submitted = ref(false);
const error = ref('');

onMounted(async () => {
  const ws = workspaces.current?.id;
  if (!ws) return;
  try {
    if (editing.value) {
      const grinder = (await grindersApi.list(ws)).grinders.find((x) => x.id === props.id);
      if (!grinder) {
        error.value = 'This grinder no longer exists.';
        return;
      }
      saved.value = grinder;
      settingsDial.value = grinder;
      form.value = grinderForm(grinder);
      // Not awaited: the form doesn't wait for it, and works without it.
      grindersApi.usualMoves(ws, grinder.id).then((res) => (usualMoves.value = res.usualMoves)).catch(() => {});
      grindersApi.offset(ws, grinder.id).then((res) => (learnedOffset.value = res)).catch(() => {});
    }
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
});

watch(
  () => [form.value.dialStyle, form.value.clicksPerTurn, form.value.numbersPerTurn, form.value.clicksPerNumber, form.value.numbersBackwards],
  () => {
    if (saved.value && settingsDial.value) settingsDial.value = restyleSaved(form.value, saved.value, settingsDial.value);
  },
);

const previewDial = (choice: DialChoice, sent: SentSettings = {}) => grindersApi.dialPreview(workspaces.current?.id ?? '', props.id ?? '', { ...newDial.value, ...sent, ...choice });
const previewChange = (choice: DialChoice) => previewDial(choice, sentSettings(parsed.value.values ?? {}));
async function saveDial(answer: DialAnswer): Promise<void> {
  await grindersApi.update(workspaces.current?.id ?? '', props.id ?? '', { ...parsed.value.values, ...answer });
  await router.push({ name: 'grinders' });
}

async function save(): Promise<void> {
  submitted.value = true;
  const ws = workspaces.current?.id;
  if (!ws) return;
  saving.value = true;
  error.value = '';
  try {
    if (newDial.value) {
      const { examples, unreadable } = await previewDial({ oldSettings: 'totals' });
      hasSettings.value = examples.length + unreadable.length > 0;
    }
    const values = parsed.value.values;
    if (!values) return;
    if (newDial.value && hasSettings.value) {
      asking.value = true;
      return;
    }
    if (props.id) await grindersApi.update(ws, props.id, values);
    else {
      const { name, ...details } = values;
      await grindersApi.create(ws, name, details);
    }
    await router.push({ name: 'grinders' });
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppHeader />
  <main class="page">
    <div class="page-header">
      <h1>{{ editing ? 'Edit grinder' : 'Add grinder' }}</h1>
    </div>
    <p v-if="loading" class="muted" aria-live="polite">Loading…</p>
    <form v-else class="stack" novalidate @submit.prevent="save">
      <section v-if="saved && workspaces.canEdit && aiAvailable && settings.labelWebLookup" class="card stack lookup">
        <GrinderLookup v-model="form" :name="saved.name" :run="lookUp" />
      </section>
      <section class="card stack">
        <p v-if="!editing" class="muted small">Only the name is needed; the rest helps the AI and is easy to add later.</p>
        <GrinderFields v-model="form" id-prefix="grinder" :errors="parsed.errors" :show-errors="submitted" :usual-moves="usualLines" />
      </section>
      <section class="card stack typical">
        <TypicalSettings v-model="form.typicalRows" :dial="formDial" :errors="parsed.errors.typicalRows ?? {}" :show-errors="submitted" />
      </section>
      <section v-if="saved && (aiAvailable || (!newDial && learnedOffset))" class="card stack offset">
        <CalibrationOffset v-model="form" :learned="newDial ? null : learnedOffset" :turns="form.dialStyle !== 'plain'" :error="parsed.errors.offset" :show-errors="submitted" />
      </section>
      <p v-if="newDial" class="muted small">If this grinder has saved settings, saving asks what they mean on the new dial.<template v-if="parsed.dropsOffset"> Its typed calibration offset goes back to the learned one, unless you type a new one.</template></p>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <p v-else-if="submitted && !parsed.values" class="form-error" role="alert">Fix the highlighted fields to save.</p>
      <div class="buttons">
        <RouterLink class="btn btn-secondary" :to="{ name: 'grinders' }">Cancel</RouterLink>
        <button class="btn btn-primary" type="submit" :disabled="saving">{{ saving ? 'Saving…' : editing ? 'Save grinder' : 'Add grinder' }}</button>
      </div>
    </form>
    <DialChangeDialog
      v-if="saved && newDial"
      :open="asking"
      :grinder="saved"
      :dial="newDial"
      :ask-usual="parsed.askUsual"
      :drops-offset="parsed.dropsOffset"
      :load="previewChange"
      :save="saveDial"
      @cancel="asking = false"
    />
    <template v-if="saved && workspaces.canEdit">
      <section class="card action recalibrate">
        <div>
          <h2>Recalibrate</h2>
          <p class="muted small">Moved the grinder's zero point? Shift its saved settings to match.</p>
          <p v-if="changed" id="recalibrate-changed" class="muted small">Save your changes on this page first.</p>
        </div>
        <button class="btn btn-secondary" type="button" :disabled="changed" :aria-describedby="changed ? 'recalibrate-changed' : undefined" @click="recalibrating = true">Recalibrate</button>
      </section>
      <RecalibrateDialog :open="recalibrating" :grinder="saved" :run="recalibrate" @cancel="recalibrating = false" @done="router.push({ name: 'grinders' })" />
      <section class="card action new-burrs">
        <div>
          <h2>New burrs</h2>
          <p class="muted small">Put other burrs in? Add them as a grinder of their own, since the same setting now grinds differently.</p>
          <p v-if="changed" id="new-burrs-changed" class="muted small">Save your changes on this page first.</p>
        </div>
        <button class="btn btn-secondary" type="button" :disabled="changed" :aria-describedby="changed ? 'new-burrs-changed' : undefined" @click="changingBurrs = true">New burrs</button>
      </section>
      <NewBurrsDialog :open="changingBurrs" :grinder="saved" :save="addBurrs" @cancel="changingBurrs = false" @done="router.push({ name: 'grinders' })" />
    </template>
    <DeleteSection
      v-if="props.id && saved && workspaces.canEdit"
      kind="grinder"
      :name="saved.name"
      :archived="!!saved.archivedAt"
      :load="deleteUsage"
      :remove="deleteIt"
      :back="{ name: 'grinders' }"
    />
  </main>
</template>

<style scoped>
p {
  margin: 0;
}
.small {
  font-size: 0.85rem;
}
.action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  flex-wrap: wrap;
}
h2 {
  font-size: 1rem;
  margin: 0;
}
.buttons {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
