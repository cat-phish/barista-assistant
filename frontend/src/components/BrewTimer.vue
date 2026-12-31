<script setup lang="ts">
// The brew timer for every recipe (docs/timer_architecture.md §3):
//  - Never increments a counter: elapsed = Date.now() - startTime, recomputed
//    in a requestAnimationFrame loop. Holds a screen wake lock while running.
//  - Steps run back to back (brewSchedule): each moves on after its time, on
//    Next, or (espresso) at First drop. A timed step can be held: its
//    countdown stops (the brew clock doesn't) until Resume or Next. Taps,
//    "Log it" and holds become marks, emitted with the time on Finish & Save.
//  - Previous / Current / Up next cards with the same structure for every
//    step, so the layout doesn't jump. No steps = plain stopwatch.
//  - Prep steps (docs/api/recipes.md §5) come first, in the same cards
//    (TimerPrep.vue). The clock can't start until they're done or skipped.
import { computed, onUnmounted, ref, watch } from 'vue';
import type { FlowUnit, MachineCapabilities, Mark, MethodKind, StartTrigger, StepFields, StepRecords } from '../api/types';
import { formatTime } from '../lib/format';
import { formatFinishOffset } from '../lib/finishOffset';
import { formatTemp, round1, type ShotUnit } from '../lib/units';
import { usePreferences } from '../composables/usePreferences';
import { useStartCue } from '../composables/useStartCue';
import { useStartDelay } from '../composables/useStartDelay';
import { useWakeLock } from '../composables/useWakeLock';
import { useScaleStore } from '../stores/scale';
import TimerPrep from './TimerPrep.vue';
import TimerWeight from './TimerWeight.vue';
import { startDelayFor } from '../lib/startDelay';
import { includesLift, TRIGGER_WAITS } from '../lib/startTrigger';
import type { PrepWeights } from '../lib/prepSteps';
import { firstDropVerdict, formatMark, heldSec, withMark } from '../lib/marks';
import { latestTarget } from '../lib/pourRate';
import {
  brewSchedule,
  finishStatus,
  formatFinishWindow,
  machineNote,
  nextTempChange,
  pourAmounts,
  kettleLine,
  pourStyleLine,
  stepInstruction,
  stepTitle,
  STEP_TYPES,
} from '../lib/steps';

const { temperatureUnit, prefs } = usePreferences();
const scale = useScaleStore();
const props = defineProps<{
  recipeName: string;
  beanName: string;
  amountsLine: string; // "15 g → 250 g · 1:16.7" (lib/format.ts timerAmounts)
  steps: StepFields[];
  espresso: boolean;
  methodKind: MethodKind | null;
  flowUnit: FlowUnit;
  expectedFinishMinSec: number | null;
  expectedFinishMaxSec: number | null;
  firstDropWindow: { min: number; max: number } | null;
  machine: MachineCapabilities | null; // the espresso brewer's controls
  waterTempC: number | null; // the brew's, until a step sets one
  plannedShotGrams: number | null; // espresso: the weight to reach when a step has none
  shotUnit?: ShotUnit; // what that is shown in (easy mode by volume: ml)
  pourTargets?: Array<number | null>; // each step's target pour rate in this brew, unrounded (lib/pourRate.ts)
  prepSteps?: StepFields[]; // done before Start, off the brew clock
  prepWeights?: PrepWeights | null; // for the ones that record a weight; null: hidden, so they're plain steps
  finishOffsetSec?: number; // taken off (negative: added to) the time by the brew page at Finish & Save (lib/finishOffset.ts)
  startTrigger?: StartTrigger; // the recipe's, its brewer's or this device's (lib/startTrigger.ts); filter brews only
}>();

const emit = defineEmits<{
  (e: 'complete', actualTimeSec: number, marks: Mark[], scaleGrams: number | null): void; // scaleGrams: the scale's final weight
  (e: 'prepWeight', records: StepRecords, text: string): void; // Done on a prep step that records one
}>();

