<script setup lang="ts">
// Weigh, under a filter brew's yield box: walks through weighing it on the
// connected scale and fills the box in (docs/specs/features/F-SCALE-WEIGH.md,
// SCALE-WEIGH-7 to 19). Which prompt comes next is lib/btScale/weighSteps.ts.
// Unmounting it ends the steps too.
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import type { Vessel } from '../api/types';
import type { BrewDraft } from '../lib/brewDraft';
import { afterTare, startSteps, type WeighSteps, weighStep } from '../lib/btScale/weighSteps';
import { formatGrams } from '../lib/format';
import { useScaleStore } from '../stores/scale';

const draft = defineModel<BrewDraft>({ required: true });
// done: with a Done button, on a form that has no Next to move on with.
const props = defineProps<{ vessels: Vessel[]; done?: boolean }>();
const scale = useScaleStore();
const steps = shallowRef<WeighSteps | null>(null); // null = not weighing
const vesselG = computed(() => (draft.value.vesselId ? draft.value.vesselGrams : null));
const filled = computed(() => steps.value?.filledG != null);
let run = 0; // counts starts and ends, so a tare that outlasts its steps does nothing
let taredRun = 0; // the run that tared last
let sent = ''; // the text filled in last

const prompt = computed(() => {
  switch (steps.value?.prompt) {
    case 'clear': return 'Take everything off the scale';
    case 'vessel': return `Put the ${props.vessels.find((v) => v.id === draft.value.vesselId)?.name ?? 'vessel'} back with the coffee in it`;
    case 'empty': return 'Put an empty vessel on';
    case 'pour': return 'Pour the coffee in';
    case 'end': return 'Weight filled in';
    default: return '';
  }
});

// The next prompt can take away the button in focus: the last one left gets it.
const root = ref<HTMLElement | null>(null);
watch(() => steps.value?.prompt, () => {
  if (!root.value?.contains(document.activeElement)) return;
  void nextTick(() => [...(root.value?.querySelectorAll('button') ?? [])].at(-1)?.focus());
});

function start(): void {
  run++;
  steps.value = startSteps();
}
function end(): void {
  run++;
  steps.value = null;
}
async function tare(): Promise<void> {
  const mine = (taredRun = run);
  const tared = await scale.tare();
  if (run !== mine || !steps.value) return;
  if (tared) steps.value = afterTare(steps.value, vesselG.value);
  else end(); // the scale bar says why
}

watch(() => scale.reading, (reading) => {
  if (!steps.value || !reading) return;
  const next = weighStep(steps.value, { weightG: reading.weightG, steadyG: scale.steady(1), atMs: performance.now() }, vesselG.value);
  steps.value = next.steps;
  if (next.act === 'tare') void tare();
  else if (next.act) draft.value.yieldGrams = sent = formatGrams(next.act.fillG);
});
// Tare in the scale bar isn't the scale being cleared, though the weight falls.
watch(() => scale.taring, (taring) => {
  if (!taring && taredRun !== run && steps.value?.prompt === 'clear') steps.value = startSteps();
});
watch(() => draft.value.yieldGrams, (text) => {
  if (text !== sent) end();
});
watch([() => draft.value.vesselId, () => scale.status], end);
</script>

<template>
  <div v-if="scale.attached" ref="root" class="weigh">
    <button v-if="!steps" class="btn-link" type="button" :disabled="scale.status !== 'connected'" @click="start">Weigh</button>
    <!-- Always there, so screen readers read out what appears in it. -->
    <div role="status">
      <strong v-if="prompt">{{ prompt }}</strong>
      <span v-if="steps?.unsettled && steps.prompt !== 'end'" class="hint">The weight isn’t settling. Keep the scale still, or type the weight.</span>
    </div>
    <div v-if="steps" class="buttons">
      <button v-if="steps.prompt === 'clear'" class="btn btn-secondary" type="button" :disabled="scale.taring" @click="tare">It’s empty</button>
      <button v-if="filled" class="btn btn-secondary" type="button" @click="start">Weigh again</button>
      <button v-if="done || steps.prompt !== 'end'" class="btn btn-secondary" type="button" @click="end">{{ done && filled ? 'Done' : 'Cancel' }}</button>
    </div>
  </div>
</template>

<style scoped>
.weigh .btn-link {
  padding: 0;
  font-size: 0.9rem;
}
.weigh .btn-link:disabled {
  opacity: 0.6;
}
.weigh .hint {
  display: block;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-1);
}
</style>
