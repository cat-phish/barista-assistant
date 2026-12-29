<script setup lang="ts">
// The recipe form's steps (docs/api/recipes.md §5): the list with drag and
// keyboard reordering, each step's fields, and where the steps end against the
// target finish. The form parses and saves them (lib/steps.ts parseSteps).
import { computed, nextTick, ref } from 'vue';
import { VueDraggable } from 'vue-draggable-plus';
import type { FlowUnit, MethodKind } from '../api/types';
import { usePreferences } from '../composables/usePreferences';
import type { FieldKey } from '../lib/fields';
import { formatGrams, parseDecimal, parseTime } from '../lib/format';
import { pourRateNote } from '../lib/pourRate';
import { scalesByDefault, takesPourTemp } from '../lib/scale';
import {
  ADVANCE,
  advancesFor,
  FLOW_UNITS,
  insertStepAfter,
  isPrep,
  isWaterStep,
  moveStep,
  newStepKey,
  type parseSteps,
  POUR_STYLES,
  pourAmounts,
  STEP_RECORDS,
  STEP_TYPES,
  type StepDraft,
  stepDraft,
  stepRules,
  stepsTotalLine,
  stepTimeParts,
  stepTypesFor,
} from '../lib/steps';
import { stepTempLine } from '../lib/stepTemps';
import { TEMPERATURE_LABELS } from '../lib/units';
import TimeInput from './TimeInput.vue';

const props = defineProps<{
  parsed: ReturnType<typeof parseSteps>;
  kind: MethodKind | null;
  flowUnit: FlowUnit;
  longStyle: boolean; // a checklist: no times
  timesScale: boolean; // each step can follow the batch size
  dose: number | null; // for a first bloom's water
  finish: { min: number; max: number } | null; // the target finish window
  show: (key: FieldKey) => boolean; // the form's, with what it has revealed
  targetC: number | null; // the recipe's water temp, for the ones that follow it
}>();
const steps = defineModel<StepDraft[]>({ required: true });
const { temperatureUnit } = usePreferences();
const WATER = { scale: 2, min: 0, max: 10000, exclusiveMin: true, exclusiveMax: true } as const;

// "+X g" next to each pour-to, from whatever has been typed so far (even if
// another field in that row still has an error).
const amounts = computed(() =>
  pourAmounts(
    steps.value.map((d) => {
      if (stepRules(d.stepType, props.kind).water === 'none') return { targetWaterGrams: null };
      const w = parseDecimal(d.water, WATER);
      return { targetWaterGrams: w.ok ? w.value : null };
    }),
  ),
);

// New steps at the end. Pour over: a 30 s bloom first (2-3x the dose in
// water), then 30 s pours to the running total. Espresso: full pressure until
// first drop first, then a 10 s soak.
function addStep(): void {
  const key = newStepKey();
  const first = !steps.value.some((d) => !isPrep(d));
  if (props.kind === 'espresso') {
    steps.value.push(
      first
        ? stepDraft(key, { stepType: 'pressure', pressureBar: 9, advance: 'first_drop', durationSec: null })
        : stepDraft(key, { stepType: 'soak', durationSec: 10 }),
    );
    return;
  }
  const lastWater = [...props.parsed.steps].reverse().find((s) => s.targetWaterGrams !== null)?.targetWaterGrams ?? null;
  steps.value.push(
    first
      ? stepDraft(key, { stepType: 'bloom', durationSec: 30, targetWaterGrams: props.dose ? Math.round(props.dose * 3) : null })
      : stepDraft(key, { stepType: 'pour', durationSec: 30, targetWaterGrams: lastWater }),
  );
}

// A prep step (before the timer starts) goes after the other prep steps, at the top.
async function addPrepStep(): Promise<void> {
  const at = steps.value.findIndex((d) => !isPrep(d));
  const index = at < 0 ? steps.value.length : at;
  steps.value.splice(index, 0, stepDraft(newStepKey(), { stepType: 'prep' }));
  await nextTick();
  document.getElementById(`step-label-${index}`)?.focus();
}