scale.openTimer();
const isRunning = ref(false);
const startTime = ref(0);
const elapsedMs = ref(0);
const marks = ref<Mark[]>([]);
let animationFrameId: number | null = null;
const wakeLock = useWakeLock();
const cue = useStartCue();
let delayedStart = false;
const startDelay = useStartDelay((at) => {
  startTime.value = at;
  elapsedMs.value = Math.max(0, Date.now() - at);
  isRunning.value = true;
  if (delayedStart) cue.play();
  void scale.startTimer(props.espresso ? 0.1 : 1);
  animationFrameId = requestAnimationFrame(tick);
});
const countingDown = computed(() => startDelay.remaining.value > 0);
const configuredDelay = computed(() => startDelayFor(prefs.value, props.methodKind));

// Counting down or brewing: the header gives its room to the current step.
const started = computed(() => isRunning.value || countingDown.value || elapsedMs.value > 0);
const prep = computed(() => props.prepSteps ?? []);
const prepDone = ref(0); // prep.length = all done
const prepSkipped = ref(false);
const prepLeft = computed(() => prepDone.value < prep.value.length);
function skipPrep(): void {
  prepSkipped.value = true;
  prepDone.value = prep.value.length;
}

const elapsedSec = computed(() => elapsedMs.value / 1000);
const formattedTime = computed(() => formatTime(Math.floor(elapsedSec.value)));
const phase = computed(() =>
  brewSchedule(props.steps, elapsedSec.value, marks.value, { firstDropMax: props.firstDropWindow?.max ?? null, finishMax: props.expectedFinishMaxSec }),
);
const amounts = computed(() => pourAmounts(props.steps));
// A typed pour rate as this brew needs it; a worked-out one shows only in the readout.
const rateTarget = (index: number) => props.pourTargets?.[index] ?? null;
function pourLine(index: number, withRate = true): string | null {
  const { pourStyle, pourRateGs } = props.steps[index]!;
  return pourStyleLine({ pourStyle, pourRateGs: withRate && pourRateGs !== null ? round1(rateTarget(index) ?? pourRateGs) : null });
}
// The bigger readout (F-POUR-RATE), for filter brews with a scale: its target, the
// latest pour's, which stays after that pour so a late one can still be finished.
const weighed = computed(() => props.methodKind === 'filter' && scale.attached);
const readout = computed(() => {
  const p = phase.value;
  if (!weighed.value || p.kind === 'idle') return null;
  return latestTarget(props.steps, p.kind === 'step' ? p.index : props.steps.length - 1);
});
const progress = computed(() => {
  const p = phase.value;
  if (p.kind === 'idle') return 0;
  if (p.kind === 'done') return 1;
  if (p.to === null || p.to <= p.from) return 0;
  return Math.min(1, Math.max(0, (elapsedSec.value - p.from) / (p.to - p.from)));
});
const finishNote = computed(() => finishStatus(props.expectedFinishMinSec, props.expectedFinishMaxSec, elapsedSec.value));
const finishLate = computed(() => props.expectedFinishMaxSec !== null && elapsedSec.value > props.expectedFinishMaxSec);

const prevIndex = computed(() => (phase.value.kind === 'idle' ? null : phase.value.prevIndex));
const nextIndex = computed(() => (phase.value.kind === 'step' ? phase.value.nextIndex : null));
const stepEnd = (index: number) => marks.value.find((m) => m.kind === 'step_end' && m.stepOrder === index + 1)?.atSec ?? null;
const stepHeld = (index: number) => heldSec(marks.value, index + 1, elapsedSec.value);
// Timed steps can be held (docs/timer_architecture.md §3); tap and first-drop
// steps wait anyway, and an instant step is gone in a moment.
const holdable = computed(() => {
  const p = phase.value;
  return isRunning.value && p.kind === 'step' && (p.step.advance === 'auto' || p.step.advance === 'auto_log') && !!p.step.durationSec;
});

