<script setup lang="ts">
// Prep steps on the timer page, before Start (docs/timer_architecture.md §3),
// in the same cards as the brew steps: Done moves on, a timed one has a
// countdown started by a tap. Nothing about them is saved.
import { computed, onUnmounted, ref, watch } from 'vue';
import type { StepFields } from '../api/types';
import { formatTime } from '../lib/format';
import { kettleLine, prepCountdown, prepSide, stepTitle } from '../lib/steps';
import { usePreferences } from '../composables/usePreferences';
import { useStartCue } from '../composables/useStartCue';
import { useWakeLock } from '../composables/useWakeLock';
import { useScaleStore } from '../stores/scale';
import TimerWeight from './TimerWeight.vue';

const props = defineProps<{
  steps: StepFields[];
  skipped: boolean; // Skip all was tapped
  firstStep: { before: string | null; title: string; instruction: string | null; how: string } | null; // of the brew, for Up next
}>();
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

function stopCountdown(): void {
  if (interval) clearInterval(interval);
  interval = null;
  startedAt.value = null;
}
function finishStep(): void {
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
      finishStep();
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
        <TimerWeight :target="null"><span>The brew clock starts with Start</span></TimerWeight>
        <span>{{ count?.small }}</span>
      </div>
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