// The rows' times as typed so far: when each starts and ends, and where the
// steps end against the target finish window (docs/api/recipes.md §5).
const timed = computed(() =>
  steps.value.map((d) => {
    const t = d.duration.trim() ? parseTime(d.duration) : null;
    return { stepType: d.stepType, durationSec: t?.ok ? t.value : null, advance: d.advance };
  }),
);
// Each step's Pour rate box and the line under it (F-POUR-RATE). A checklist has no times.
const rateNotes = computed(() =>
  steps.value.map((d, i) => {
    const typed = parseDecimal(d.pourRate, { scale: 1, min: 0, max: 50, exclusiveMin: true });
    if (d.pourRate.trim() && !typed.ok) return null; // the step's error says so
    return pourRateNote(amounts.value[i] ?? null, props.longStyle ? null : (timed.value[i]?.durationSec ?? null), typed.ok ? typed.value : null);
  }),
);
// "= 86 °C" under a temperature that follows the target (STEP-TEMPS-2).
const tempNotes = computed(() =>
  steps.value.map((d) => ({ temp: stepTempLine(d.temp, props.targetC, temperatureUnit.value), kettle: stepTempLine(d.kettle, props.targetC, temperatureUnit.value) })),
);
const stepsTotal = computed(() =>
  props.longStyle ? null : stepsTotalLine(timed.value, props.finish),
);
// The time field means a length, a guide for steps that wait, or a prep countdown.
function timeLabel(step: StepDraft): string {
  if (isPrep(step)) return 'Countdown';
  return step.advance === 'tap' || step.advance === 'first_drop' ? 'About' : 'Time';
}
// A step's time is needed unless it's a guide (tap, first drop), the last
// auto step ("until done") or a prep step.
function timeRequired(step: StepDraft, i: number): boolean {
  return !(isPrep(step) || step.advance === 'tap' || step.advance === 'first_drop' || (step.advance === 'auto' && i === steps.value.length - 1));
}

// "+ Add step here" between steps (nothing needs re-timing: steps run back to back).
async function insertAfter(index: number): Promise<void> {
  const result = insertStepAfter(steps.value, index, newStepKey(), props.kind);
  if (result.index < 0) return;
  steps.value = result.steps;
  moveAnnouncement.value = `Step added at position ${result.index + 1} of ${result.steps.length}`;
  await nextTick();
  document.getElementById(`step-type-${result.index}`)?.focus();
}

function removeStep(index: number): void {
  steps.value.splice(index, 1);
}

// Drag and drop (touch-friendly, via SortableJS) and keyboard both go through
// moveStep (steps run back to back, so only the order changes).
function onDragUpdate(event: { oldIndex?: number; newIndex?: number }): void {
  if (event.oldIndex === undefined || event.newIndex === undefined) return;
  steps.value = moveStep(steps.value, event.oldIndex, event.newIndex);
}
// A text field that still has focus stops SortableJS from picking a step up
// on touch screens (found in testing: type a time, then try to drag). Pressing
// the handle releases the field first, which also hides the phone keyboard.
function releaseFocus(): void {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement) active.blur();
}
const moveAnnouncement = ref('');
async function moveByKey(index: number, delta: -1 | 1): Promise<void> {
  const to = index + delta;
  if (to < 0 || to >= steps.value.length) return;
  steps.value = moveStep(steps.value, index, to);
  moveAnnouncement.value = `Step moved to position ${to + 1} of ${steps.value.length}`;
  await nextTick();
  (document.querySelector(`[data-handle-index="${to}"]`) as HTMLElement | null)?.focus();
}
</script>