// Previous / Up next: the instruction (shown bold) between the step's name and
// its length: "Pour · **Pour to 210 g (+90)** · 0:30", "Soak · **Pump off** · 0:10".
// The pour style joins the instruction ("Pour to 145 g (+25) · Laminar"); Up
// next starts with the step's note before, so you get ready for it. The first
// pour leaves out its "(+50)", the same as its pour-to, to stay on one line.
function sideParts(index: number): { before: string | null; title: string; instruction: string | null; how: string } {
  const step = props.steps[index]!;
  const how = step.advance === 'first_drop' ? 'until first drop' : step.advance === 'tap' ? 'until you tap' : step.durationSec === null ? 'until done' : formatTime(step.durationSec);
  const added = amounts.value[index] ?? null;
  const parts = [stepInstruction(step, added === step.targetWaterGrams ? null : added, props.flowUnit, temperatureUnit.value), pourLine(index)].filter((p): p is string => p !== null);
  return { before: step.noteBefore, title: stepTitle(step), instruction: parts.length ? parts.join(' · ') : null, how };
}
const firstSide = computed(() => (props.steps.length ? sideParts(0) : null));
const prevSide = computed(() => (prevIndex.value !== null ? sideParts(prevIndex.value) : null));
const nextSide = computed(() => (nextIndex.value !== null ? sideParts(nextIndex.value) : null));
// The current card's big line: what to do, or for a step that only changes the
// temperature, that. The step's name goes under it. tempShown: it says the
// step's temperature, so the label needn't.
const currentLine = computed(() => {
  const p = phase.value;
  if (p.kind !== 'step') return null;
  const instruction = stepInstruction(p.step, p.amount, props.flowUnit, temperatureUnit.value);
  // A step with nothing else to do but set the kettle says that big.
  const kettle = kettleLine(p.step, temperatureUnit.value);
  const line = instruction ?? kettle;
  return {
    big: line ?? stepTitle(p.step),
    small: line ? stepTitle(p.step) : '',
    tempShown: p.step.targetWaterGrams !== null,
    kettle: instruction !== null ? kettle : null, // its own row, under the big line
    pour: pourLine(p.index, readout.value === null),
  };
});
// Up next's callout. A recipe that ever changes temperature keeps its space,
// so the cards don't jump when it comes and goes.
const tempChange = (index: number) => nextTempChange(props.steps, index, props.waterTempC, temperatureUnit.value);
// The next step's kettle setting goes in the same callout: "set kettle to 92 °C".
const nextKettle = (index: number) => {
  const next = props.steps[index + 1];
  return next ? kettleLine(next, temperatureUnit.value) : null;
};
const nextTemp = computed(() => (phase.value.kind === 'step' ? tempChange(phase.value.index) : null));
const nextKettleText = computed(() => (phase.value.kind === 'step' ? nextKettle(phase.value.index) : null));
const tempChanges = computed(() => props.steps.some((_, i) => tempChange(i) !== null || nextKettle(i) !== null));
// "1:22", or "≈ 1:22" when the current step has no fixed end (it waits for a tap).
const nextStarts = computed(() => {
  const p = phase.value;
  if (p.kind !== 'step') return null;
  if (p.end !== null) return formatTime(Math.round(p.end));
  return p.guideEnd === null ? null : `≈ ${formatTime(Math.round(p.guideEnd))}`;
});

// Right-hand side of the current card: a countdown when the step has an end
// (or a guide), with a small line under it; otherwise how it ends.
const countdown = computed((): { big: string; small: string } => {
  const p = phase.value;
  if (p.kind !== 'step') return { big: '', small: '' };
  const left = (at: number) => formatTime(Math.max(0, Math.ceil(at - elapsedSec.value)));
  if (p.step.advance === 'first_drop') return { big: 'At first drop', small: '' };
  if (p.step.advance === 'tap') {
    if (p.due) return { big: 'Tap Next', small: 'when ready' };
    return p.guideEnd !== null ? { big: left(p.guideEnd), small: 'left (guide)' } : { big: 'Tap Next', small: 'when ready' };
  }
  if (p.holding && p.guideEnd !== null) return { big: left(p.guideEnd), small: `Held · +${formatTime(Math.floor(p.held))}` };
  if (p.end === null) return { big: 'Until done', small: 'tap Finish' };
  return { big: left(p.end), small: p.held >= 1 ? `left · held ${formatTime(Math.floor(p.held))}` : 'left' };
});

