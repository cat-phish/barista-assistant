<script setup lang="ts">
// The page after a brew is saved: an AI suggestion for next time, what became
// of the rating reminder, or when a long cold brew is ready. It opens with
// the save and closes with Brew again, and so does its wait for the AI.
import { computed, ref } from 'vue';
import { analysisApi, type Reminder } from '../api/brews';
import type { Drink, Experiment } from '../api/types';
import { useAiAvailable } from '../composables/useAiAvailable';
import { useAnalysis } from '../composables/useAnalysis';
import type { UnsavedValue } from '../composables/useEasySave';
import { usePreferences } from '../composables/usePreferences';
import { formatClock } from '../lib/analysisStatus';
import { formatWhen } from '../lib/format';
import { formatDelay } from '../lib/notifications';
import { useWorkspaceStore } from '../stores/workspace';
import AiNoteField from './AiNoteField.vue';
import AiRequestDialog from './AiRequestDialog.vue';
import AnalysisCard from './AnalysisCard.vue';
import FinishDrinkCard from './FinishDrinkCard.vue';
import UnsavedValues from './UnsavedValues.vue';

export interface SteepStarted {
  at: string;
  reminder: Reminder | null;
  minHours: number | null;
  window: string;
}

const note = defineModel<string>('note', { required: true }); // a one-off note for the AI
const props = defineProps<{
  logId: string | null;
  beanLabel: string;
  drink: Drink | null;
  sizeScale: number;
  sizeLabel: string | null;
  experiment: Experiment | null; // the one this was a cup for
  steepStarted: SteepStarted | null; // a long cold brew: the steep just started
  reminder: 'queued' | 'off' | 'unavailable' | null; // Rate later
  unrated: boolean;
  dueAt: string | null; // an automatic analysis on its way
  unsavedValues: UnsavedValue[]; // mistyped ones easy mode saved it without
}>();
const emit = defineEmits<{ again: [] }>();
const workspaces = useWorkspaceStore();
const aiAvailable = useAiAvailable();
const { prefs, aiHidden } = usePreferences();

// "Sat, Oct 25, 8:00 AM", when the steep window opens.
const readyFrom = computed(() => {
  const s = props.steepStarted;
  return s && s.minHours !== null ? formatWhen(new Date(new Date(s.at).getTime() + s.minHours * 3_600_000).toISOString()) : '';
});
// Settings → AI can keep unrated brews from the AI (the API refuses them).
const aiNeedsRating = computed(() => props.unrated && aiHidden.value.includes('analyzeUnrated'));

// AI suggestion for next time
const { analysis, state: aiState, error: aiError, request: requestAi, awaitAuto: awaitAi } = useAnalysis();
// Auto-analyze queued it (docs/api/analysis.md §8): show it when it lands.
if (workspaces.current && props.logId && props.dueAt) awaitAi(workspaces.current.id, props.logId, null, props.dueAt);
function requestAnalysis(): void {
  const ws = workspaces.current?.id;
  if (ws && props.logId) void requestAi(ws, props.logId, null, note.value.trim() || undefined);
}
const previewing = ref(false);
async function loadPreview() {
  return props.logId ? (await analysisApi.preview(props.logId, note.value.trim() || undefined)).request : null;
}
</script>

<template>
  <section class="card stack saved">
    <h1>{{ steepStarted ? 'Steeping ✓' : 'Brew saved ✓' }}</h1>
    <UnsavedValues v-if="logId" :log-id="logId" :values="unsavedValues" />
    <RouterLink v-if="experiment" class="btn btn-secondary" :to="{ name: 'experiment', params: { id: experiment.id } }">Back to {{ experiment.name }}</RouterLink>
    <!-- A long cold brew: finished and rated later, from the journal. -->
    <template v-if="steepStarted">
      <p v-if="readyFrom" class="muted">Ready from {{ readyFrom }} ({{ steepStarted.window }}).</p>
      <p v-if="steepStarted.reminder === 'queued'" class="muted">We'll remind you when it's ready to filter.</p>
      <p v-else-if="steepStarted.reminder" class="muted small">
        No reminder{{ steepStarted.reminder === 'off' ? ': steep reminders or every notification service are off (Settings → Notifications)' : ": it couldn't be set" }}.
      </p>
      <p v-if="prefs.easyMode && !experiment" class="muted">When it's done, open it in the journal and tap It's ready.</p>
      <p v-else class="muted">When it's done, open it in the journal and tap Finish to add the steep time, yield and how it tasted.</p>
    </template>
    <!-- Rate later: the AI waits for the rating, offered with it on the entry. -->
    <template v-else-if="reminder">
      <p v-if="reminder === 'queued'" class="muted">
        We'll remind you to rate it in {{ formatDelay(prefs.rateReminderMinutes) }}.<template v-if="aiAvailable"> The AI suggestion comes with the rating.</template>
      </p>
      <p v-else class="form-error" role="alert">
        The reminder couldn't be set{{ reminder === 'off' ? ': no notification service is on (Settings → Notifications)' : '' }}. Rate it from the journal when you're ready.
      </p>
    </template>
    <p v-else-if="aiNeedsRating && aiAvailable" class="muted">Rate it in the journal to get an AI suggestion: this workspace only analyzes rated brews.</p>
    <template v-else-if="aiAvailable">
      <p v-if="aiState === 'queued' && dueAt" class="muted" aria-live="polite">
        An AI suggestion for your next brew of {{ beanLabel }} is on its way at {{ formatClock(dueAt) }}. It'll show here and in the journal.
      </p>
      <p v-else-if="aiState !== 'waiting'" class="muted">Want a suggestion for your next brew of {{ beanLabel }}?</p>
      <AiNoteField v-if="aiState === 'idle' || aiState === 'error' || aiState === 'queued'" id="analyze-note" v-model="note" />
      <button v-if="aiState === 'idle' || aiState === 'error' || aiState === 'queued'" :class="['btn', aiState === 'queued' ? 'btn-secondary' : 'btn-primary']" type="button" @click="requestAnalysis">
        {{ aiState === 'queued' ? 'Analyze now' : 'Get AI suggestion' }}
      </button>
      <button v-if="aiState === 'idle' || aiState === 'error' || aiState === 'queued'" class="btn-link small preview-link" type="button" @click="previewing = true">
        Preview what's sent
      </button>
      <p v-if="aiState === 'error'" class="form-error" role="alert">{{ aiError }}</p>
      <p v-if="aiState === 'waiting'" class="muted" aria-live="polite">Analyzing your brew… this usually takes a few seconds.</p>
      <p v-if="aiState === 'slow'" class="muted" aria-live="polite">
        Still working on it. It'll show up in the journal.
      </p>
      <AnalysisCard v-if="analysis" :analysis="analysis" :can-rate="workspaces.canEdit" />
    </template>
  </section>
  <FinishDrinkCard v-if="drink" :drink="drink" :factor="sizeScale" :size-label="sizeLabel" />
  <div class="stack">
    <button class="btn btn-secondary btn-block" type="button" @click="emit('again')">Brew again</button>
    <RouterLink v-if="logId" class="btn btn-secondary btn-block" :to="{ name: 'journal-entry', params: { id: logId } }">
      View in journal
    </RouterLink>
  </div>
  <AiRequestDialog :open="previewing" :load="loadPreview" preview @close="previewing = false" />
</template>

<style scoped>
h1 {
  font-size: 1.5rem;
}
p {
  margin: 0;
}
.small {
  font-size: 0.85rem;
}
.preview-link {
  align-self: flex-start;
}
.saved h1 {
  color: var(--success);
}
</style>