<template>
  <p v-if="steps.length === 0" class="muted">
    {{ kind === 'espresso' ? 'No steps: the shot timer just times the shot and records the first drop.' : 'No steps: the timer works as a stopwatch.' }}
  </p>
  <p v-if="steps.length > 1" class="muted small">Drag ⠿ to reorder.</p>
  <span class="visually-hidden" aria-live="polite">{{ moveAnnouncement }}</span>
  <VueDraggable
    v-if="steps.length"
    :model-value="steps"
    tag="ol"
    class="steps"
    handle=".drag-handle"
    :animation="150"
    ghost-class="drag-ghost"
    :custom-update="onDragUpdate"
  >
    <li v-for="(step, i) in steps" :key="step.key" class="step">
      <div class="step-side">
        <span class="num" aria-hidden="true">{{ i + 1 }}</span>
        <button
          class="drag-handle"
          type="button"
          :data-handle-index="i"
          @pointerdown="releaseFocus"
          :aria-label="`Move step ${i + 1}. Use the up and down arrow keys.`"
          @keydown.up.prevent="moveByKey(i, -1)"
          @keydown.down.prevent="moveByKey(i, 1)"
        >⠿</button>
      </div>
      <div class="step-fields">
        <div class="field full">
          <label :for="`step-type-${i}`">Type<span class="req" aria-hidden="true">*</span></label>
          <select :id="`step-type-${i}`" aria-required="true" v-model="step.stepType" @change="step.scalesWithBatch = scalesByDefault(step.stepType)">
            <option v-for="t in stepTypesFor(kind)" :key="t" :value="t">{{ STEP_TYPES[t].label }}</option>
            <option v-if="!stepTypesFor(kind).includes(step.stepType)" :value="step.stepType" disabled>{{ STEP_TYPES[step.stepType].label }}</option>
          </select>
        </div>
        <div v-if="show('recipe.stepNotes')" class="field full">
          <label :for="`step-before-${i}`">Before</label>
          <input :id="`step-before-${i}`" v-model="step.noteBefore" maxlength="255" placeholder="e.g. Open switch" />
        </div>
        <div v-if="!longStyle || isPrep(step)" class="field">
          <label :for="`step-time-${i}`">{{ timeLabel(step) }}<span v-if="timeRequired(step, i)" class="req" aria-hidden="true">*</span></label>
          <TimeInput
            :id="`step-time-${i}`"
            :aria-required="timeRequired(step, i)"
            v-model="step.duration"
            :placeholder="isPrep(step) ? 'none' : step.advance === 'auto' && i === steps.length - 1 ? 'until done' : 'm:ss'"
            :aria-describedby="step.stepType === 'bloom' ? `step-time-note-${i}` : undefined"
          />
          <p v-if="step.stepType === 'bloom'" :id="`step-time-note-${i}`" class="muted small">Just the pour. Add a Wait step for the rest of the bloom.</p>
        </div>
        <div v-if="!longStyle && !isPrep(step)" class="field">
          <label :for="`step-advance-${i}`">Moves on</label>
          <select :id="`step-advance-${i}`" v-model="step.advance">
            <option v-for="a in advancesFor(kind)" :key="a" :value="a">{{ ADVANCE[a].label }}</option>
          </select>
        </div>
        <p v-if="isPrep(step)" class="step-when muted full">Before the timer starts: shown on the timer page before Start. A countdown is optional</p>
        <p v-else-if="!longStyle" class="step-when muted full">
          <template v-for="(part, k) in stepTimeParts(timed, i)" :key="k"><span v-if="k" class="time-dot"> · </span>{{ part }}</template>
          · {{ ADVANCE[step.advance].hint }}
        </p>
        <div v-if="stepRules(step.stepType, kind).water !== 'none'" class="field">
          <label :for="`step-water-${i}`">
            Pour to (g)<span v-if="stepRules(step.stepType, kind).water === 'required'" class="req" aria-hidden="true">*</span>
          </label>
          <input :id="`step-water-${i}`" :aria-required="stepRules(step.stepType, kind).water === 'required'" v-model="step.water" inputmode="decimal" />
          <p v-if="amounts[i] != null" class="amount" :aria-label="`adds ${amounts[i]} grams`">+{{ formatGrams(amounts[i]!) }} g</p>
        </div>
        <template v-if="stepRules(step.stepType, kind).pressure !== 'none'">
          <div class="field">
            <label :for="`step-pressure-${i}`">Pressure (bar)<span v-if="stepRules(step.stepType, kind).pressure === 'required'" class="req" aria-hidden="true">*</span></label>
            <input :id="`step-pressure-${i}`" :aria-required="stepRules(step.stepType, kind).pressure === 'required'" v-model="step.pressure" inputmode="decimal" placeholder="e.g. 9" />
          </div>
          <div class="field">
            <label :for="`step-pressure-end-${i}`">Ramp to</label>
            <input :id="`step-pressure-end-${i}`" v-model="step.pressureEnd" inputmode="decimal" placeholder="e.g. 6" />
          </div>
        </template>
        <template v-if="stepRules(step.stepType, kind).flow !== 'none'">
          <div class="field">
            <label :for="`step-flow-${i}`">Flow ({{ FLOW_UNITS[flowUnit] }})<span v-if="stepRules(step.stepType, kind).flow === 'required'" class="req" aria-hidden="true">*</span></label>
            <input :id="`step-flow-${i}`" :aria-required="stepRules(step.stepType, kind).flow === 'required'" v-model="step.flow" inputmode="decimal" placeholder="e.g. 4" />
          </div>
          <div class="field">
            <label :for="`step-flow-end-${i}`">Ramp to</label>
            <input :id="`step-flow-end-${i}`" v-model="step.flowEnd" inputmode="decimal" placeholder="e.g. 2" />
          </div>
        </template>
        <div class="field">
          <label :for="`step-label-${i}`">{{ isPrep(step) ? 'What to do' : 'Label' }}<span v-if="isPrep(step)" class="req" aria-hidden="true">*</span></label>
          <input
            :id="`step-label-${i}`"
            v-model="step.label"
            maxlength="255"
            :aria-required="isPrep(step)"
            :placeholder="isPrep(step) ? 'e.g. Rinse the filter' : STEP_TYPES[step.stepType].label"
          />
        </div>
        <div v-if="show('recipe.stepRecords') && isPrep(step)" class="field">
          <label :for="`step-records-${i}`">Records</label>
          <select :id="`step-records-${i}`" v-model="step.records">
            <option value="">Nothing</option>
            <option v-for="(info, key) in STEP_RECORDS" :key="key" :value="key">{{ info.label }}</option>
          </select>
        </div>
        <div v-if="show('recipe.stepTemp') && takesPourTemp(step.stepType)" class="field">
          <label :for="`step-temp-${i}`">Pour temp ({{ TEMPERATURE_LABELS[temperatureUnit] }})</label>
          <!-- No inputmode: a decimal keyboard has no minus sign. -->
          <input :id="`step-temp-${i}`" v-model="step.temp" autocomplete="off" :placeholder="temperatureUnit === 'f' ? '199 or −6' : '93 or −3'" :aria-describedby="tempNotes[i]?.temp ? `step-temp-note-${i}` : undefined" />
          <p v-if="tempNotes[i]?.temp" :id="`step-temp-note-${i}`" class="muted small">{{ tempNotes[i]?.temp }}</p>
        </div>
        <div v-if="show('recipe.stepKettleSet') && kind !== 'espresso'" class="field">
          <label :for="`step-kettle-${i}`">Set kettle to ({{ TEMPERATURE_LABELS[temperatureUnit] }})</label>
          <input :id="`step-kettle-${i}`" v-model="step.kettle" autocomplete="off" :placeholder="temperatureUnit === 'f' ? '198 or −6' : '92 or −3'" :aria-describedby="tempNotes[i]?.kettle ? `step-kettle-note-${i}` : undefined" />
          <p v-if="tempNotes[i]?.kettle" :id="`step-kettle-note-${i}`" class="muted small">{{ tempNotes[i]?.kettle }}</p>
        </div>
        <template v-if="show('recipe.pourStyle') && isWaterStep(step.stepType)">
          <div class="field">
            <label :for="`step-pour-style-${i}`">Pour style</label>
            <select :id="`step-pour-style-${i}`" v-model="step.pourStyle">
              <option value="">—</option>
              <option v-for="(name, key) in POUR_STYLES" :key="key" :value="key">{{ name }}</option>
            </select>
          </div>
          <div class="field">
            <label :for="`step-pour-rate-${i}`">Pour rate (g/s)</label>
            <input :id="`step-pour-rate-${i}`" v-model="step.pourRate" inputmode="decimal" :placeholder="rateNotes[i]?.workedOut ?? 'e.g. 3'" :aria-describedby="rateNotes[i]?.line ? `step-pour-rate-note-${i}` : undefined" />
            <p v-if="rateNotes[i]?.line" :id="`step-pour-rate-note-${i}`" class="small" :class="step.pourRate.trim() ? 'warn' : 'muted'">{{ rateNotes[i]?.line }}</p>
          </div>
        </template>
        <label v-if="timesScale && !isPrep(step)" class="checkbox full">
          <input v-model="step.scalesWithBatch" type="checkbox" />
          Scales with the batch
        </label>
        <div v-if="show('recipe.stepNotes')" class="field full">
          <label :for="`step-after-${i}`">After</label>
          <input :id="`step-after-${i}`" v-model="step.noteAfter" maxlength="255" placeholder="e.g. Close switch" />
        </div>
        <span v-if="parsed.errors[i]" class="field-error full">{{ parsed.errors[i] }}</span>
      </div>
      <button class="btn-link danger" type="button" :aria-label="`Remove step ${i + 1}`" @click="removeStep(i)">✕</button>
      <!-- Inside the row (not a list item of its own) so drag indexes stay right. -->
      <button
        v-if="i < steps.length - 1"
        class="insert-here"
        type="button"
        :disabled="steps.length >= 20"
        :aria-label="`Add a step between steps ${i + 1} and ${i + 2}`"
        @click="insertAfter(i)"
      >
        <span>+ Add step here</span>
      </button>
    </li>
  </VueDraggable>
  <p v-if="stepsTotal" class="steps-total" :class="{ outside: stepsTotal.outside }" aria-live="polite">
    <template v-for="(part, k) in stepsTotal.parts" :key="k"><span v-if="k" class="time-dot"> · </span>{{ part }}</template>
  </p>
  <div class="add-steps">
    <button class="btn btn-secondary" type="button" :disabled="steps.length >= 20" @click="addStep">Add step</button>
    <button class="btn btn-secondary" type="button" :disabled="steps.length >= 20" @click="addPrepStep">Add prep step</button>
  </div>