const firstDropAt = computed(() => marks.value.find((m) => m.kind === 'first_drop')?.atSec ?? null);
const firstDropText = computed(() => {
  const at = firstDropAt.value;
  if (at === null) return null;
  const verdict = firstDropVerdict(at, props.firstDropWindow);
  return `First drop ${formatMark(at)}${verdict ? ` · ${verdict}` : ''}`;
});
const firstDropTarget = computed(() => (props.firstDropWindow ? formatFinishWindow(props.firstDropWindow.min, props.firstDropWindow.max) : null));

function record(kind: Mark['kind'], stepOrder: number | null = null): void {
  if (!isRunning.value) return;
  marks.value = withMark(marks.value, kind, Math.max(0, Date.now() - startTime.value) / 1000, stepOrder);
}

const tick = () => {
  if (!isRunning.value) return;
  elapsedMs.value = Math.max(0, Date.now() - startTime.value);
  animationFrameId = requestAnimationFrame(tick);
};

const startTimer = () => {
  if (isRunning.value) return;
  if (countingDown.value || scale.waiting) return startNow();
  if (wait.value) return void scale.tareAndWait(wait.value.meets, startNow);
  delayedStart = configuredDelay.value !== 0;
  // Unlock audio in the user's tap, rather than the countdown callback.
  if (delayedStart) cue.unlock();
  wakeLock.hold();
  startDelay.start(configuredDelay.value);
};

// Start now, or the pour or lift the scale waited for: that is the cue, so no
// delay, beep or vibration.
function startNow(): void {
  delayedStart = false;
  cue.close();
  startDelay.start(0);
}
// The main button tares and waits for the trigger (F-SCALE-START), instead of Start.
const trigger = computed(() => (props.methodKind === 'filter' ? (props.startTrigger ?? 'button') : 'button'));
const wait = computed(() => (trigger.value !== 'button' && scale.status === 'connected' && !scale.tareFailed ? TRIGGER_WAITS[trigger.value] : null));
const lifts = computed(() => includesLift(trigger.value));
const mainLabel = computed(() => {
  if (countingDown.value || scale.waiting) return 'Start now';
  if (wait.value) return wait.value.button;
  return props.espresso ? 'Start shot' : 'Start brew';
});
// Nobody touches the screen while waiting.
watch(() => scale.waiting, (waiting) => {
  if (waiting) wakeLock.hold();
  else if (!started.value) void wakeLock.release();
});

const finishBrew = async () => {
  isRunning.value = false;
  const scaleGrams = scale.stopTimer();
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  elapsedMs.value = Math.max(0, Date.now() - startTime.value); // exact at the moment of the tap
  await wakeLock.release();
  const seconds = Math.floor(elapsedMs.value / 1000);
  // A mark can't be after the saved (whole-second) time.
  emit('complete', seconds, marks.value.map((m) => ({ ...m, atSec: Math.min(m.atSec, seconds) })), scaleGrams);
};

onUnmounted(() => {
  startDelay.cancel();
  scale.stopTimer();
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
});
</script>

