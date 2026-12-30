<script setup lang="ts">
// Quick entry (docs/api/auth.md §1 quickEntry): after the timer's Finish, the
// chosen fields one at a time, each with what the brew already has in it.
// It edits the brew page's draft; Save brew is the log form's own Save, and
// Full form closes it with what was typed kept. Built on the native <dialog>
// like ConfirmDialog.vue.
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import type { Grinder, Guest, QuickKey, RecipeStyle, Vessel } from '../api/types';
import { forWhoError, netYield, setGroundOut, type BrewDraft } from '../lib/brewDraft';
import { brixToTds, extractionHint } from '../lib/extraction';
import { formatGrams } from '../lib/format';
import { nudgeSpec } from '../lib/nudge';
import { quickLabel, quickNudge } from '../lib/quickEntry';
import { TEMPERATURE_LABELS } from '../lib/units';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import { usePreferences } from '../composables/usePreferences';
import type { ScaleFilled } from '../composables/useScaleFill';
import BrewForWho from './BrewForWho.vue';
import GrindInput from './GrindInput.vue';
import NudgeButtons from './NudgeButtons.vue';
import RatingInput from './RatingInput.vue';
import ScaleBar from './ScaleBar.vue';
import TimeInput from './TimeInput.vue';
import UseWeightButton from './UseWeightButton.vue';
import VesselField from './VesselField.vue';
import WeighSteps from './WeighSteps.vue';

// Its fields are changed in place and it's never replaced, so views pass :model-value alone.
const draft = defineModel<BrewDraft>({ required: true });
const props = defineProps<{ open: boolean; steps: QuickKey[]; espresso: boolean; vessels: Vessel[]; guests?: Guest[]; recipeStyle: RecipeStyle | null; grinder?: Grinder | null; saving?: boolean; fromScale?: ScaleFilled | null; weigh?: boolean }>(); // grinder: the brew's, whose dial reads the grind; weigh: offer it on the yield, for a filter brew
const emit = defineEmits<{ (e: 'save'): void; (e: 'full-form'): void }>();
const { prefs, temperatureUnit } = usePreferences();
const { show } = useFieldVisibility();

const dialog = ref<HTMLDialogElement | null>(null);
const at = ref(0);
const key = computed(() => props.steps[at.value]!);
const last = computed(() => at.value === props.steps.length - 1);
const nudges = computed(() => new Set(prefs.value.quickEntry.nudges));
const nudge = computed(() => {
  const n = quickNudge(key.value);
  return n && nudges.value.has(n) ? nudgeSpec(n, TEMPERATURE_LABELS[temperatureUnit.value]) : null;
});
const label = computed(() => {
  switch (key.value) {
    case 'water': return 'Water (g)';
    case 'yield': return draft.value.vesselId ? 'Total weight (g)' : props.espresso ? 'Shot weight (g)' : 'Yield (g)';
    case 'brix': return 'Brix (°Bx)';
    case 'tds': return 'TDS (%)';
    case 'time': return props.espresso ? 'Shot time' : 'Total time';
    case 'temp': return `Water temp (${TEMPERATURE_LABELS[temperatureUnit.value]})`;
    case 'firstDrop': return 'First drop (s)';
    default: return quickLabel(key.value);
  }
});
// The text fields a step edits directly (the others have their own inputs).
const TEXT: Partial<Record<QuickKey, 'water' | 'yieldGrams' | 'tds' | 'temp' | 'firstDrop'>> = { water: 'water', yield: 'yieldGrams', tds: 'tds', temp: 'temp', firstDrop: 'firstDrop' };
const textField = computed(() => TEXT[key.value]);
// The page's own scale bar is out of reach behind the dialog (BT-SCALE-5).
const weighed = computed(() => ['water', 'yield', 'grinderWeights'].includes(key.value));
// The yield step says what it's weighed in, as the log form does (VesselField).
const vesselShown = computed(() => key.value === 'yield' && show('brew.vessel') && props.vessels.some((v) => !v.archivedAt || v.id === draft.value.vesselId));
const netHint = computed(() => {
  const net = key.value === 'yield' && draft.value.vesselId ? netYield(draft.value) : null;
  return net === null ? '' : `Yield ${formatGrams(net)} g`;
});

const eyHint = computed(() => (key.value === 'tds' || key.value === 'brix' ? extractionHint(draft.value, props.espresso, props.recipeStyle) : ''));

// Brix fills in TDS, as on the log form.
const brix = ref('');
watch(brix, (b) => {
  const n = Number(b.replace(',', '.'));
  if (b.trim() && Number.isFinite(n)) draft.value.tds = String(brixToTds(n));
});

function focusStep(): void {
  void nextTick(() => dialog.value?.querySelector<HTMLElement>('.step input, .step textarea')?.focus());
}
function sync(open: boolean): void {
  if (open && !dialog.value?.open) {
    at.value = 0;
    brix.value = '';
    dialog.value?.showModal();
    focusStep();
  }
  if (!open && dialog.value?.open) dialog.value.close();
}
watch(() => props.open, sync, { flush: 'post' });
// The log form mounts it already open after Finish, so no change to watch.
onMounted(() => sync(props.open));
function go(by: -1 | 1): void {
  at.value = Math.min(Math.max(at.value + by, 0), props.steps.length - 1);
  focusStep();
}
// Enter moves on (Save brew on the last step); not in the notes box or on a button or link.
function onEnter(e: KeyboardEvent): void {
  if (['TEXTAREA', 'BUTTON', 'A'].includes((e.target as HTMLElement).tagName)) return;
  e.preventDefault();
  if (last.value) emit('save');
  else go(1);
}
</script>

