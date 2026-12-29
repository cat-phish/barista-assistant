<script setup lang="ts">
// Prep steps on the timer page, before Start (docs/timer_architecture.md §3),
// in the same cards as the brew steps: Done moves on, a timed one has a
// countdown started by a tap. One that records a weight has a box for it, kept by
// Done (docs/specs/features/F-PREP-WEIGH.md); nothing else about them is saved.
import { computed, onUnmounted, ref, watch } from 'vue';
import type { StepFields, StepRecords } from '../api/types';
import { parseGrinderWeights } from '../lib/brewDraft';
import { formatGrams, formatTime } from '../lib/format';
import { grinderRetentionText } from '../lib/grinderRetention';
import { type PrepWeights, prepCountdown, prepSide } from '../lib/prepSteps';
import { kettleLine, STEP_RECORDS, stepTitle } from '../lib/steps';
import { usePreferences } from '../composables/usePreferences';
import { useStartCue } from '../composables/useStartCue';
import { useWakeLock } from '../composables/useWakeLock';
import { useScaleStore } from '../stores/scale';
import PrepWeight from './PrepWeight.vue';
import TimerWeight from './TimerWeight.vue';

const props = defineProps<{
  steps: StepFields[];
  skipped: boolean; // Skip all was tapped
  firstStep: { before: string | null; title: string; instruction: string | null; how: string } | null; // of the brew, for Up next
  weights: PrepWeights | null; // the brew's; null = hidden (Settings → Fields), so no boxes
}>();
const emit = defineEmits<{ (e: 'weighed', records: StepRecords, text: string): void }>();
const done = defineModel<number>('done', { required: true }); // steps.length = all done

const { temperatureUnit } = usePreferences();
const scale = useScaleStore();
const wakeLock = useWakeLock();
const cue = useStartCue();
const startedAt = ref<number | null>(null); // the current step's countdown
const now = ref(Date.now());
let interval: ReturnType<typeof setInterval> | null = null;
const step = computed(() => props.steps[done.value] ?? null);
const count = computed(() => (step.value ? prepCountdown(step.value, startedAt.value, now.value) : null));

// The weight the current step records, as in its box until Done.
const records = computed(() => (props.weights && step.value?.records) || null);
const text = ref('');
const refused = ref(false); // Done was tapped with a weight that isn't valid
watch(done, () => {
  text.value = props.weights && records.value ? props.weights[STEP_RECORDS[records.value].field] : '';
  refused.value = false;
}, { immediate: true });
const checked = computed(() => {
  if (!props.weights || !records.value) return null;
  // Grounds that a later card weighs are still the last brew's, or none.
  const groundsLater = props.steps.slice(done.value + 1).some((s) => s.records === 'grounds_out');
  const { beanIn, groundOut } = props.weights;
  return parseGrinderWeights({ beanIn, groundOut: groundsLater ? '' : groundOut, [STEP_RECORDS[records.value].field]: text.value });
});
const weightError = computed(() => {
  if (!checked.value) return '';
  const { groundOut, errors } = checked.value;
  // On Beans in, only what this box can fix: not grounds that aren't a number.
  if (records.value === 'beans_in') return errors.beanIn ?? (groundOut === null ? '' : (errors.groundOut ?? ''));
  return errors.groundOut ?? '';
});
const retention = computed(() => (records.value === 'grounds_out' && checked.value ? grinderRetentionText(checked.value.beanIn, checked.value.groundOut) : ''));

function stopCountdown(): void {
  if (interval) clearInterval(interval);
  interval = null;
  startedAt.value = null;
}
function finishStep(): void {
  if (records.value) {
    refused.value = !!weightError.value;
    if (refused.value) return;
    emit('weighed', records.value, text.value.trim());
  }
  stopCountdown();
  done.value = Math.min(done.value + 1, props.steps.length);
}
function startCountdown(): void {
  cue.unlock();
  wakeLock.hold();
  now.value = Date.now();
  startedAt.value = now.value;
  interval = setInterval(() => {
    now.value = Date.now();
    if (count.value?.left === 0) {
      cue.play();
      // Weighing can take longer than the countdown: that waits for Done, at 0:00.
      if (!records.value) finishStep();
      else if (interval) clearInterval(interval);
    }
  }, 250);
}
watch(() => props.skipped, stopCountdown);
onUnmounted(stopCountdown);
</script>

<template>
  <div class="step-card side" aria-label="Previous step">
    <span class="label">Previous</span>
    <span class="side-text" :class="{ none: done === 0 }">
      <template v-if="done > 0">{{ prepSide(steps[done - 1]!) }} · {{ skipped ? 'skipped' : 'done' }}</template>
      <template v-else>None</template>
    </span>
  </div>

  <div class="step-card current" :class="{ 'phase-done': !step }" aria-label="Current step">
    <template v-if="step">
      <span class="label">Prep {{ done + 1 }} of {{ steps.length }} · before the brew</span>
      <p v-if="step.noteBefore" class="step-note before">{{ step.noteBefore }}</p>
      <div class="main-row">
        <h3 :class="{ long: stepTitle(step).length > 22 }" aria-live="polite">{{ stepTitle(step) }}</h3>
        <span class="count" aria-live="off">{{ count?.big }}</span>
      </div>
      <div class="sub-row">
        <TimerWeight v-if="weights && records === 'beans_in'" :target="weights.doseGrams"><span>{{ text || '–' }} / {{ formatGrams(weights.doseGrams) }} g</span></TimerWeight>
        <TimerWeight v-else :target="null"><span>The brew clock starts with Start</span></TimerWeight>
        <span>{{ count?.small }}</span>
      </div>
      <PrepWeight v-if="records" :key="done" v-model="text" :label="STEP_RECORDS[records].label" :error="refused ? weightError : ''" :hint="retention" />
      <p v-if="step.kettleSetC !== null" class="kettle-row">{{ kettleLine(step, temperatureUnit) }}</p>
      <p v-if="step.noteAfter" class="step-note after">Then: {{ step.noteAfter }}</p>
      <div class="step-actions">
        <button v-if="step.durationSec && startedAt === null" class="btn tap due" type="button" @click="startCountdown">
          Start {{ formatTime(step.durationSec) }}
        </button>
        <button class="btn tap" type="button" @click="finishStep">Done</button>
      </div>
    </template>
    <template v-else>
      <span class="label">Prep {{ skipped ? 'skipped' : 'done' }}</span>
      <h3 aria-live="polite">Ready</h3>
      <div class="step-metrics">
        <span class="value">Start the brew when you're ready</span>
      </div>
      <div v-if="scale.attached" class="value"><TimerWeight :target="null" /></div>
    </template>
    <div class="progress" aria-hidden="true"><span :style="{ width: `${(step ? (count?.progress ?? 0) : 1) * 100}%` }" /></div>
  </div>

  <div class="step-card side" aria-label="Next step">
    <span class="label">Up next</span>
    <span class="side-text" :class="{ none: !steps[done + 1] && !firstStep }">
      <template v-if="steps[done + 1]">{{ prepSide(steps[done + 1]!) }}</template>
      <template v-else-if="firstStep">
        <template v-if="firstStep.before">{{ firstStep.before }} → </template>{{ firstStep.title }}<template v-if="firstStep.instruction"> · <strong>{{ firstStep.instruction }}</strong></template> · {{ firstStep.how }}
      </template>
      <template v-else>None</template>
    </span>
  </div>
</template>

<style scoped src="./timerCards.css"></style>