<template>
  <div class="timer-container" :class="{ started }">
    <!-- Gone once the brew starts: the current step gets the room (§3 layout). -->
    <header v-if="!started" class="timer-header">
      <h2>{{ recipeName }}</h2>
      <p>{{ beanName }}</p>
      <p v-if="amountsLine" class="amounts">{{ amountsLine }}</p>
    </header>

    <!-- Prep steps before Start, in the same cards as the brew steps. -->
    <TimerPrep v-if="prep.length && !started" v-model:done="prepDone" :steps="prep" :skipped="prepSkipped" :first-step="firstSide" :weights="prepWeights ?? null" @weighed="(records, text) => emit('prepWeight', records, text)" />
    <template v-else-if="!countingDown && phase.kind !== 'idle'">
      <div class="step-card side" :class="{ 'one-line': weighed }" aria-label="Previous step">
        <span class="label">Previous</span>
        <span class="side-text" :class="{ none: prevIndex === null }">
          <template v-if="prevIndex !== null && prevSide">
            {{ prevSide.title }}<template v-if="prevSide.instruction"> · <strong>{{ prevSide.instruction }}</strong></template> · {{ prevSide.how }}<template v-if="stepHeld(prevIndex) >= 1"> · held {{ formatTime(Math.floor(stepHeld(prevIndex))) }}</template><template v-if="stepEnd(prevIndex) !== null"> · ended {{ formatMark(stepEnd(prevIndex)!) }}</template>
          </template>
          <template v-else>None</template>
        </span>
      </div>

      <!-- Same structure for every step so the layout doesn't jump. -->
      <div
        class="step-card current"
        :class="phase.kind === 'step' ? { waiting: STEP_TYPES[phase.step.stepType].waiting, due: phase.due, holding: phase.holding } : 'phase-done'"
        aria-label="Current step"
      >
        <template v-if="phase.kind === 'step'">
          <span class="label">
            Step {{ phase.index + 1 }} of {{ steps.length }} · {{ (scale.attached && currentLine?.small) || STEP_TYPES[phase.step.stepType].label }}<template v-if="phase.step.targetTempC !== null && !currentLine?.tempShown"> · {{ formatTemp(phase.step.targetTempC, temperatureUnit) }}</template>
          </span>
          <!-- What to do is the big line; the step's name is the small one under it.
               With a scale, its weight goes there and the name in the label above; on
               a filter brew, from the first pour on, the weight and rate are big and
               what to do goes under them. The card gets no taller. The notes go above and
               below what to do: "Open switch" / pour / "Close switch". -->
          <p v-if="phase.step.noteBefore && readout === null" class="step-note before">{{ phase.step.noteBefore }}</p>
          <template v-if="readout !== null">
            <div class="main-row readout">
              <TimerWeight big whole :target="readout" :rate-target="rateTarget(phase.index)" :lifts="lifts" />
              <span class="time-left">
                <span class="count" :class="{ text: !/^\d/.test(countdown.big) }" aria-live="off">{{ countdown.big }}</span>
                <span>{{ countdown.small }}</span>
              </span>
            </div>
            <p v-if="phase.step.noteBefore" class="step-note before">{{ phase.step.noteBefore }}</p>
            <h3 class="instruction" aria-live="polite">{{ currentLine?.big }}</h3>
          </template>
          <template v-else>
            <div class="main-row">
              <h3 :class="{ long: (currentLine?.big.length ?? 0) > 22 }" aria-live="polite">{{ currentLine?.big }}</h3>
              <span class="count" :class="{ text: !/^\d/.test(countdown.big) }" aria-live="off">{{ countdown.big }}</span>
            </div>
            <div class="sub-row">
              <TimerWeight :whole="!espresso" :target="phase.step.targetWaterGrams ?? plannedShotGrams" :target-unit="espresso ? shotUnit : 'g'" :lifts="lifts"><span>{{ currentLine?.small }}</span></TimerWeight>
              <span>{{ countdown.small }}</span>
            </div>
          </template>
          <p v-if="currentLine?.kettle" class="kettle-row">{{ currentLine.kettle }}</p>
          <p v-if="currentLine?.pour" class="pour-row">{{ currentLine.pour }}</p>
          <p v-if="phase.step.noteAfter" class="step-note after">Then: {{ phase.step.noteAfter }}</p>
          <p v-if="machineNote(phase.step, machine)" class="machine-note">{{ machineNote(phase.step, machine) }}</p>
          <button v-if="isRunning && phase.step.advance === 'tap'" class="btn tap" :class="{ due: phase.due }" type="button" @click="record('step_end', phase.index + 1)">
            Next
          </button>
          <p v-if="holdable && !phase.holding && phase.step.advance === 'auto_log' && stepEnd(phase.index) !== null" class="logged">Logged at {{ formatMark(stepEnd(phase.index)!) }}</p>
          <!-- Held: Resume carries on with the time left; Next ends the step now. -->
          <div v-if="holdable && phase.holding" class="step-actions">
            <button class="btn tap due" type="button" @click="record('step_resume', phase.index + 1)">Resume</button>
            <button class="btn tap" type="button" @click="record('step_end', phase.index + 1)">Next</button>
          </div>
          <div v-else-if="holdable" class="step-actions">
            <button v-if="phase.step.advance === 'auto_log' && stepEnd(phase.index) === null" class="btn tap" type="button" @click="record('step_end', phase.index + 1)">Log it</button>
            <button class="btn tap hold" type="button" @click="record('step_hold', phase.index + 1)">Hold</button>
          </div>
        </template>
        <template v-else>
          <span class="label">All steps done</span>
          <div v-if="readout !== null" class="main-row readout"><TimerWeight big whole :target="readout" :lifts="lifts" /></div>
          <h3 :class="{ instruction: readout !== null }" aria-live="polite">{{ espresso ? 'Finishing the shot' : 'Drawdown / finishing' }}</h3>
          <div class="step-metrics">
            <span class="value">Last step ended {{ formatTime(Math.round(phase.from)) }}</span>
            <span class="value right">{{ formatFinishWindow(expectedFinishMinSec, expectedFinishMaxSec) ?? '' }}</span>
          </div>
          <div v-if="scale.attached && readout === null" class="value"><TimerWeight :whole="!espresso" :target="plannedShotGrams" :target-unit="shotUnit" :lifts="lifts" /></div>
        </template>
        <div class="progress" aria-hidden="true"><span :style="{ width: `${progress * 100}%` }" /></div>
      </div>

      <div class="step-card side" aria-label="Next step">
        <span class="label">Up next</span>
        <span class="side-text" :class="{ none: nextIndex === null }">
          <template v-if="nextSide">
            <template v-if="nextSide.before">{{ nextSide.before }} → </template>{{ nextSide.title }}<template v-if="nextSide.instruction"> · <strong>{{ nextSide.instruction }}</strong></template> · {{ nextSide.how }}<template v-if="nextStarts"> · at {{ nextStarts }}</template>
          </template>
          <template v-else>None</template>
        </span>
        <p v-if="tempChanges" class="temp-change" :class="{ off: !nextTemp && !nextKettleText }" aria-live="polite">
          <template v-if="nextTemp">Next step {{ nextTemp.next }}<template v-if="nextTemp.now"> (now {{ nextTemp.now }})</template></template>
          <template v-if="nextTemp && nextKettleText"> · </template>
          <template v-if="nextKettleText">Next: {{ nextKettleText.charAt(0).toLowerCase() + nextKettleText.slice(1) }}</template>
        </p>
      </div>
    </template>
    <!-- No step card (no steps, or the start countdown): the weight on its own. -->
    <div v-else-if="scale.attached" class="value alone"><TimerWeight :whole="!espresso" :target="plannedShotGrams" :target-unit="shotUnit" :lifts="lifts" /></div>
    <!-- Steps first (they say what to do), then the buttons, then the clock. -->
    <div class="controls">
      <p v-if="scale.timerStuck" class="machine-note" role="status">Switch the scale to timing mode to run its timer.</p>
      <div v-if="prepLeft" class="step-actions">
        <button class="btn primary" type="button" disabled>Prep {{ prepDone }}/{{ prep.length }} done</button>
        <button class="btn tap" type="button" @click="skipPrep">Skip all</button>
      </div>
      <button v-else-if="!isRunning && elapsedMs === 0" @click="startTimer" class="btn primary" :disabled="!!wait && !countingDown && scale.taring">{{ mainLabel }}</button>
      <!-- The offset in the label, not a line of its own, so nothing moves (§3 layout). -->
      <button v-else-if="isRunning" @click="finishBrew" class="btn success">Finish & Save<span v-if="finishOffsetSec" class="offset"> · {{ formatFinishOffset(finishOffsetSec) }}</span></button>
      <template v-if="espresso">
        <button v-if="isRunning && firstDropAt === null" class="btn tap drop" type="button" @click="record('first_drop')">First drop</button>
        <p v-else-if="firstDropText" class="drop-line" aria-live="polite">
          {{ firstDropText }}
          <button v-if="isRunning" class="btn-link small" type="button" @click="record('first_drop')">Re-record</button>
        </p>
        <p v-else-if="firstDropTarget" class="drop-line muted">First drop target {{ firstDropTarget }}</p>
      </template>
    </div>

    <div class="clock-display" role="timer" aria-live="off">
      <span v-if="countingDown" class="time" role="status" aria-live="polite">{{ startDelay.remaining.value }}</span>
      <span v-else class="time">{{ formattedTime }}</span>
      <p v-if="countingDown" class="finish-note">Get ready · tap Start now to skip the countdown.</p>
      <p v-else-if="scale.waiting" class="finish-note" role="status">{{ wait?.line }}</p>
      <p v-else-if="finishNote" class="finish-note" :class="{ late: finishLate }">{{ finishNote }}</p>
    </div>
  </div>