<template>
  <dialog v-if="steps.length" ref="dialog" class="quick" aria-labelledby="quick-title" @cancel.prevent="emit('full-form')" @keydown.enter="onEnter">
    <p class="muted small">Quick entry · {{ at + 1 }} of {{ steps.length }}</p>
    <h2 id="quick-title">{{ label }}</h2>
    <ScaleBar v-if="weighed" class="scale" />
    <!-- One step's input. -->
    <div class="step field">
      <label v-if="textField" class="visually-hidden" :for="`quick-${key}`">{{ label }}</label>
      <input v-if="textField" :id="`quick-${key}`" v-model="draft[textField]" inputmode="decimal" :aria-describedby="netHint ? 'quick-net' : undefined" />
      <span v-if="netHint" id="quick-net" class="muted small">{{ netHint }}</span>
      <template v-else-if="key === 'brix'">
        <input id="quick-brix" v-model="brix" inputmode="decimal" :aria-label="label" aria-describedby="quick-brix-hint" />
        <span id="quick-brix-hint" class="muted small">Fills in TDS{{ draft.tds ? ` (now ${draft.tds}%)` : '' }}</span>
      </template>
      <template v-else-if="key === 'grind'">
        <label class="visually-hidden" for="quick-grind">{{ label }}</label>
        <GrindInput id="quick-grind" v-model="draft.grind" :dial="grinder ?? null" :nudge="nudges.has('grind')" />
      </template>
      <TimeInput v-else-if="key === 'time'" id="quick-time" v-model="draft.time" placeholder="m:ss" :aria-label="label" />
      <template v-else-if="key === 'grinderWeights'">
        <label for="quick-bean-in">Beans in (g)</label>
        <input id="quick-bean-in" v-model="draft.beanIn" inputmode="decimal" />
        <UseWeightButton field="Beans in" :value="draft.beanIn" :round-to="0.1" @use="draft.beanIn = $event" />
        <label for="quick-ground-out">Grounds out (g)</label>
        <input id="quick-ground-out" :value="draft.groundOut" inputmode="decimal" @input="setGroundOut(draft, ($event.target as HTMLInputElement).value)" />
        <UseWeightButton field="Grounds out" :value="draft.groundOut" :round-to="0.1" @use="setGroundOut(draft, $event)" />
      </template>
      <RatingInput v-else-if="key === 'rating'" v-model="draft.rating" name="quick-rating" label="Rating" />
      <RatingInput v-else-if="key === 'drinkRating'" v-model="draft.drinkRating" name="quick-drink-rating" label="Drink rating" />
      <textarea v-else-if="key === 'notes'" id="quick-notes" v-model="draft.notes" rows="3" maxlength="5000" :aria-label="label" placeholder="e.g. Bright, a bit sharp" />
      <BrewForWho v-else-if="key === 'forWho'" v-model="draft" id-prefix="quick" :guests="guests ?? []" :error="forWhoError(draft)" />
      <UseWeightButton v-if="textField === 'water' || textField === 'yieldGrams'" :key="textField" :field="label" :value="draft[textField]" :round-to="textField === 'yieldGrams' && espresso ? 0.1 : 1" :vessel-grams="textField === 'yieldGrams' ? draft.vesselGrams : null" @use="draft[textField] = $event" />
      <WeighSteps v-if="weigh && open && key === 'yield'" v-model="draft" :vessels="vessels" />
      <span v-if="fromScale && textField === fromScale" class="muted small">From scale</span>
      <NudgeButtons v-if="nudge && key === 'brix'" v-model="brix" :spec="nudge" :label="`Adjust the ${label}`" />
      <NudgeButtons v-else-if="nudge && key === 'time'" v-model="draft.time" :spec="nudge" :label="`Adjust the ${label}`" />
      <NudgeButtons v-else-if="nudge && textField" v-model="draft[textField]" :spec="nudge" :label="`Adjust the ${label}`" />
      <span v-if="eyHint" class="muted small" aria-live="polite">{{ eyHint }}</span>
    </div>
    <VesselField v-if="vesselShown" id="quick-vessel" v-model="draft" :vessels="vessels" />
    <div class="actions">
      <button class="btn btn-secondary" type="button" :disabled="at === 0" @click="go(-1)">Back</button>
      <button v-if="!last" class="btn btn-primary" type="button" @click="go(1)">Next</button>
      <button v-else class="btn btn-primary" type="button" :disabled="saving" @click="emit('save')">Save brew</button>
      <button class="btn btn-secondary full" type="button" @click="emit('full-form')">Full form</button>
    </div>
  </dialog>
</template>

<style scoped>
.quick {
  width: min(440px, calc(100vw - 2 * var(--space-3)));
  border: none;
  border-radius: var(--radius-lg);
  padding: var(--space-4);
  background: var(--surface);
  color: var(--text);
}
/* Touch screens: at the top, so the on-screen keyboard doesn't cover the buttons. */
@media (pointer: coarse) {
  .quick {
    margin-top: var(--space-3);
    margin-bottom: auto;
  }
}
.quick::backdrop {
  background: rgb(0 0 0 / 0.45);
}
h2 {
  font-size: 1.2rem;
  margin: var(--space-1) 0 var(--space-3);
}
.scale {
  margin-bottom: var(--space-3);
}
.step input,
.step :deep(#quick-grind) {
  font-size: 1.4rem;
}
.small {
  font-size: 0.85rem;
}
.actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-2);
  margin-top: var(--space-4);
}
/* Back left, Next right, Full form across underneath. */
.actions .full {
  grid-column: 1 / -1;
}
</style>