</template>

<style scoped>
p {
  margin: 0;
}
.small {
  font-size: 0.85rem;
}
.full {
  grid-column: 1 / -1;
}
.steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
.step {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: var(--space-2);
}
.step-side {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  margin-top: 1.6rem;
}
.drag-handle {
  width: var(--tap);
  height: var(--tap);
  border: none;
  background: none;
  color: var(--text-muted);
  font-size: 1.4rem;
  line-height: 1;
  cursor: grab;
  /* Stop the browser scrolling instead of dragging on touch screens. */
  touch-action: none;
}
.drag-handle:active {
  cursor: grabbing;
}
.insert-here {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--tap);
  margin-bottom: calc(-1 * var(--space-3));
  padding: 0;
  border: none;
  background: none;
  color: var(--text-muted);
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
}
.step-when {
  margin: calc(-1 * var(--space-1)) 0 0;
  font-size: 0.8rem;
}
/* The dot between a step's start and end (and in the steps' total), a little
   bigger than the text's. */
.time-dot {
  font-size: 1.4em;
  line-height: 0;
  vertical-align: -0.08em;
}
.steps-total {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 600;
}
.warn,
.steps-total.outside {
  color: var(--warning);
}
.add-steps {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
/* A dashed rule on each side of the label, like a divider between steps. */
.insert-here::before,
.insert-here::after {
  content: '';
  flex: 1;
  border-top: 1px dashed var(--border);
}
.insert-here:hover:not(:disabled),
.insert-here:focus-visible {
  color: var(--brand);
}
.insert-here:hover:not(:disabled)::before,
.insert-here:hover:not(:disabled)::after {
  border-top-color: var(--brand);
}
.insert-here:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.drag-ghost {
  opacity: 0.4;
  background: var(--brand-tint);
  border-radius: var(--radius);
}
.num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 50%;
  background: var(--brand);
  color: var(--on-brand);
  font-size: 0.85rem;
  font-weight: 700;
}
/* Right column a bit wider: "Moves on" options like "First drop" fit on a phone. */
.step-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
  gap: var(--space-2);
}
.step-fields label {
  font-size: 0.8rem;
}
.amount {
  margin: 0;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--brand);
  font-variant-numeric: tabular-nums;
}
</style>