</template>

<style scoped src="./timerCards.css"></style>
<style scoped>
.timer-container {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  /* The page around it already pads; doubling it narrowed the timer on phones. */
  padding: 0;
  width: 100%;
  max-width: 500px;
  margin: 0 auto;
}
/* Three lines in the height two had, so the steps keep their room on a phone (§3). */
.timer-header > * {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.2;
}
.timer-header h2 {
  font-size: 1.1rem;
}
.timer-header p {
  font-size: 0.85rem;
  color: var(--text-muted);
}
.timer-header .amounts {
  font-size: 0.9rem;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.alone {
  text-align: center;
}
.clock-display {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 0.25rem;
  padding: 1rem;
  background: var(--bg);
  border-radius: 12px;
  border: 1px solid var(--border);
}
.time {
  font-size: 3.75rem;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  font-weight: bold;
  color: var(--brand);
}
.finish-note {
  margin: 0;
  text-align: center;
  color: var(--text-muted);
  font-size: 0.9rem;
  font-variant-numeric: tabular-nums;
}
.finish-note.late {
  color: var(--danger);
}
.controls {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.btn.success {
  background: var(--success);
  color: var(--on-success);
}
.offset {
  font-weight: 400;
}
.drop-line {
  margin: 0;
  text-align: center;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.drop-line.muted {
  font-weight: 400;
}
/* Started: the header's room goes to the current card. */
.started .current {
  min-height: 14rem;
  padding: 1rem 1.1rem;
  gap: 0.35rem;
}
.started .current .main-row h3 {
  font-size: 2.2rem;
}
.started .current .main-row h3.long {
  font-size: 1.7rem;
}
.started .current .count {
  font-size: 2.6rem;
}
.started .current .sub-row {
  font-size: 1.15rem;
}
.current.waiting {
  background: var(--surface);
  border-color: var(--border);
  border-left-color: var(--brand-edge);
}
.current.due h3,
.current.due .right {
  color: var(--brand);
}
.pour-row {
  border: 1px solid var(--border);
  background: var(--surface);
}
.temp-change {
  flex-basis: 100%;
  margin: 0.25rem 0 0;
  padding: 0.35rem 0.6rem;
  min-height: 2.2rem;
  border-radius: 6px;
  border: 1px solid var(--brand-line);
  background: var(--brand-tint);
  color: var(--brand);
  font-weight: 700;
}
/* Keeps its space while there's no change to show. */
.temp-change.off {
  visibility: hidden;
}
.count.text {
  font-size: 1.25rem;
}
.current.due .count {
  color: var(--brand);
}
.right {
  text-align: right;
}
.machine-note,
.logged {
  margin: 0;
  font-size: 0.85rem;
  color: var(--text-muted);
}
/* Hold is the lesser action next to Log it, and on its own it shouldn't
   pull the eye from the countdown. */
.btn.tap.hold {
  border-color: var(--brand-line);
  color: var(--text-muted);
}
.current.holding .count {
  color: var(--text-muted);
}
.waiting .progress span {
  background: var(--brand-soft);
}
.small {
  font-size: 0.85rem;
}
</style>
