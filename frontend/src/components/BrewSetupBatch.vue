<script setup lang="ts">
// "Batch and starting point" on brew setup: the batch or shot, the
// temperature, the grind and the steep window or target finish. The batch and
// the window outlive setup, so BrewView holds them (useBrewBatch, useBrewWindow).
import { computed } from 'vue';
import type { Bean, BrewLog, Grinder, MethodKind, Recipe } from '../api/types';
import type { useBrewBatch } from '../composables/useBrewBatch';
import type { useBrewWindow } from '../composables/useBrewWindow';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import { usePreferences } from '../composables/usePreferences';
import type { BrewDraft } from '../lib/brewDraft';
import { isColdStyle, STEEP_TEMPS } from '../lib/coldBrew';
import { amount, formatDay, formatDoseLine, formatGrams, formatGrind, formatTime, num } from '../lib/format';
import { grinderRetentionText } from '../lib/grinderRetention';
import { grinderStartingPoint, startPointLabel } from '../lib/grinderStart';
import { repeatLabel } from '../lib/repeatBrew';
import { factorText, ratioWater, ROAST_LEVELS, SCALE_SLIDER, type ScaleField, sliderDose, sliderPosition } from '../lib/scale';
import type { GrindSource } from '../lib/suggest';
import { formatTemp, formatTempChange, TEMPERATURE_LABELS, VOLUME_LABELS, volumeUnits } from '../lib/units';
import { useWorkspaceStore } from '../stores/workspace';
import GrindInput from './GrindInput.vue';
import TimeInput from './TimeInput.vue';
import UseWeightButton from './UseWeightButton.vue';

// Changed in place, as in BrewFields.
const draft = defineModel<BrewDraft>({ required: true });
const grindSource = defineModel<GrindSource>('grindSource', { required: true }); // where the grind filled in came from
const props = defineProps<{
  brewBatch: ReturnType<typeof useBrewBatch>;
  brewWindow: ReturnType<typeof useBrewWindow>;
  recipe: Recipe | null;
  bean: Bean | null;
  grinder: Grinder | null;
  brewKind: MethodKind | null;
  espresso: boolean;
  lastSetting: { grindSetting: number; timestamp: string } | null; // for this grinder and recipe
  repeated: BrewLog | null; // the brew being repeated
  grindError?: string;
  stepTempShift: number | null; // how far the step temps that follow this brew's move
}>();
const { lead, ratio, filterRecipe, shotRecipe, batch, shot, scaled, retention, retentionBrewer, recipeYieldHint, resetBatch, adoptTypedSplit, setLeadText, setupGroundOut } = props.brewBatch;
const { shiftSec, longStyle, windowText, finishEdited, windowError, steepWindow, recipeSteepNote, recipeFinishNote, resetWindow } = props.brewWindow;
const workspaces = useWorkspaceStore();
const { prefs, temperatureUnit } = usePreferences();
const { show } = useFieldVisibility();

function setLead(field: ScaleField, event: Event): void {
  setLeadText(field, (event.target as HTMLInputElement).value);
}
function setRatio(event: Event): void {
  const text = (event.target as HTMLInputElement).value;
  if (!props.espresso) adoptTypedSplit();
  ratio.value = { text, value: amount(text) };
}
// The scale slider (lib/scale.ts SCALE_SLIDER): the dose as a multiple of
// the recipe's, at the ratio as it is (a typed dose keeps the water
// instead). It sets the batch, not the drink size.
const scaleRecipeDose = computed(() => (filterRecipe.value ?? shotRecipe.value)?.targetDoseGrams ?? null);
const scaleDose = computed(() => batch.value?.dose ?? shot.value?.dose ?? null);
function setScale(event: Event): void {
  const d0 = scaleRecipeDose.value;
  if (d0 === null) return;
  if (!props.espresso) adoptTypedSplit();
  lead.value = { field: 'dose', text: formatGrams(sliderDose(Number((event.target as HTMLInputElement).value), d0)) };
}
// Shown while typing, except mid-number ("2.").
const setupGrindError = computed(() => (draft.value.grind.trim().endsWith('.') ? '' : (props.grindError ?? '')));
const setupRetention = computed(() => grinderRetentionText(num(draft.value.beanIn), num(draft.value.groundOut)));
// The yield estimate in the person's volume unit(s) (fl oz, ml or both).
const yieldFields = computed(() =>
  volumeUnits(prefs.value.volumeUnit, prefs.value.showBothVolumes).map((u) => ({ field: (u === 'ml' ? 'yieldMl' : 'yieldOz') as ScaleField, label: VOLUME_LABELS[u] })),
);
function batchText(field: ScaleField): string {
  if (lead.value.field === field) return lead.value.text;
  if (props.espresso) return shot.value && (field === 'dose' || field === 'yield') ? formatGrams(shot.value[field]) : '';
  return batch.value ? formatGrams(batch.value[field]) : '';
}
const ratioShown = computed(() => {
  if (ratio.value !== null) return ratio.value.text;
  const r = filterRecipe.value ?? shotRecipe.value;
  if (!r) return '';
  const out = 'targetWaterGrams' in r ? ratioWater(r.targetWaterGrams, r.targetIceGrams) : r.expectedYieldGrams;
  return String(Math.round((out / r.targetDoseGrams) * 10) / 10);
});
const retentionNote = computed(() => {
  const s = retention.value.source;
  if (s.kind === 'measured') return `from ${s.count === 1 ? 'your measured brew' : `${s.count} of your measured brews`} of this bean with this recipe`;
  const brewerName = retentionBrewer.value?.name ?? 'this brewer';
  if (s.kind === 'brewer') return `from ${s.count === 1 ? 'your measured brew' : `${s.count} of your measured brews`} with the ${brewerName}`;
  if (s.kind === 'brewerTyped') return `from the ${brewerName}'s grounds retention`;
  const roast = props.bean?.roastLevel
    ? `a ${ROAST_LEVELS[s.roastLevel].label.toLowerCase()} roast`
    : "a light roast (set the bean's roast level for a closer estimate)";
  return s.kind === 'recipe' ? `from the recipe's expected yield, adjusted for ${roast}` : `for ${roast}`;
});
// A deeper or shallower bed (more or less coffee) drains at a different speed.
const grindNote = computed(() => {
  if (props.espresso) return null; // a basket's dose range is narrow; dial in by taste instead
  const f = batch.value && props.recipe ? batch.value.dose / props.recipe.targetDoseGrams : 1;
  if (f >= 1.25) return 'Bigger batch than the recipe: a slightly coarser grind helps keep the brew time on target.';
  if (f <= 0.8) return 'Smaller batch than the recipe: a slightly finer grind helps keep the brew time on target.';
  return null;
});

// What the grinder's starting point was for: "cold brew", "espresso", "every method".
const grinderStartFor = computed(() => {
  const g = props.grinder;
  const start = g ? grinderStartingPoint(g, props.brewKind, props.recipe?.style?.brewsLike ?? null) : null;
  return startPointLabel(start?.point ?? null);
});
// "+0:37", "−0:12"
const timeShiftText = computed(() => `${shiftSec.value < 0 ? '−' : '+'}${formatTime(Math.abs(shiftSec.value))}`);
const coldStyle = computed(() => isColdStyle(props.recipe?.style?.brewsLike));
</script>

<template>
  <section class="card stack" aria-labelledby="starting-point">
    <h2 id="starting-point">Batch and starting point</h2>
    <p v-if="recipe" class="muted recipe-summary">
      {{ formatDoseLine(recipe.targetDoseGrams, recipe.targetWaterGrams, recipe.expectedYieldGrams, recipe.targetIceGrams) }}
      <template v-if="recipe.targetTempC !== null"> · {{ formatTemp(recipe.targetTempC, temperatureUnit) }}</template>
      <template v-if="recipe.steps.length"> · {{ recipe.steps.length }} step{{ recipe.steps.length === 1 ? '' : 's' }}</template>
    </p>
    <div v-if="show('brew.scaleSlider') && scaleRecipeDose !== null" class="field scale-slider">
      <label for="batch-scale">
        Scale the recipe
        <output for="batch-scale" class="scale-factor">{{ scaleDose === null ? '' : factorText(scaleDose, scaleRecipeDose) }}</output>
      </label>
      <input
        id="batch-scale"
        type="range"
        :min="SCALE_SLIDER.min"
        :max="SCALE_SLIDER.max"
        :step="SCALE_SLIDER.step"
        :value="sliderPosition(scaleDose, scaleRecipeDose)"
        :aria-valuetext="scaleDose === null ? undefined : factorText(scaleDose, scaleRecipeDose)"
        @input="setScale"
      />
      <span class="scale-ends muted small" aria-hidden="true"><span>×{{ SCALE_SLIDER.min }}</span><span>×1</span><span>×{{ SCALE_SLIDER.max }}</span></span>
    </div>
    <div v-if="shotRecipe" class="batch" role="group" aria-labelledby="shot-label">
      <span id="shot-label" class="batch-label">Shot</span>
      <div class="batch-row">
        <div class="field">
          <label for="batch-dose">Dose (g)</label>
          <input id="batch-dose" inputmode="decimal" :value="batchText('dose')" @input="setLead('dose', $event)" />
          <UseWeightButton v-if="!show('brew.grinderWeights')" field="Dose" :value="batchText('dose')" :round-to="0.1" @use="setLeadText('dose', $event)" />
        </div>
        <div class="field">
          <label for="batch-ratio">Ratio</label>
          <div class="ratio-input">
            <span aria-hidden="true">1 :</span>
            <input id="batch-ratio" inputmode="decimal" :value="ratioShown" aria-label="Shot weight per gram of coffee" @input="setRatio" />
          </div>
        </div>
        <div class="field">
          <label for="batch-yield">Shot (g)</label>
          <input id="batch-yield" inputmode="decimal" :value="batchText('yield')" @input="setLead('yield', $event)" />
        </div>
      </div>
      <p v-if="!shot" class="field-error">Enter positive amounts.</p>
      <button v-if="scaled" class="btn-link small batch-reset" type="button" @click="resetBatch">Reset to recipe</button>
    </div>
    <div v-else-if="filterRecipe" class="batch" role="group" aria-labelledby="batch-label">
      <span id="batch-label" class="batch-label">Batch size</span>
      <div class="batch-row">
        <div class="field">
          <label for="batch-dose">Dose (g)</label>
          <input id="batch-dose" inputmode="decimal" :value="batchText('dose')" @input="setLead('dose', $event)" />
          <UseWeightButton v-if="!show('brew.grinderWeights')" field="Dose" :value="batchText('dose')" :round-to="0.1" @use="setLeadText('dose', $event)" />
        </div>
        <div class="field">
          <label for="batch-water">{{ batch?.ice != null ? 'Hot water (g)' : 'Water (g)' }}</label>
          <input id="batch-water" inputmode="decimal" :value="batchText('water')" @input="setLead('water', $event)" />
        </div>
        <div class="field">
          <label for="batch-ratio">Ratio</label>
          <div class="ratio-input">
            <span aria-hidden="true">1 :</span>
            <input id="batch-ratio" inputmode="decimal" :value="ratioShown" aria-label="Water (and ice) per gram of coffee" @input="setRatio" />
          </div>
        </div>
      </div>
      <div class="batch-row" :class="{ two: yieldFields.length === 2 }">
        <div v-for="f in yieldFields" :key="f.field" class="field">
          <label :for="`batch-${f.field}`">Yield ≈ ({{ f.label }})</label>
          <input :id="`batch-${f.field}`" inputmode="decimal" :value="batchText(f.field)" @input="setLead(f.field, $event)" />
        </div>
      </div>
      <p v-if="!batch" class="field-error">Enter positive amounts (the ratio must leave some coffee in the cup).</p>
      <p v-if="batch?.ice" class="small">Brew onto <strong>{{ formatGrams(batch.ice) }} g of ice</strong> in the server: the ratio and the yield count it, the pours don't.</p>
      <p v-if="batch" class="muted small">
        Yield estimated {{ retentionNote }}.
        <template v-if="scaled">
          Pours scale ×{{ Math.round(batch.factor * 100) / 100 }} with the water;
          <template v-if="shiftSec">pour and wait times follow ({{ timeShiftText }} in all<template v-if="!finishEdited">, and the target finish</template>).</template>
          <template v-else>step times stay the same.</template>
        </template>
      </p>
      <button v-if="scaled" class="btn-link small batch-reset" type="button" @click="resetBatch">Reset to recipe</button>
      <p v-if="recipeYieldHint" class="note small">
        Your {{ retentionBrewer?.name }} brews yield {{ recipeYieldHint.more ? 'more' : 'less' }} than this recipe expects
        (≈{{ formatGrams(recipeYieldHint.brewerYield) }} g against {{ formatGrams(recipeYieldHint.recipeYield) }} g).
        <RouterLink v-if="workspaces.canEdit" :to="{ name: 'recipe-edit', params: { id: recipeYieldHint.recipeId } }">Update the recipe?</RouterLink>
      </p>
      <p v-if="grindNote" class="note small">{{ grindNote }}</p>
    </div>
    <div v-if="show('brew.temp') || show('brew.grind')" class="form-row">
      <div v-if="show('brew.temp')" class="field">
        <label for="setup-temp">Water temp ({{ TEMPERATURE_LABELS[temperatureUnit] }})</label>
        <input id="setup-temp" v-model="draft.temp" inputmode="decimal" :placeholder="temperatureUnit === 'f' ? 'e.g. 201' : 'e.g. 94'" />
        <span v-if="stepTempShift !== null" class="hint">Step temps {{ formatTempChange(stepTempShift, temperatureUnit) }}</span>
      </div>
      <div v-if="show('brew.grind')" class="field">
        <label for="setup-grind">Grind setting</label>
        <GrindInput id="setup-grind" v-model="draft.grind" :dial="grinder" :error="setupGrindError" @update:model-value="grindSource = 'none'" />
      </div>
    </div>
    <template v-if="show('brew.grind')">
      <p v-if="grindSource === 'last' && lastSetting" class="muted small grind-hint">
        Last time with {{ grinder?.name }} on {{ recipe?.name }}: {{ formatGrind(lastSetting.grindSetting, grinder) }} ({{ formatDay(lastSetting.timestamp) }})
      </p>
      <p v-else-if="grindSource === 'suggestion'" class="muted small grind-hint">The suggested grind for {{ grinder?.name }}.</p>
      <p v-else-if="grindSource === 'repeat' && repeated" class="muted small grind-hint">
        From the brew you're repeating ({{ repeatLabel(repeated).when }}). Adjust as you dial in.
      </p>
      <p v-else-if="grindSource === 'proposal'" class="muted small grind-hint">The grind proposed in AI chat for {{ grinder?.name }}. Adjust as you dial in.</p>
      <p v-else-if="grindSource === 'recipe'" class="muted small grind-hint">
        The recipe's approximate starting point for {{ grinder?.name }}. Adjust to taste; next time your own setting is used.
      </p>
      <p v-else-if="grindSource === 'grinder'" class="muted small grind-hint">
        {{ grinder?.name }}'s starting point for {{ grinderStartFor }}. Adjust to taste; next time your own setting is used.
      </p>
    </template>
    <div v-if="grinder?.variableSpeed && show('brew.rpm')" class="field">
      <label for="setup-rpm">Speed (RPM)</label>
      <input id="setup-rpm" v-model="draft.rpm" inputmode="numeric" :placeholder="grinder.rpmMin != null && grinder.rpmMax != null ? `${grinder.rpmMin}–${grinder.rpmMax}` : 'e.g. 900'" />
    </div>
    <div v-if="show('brew.grinderWeights')" class="form-row">
      <div class="field">
        <label for="setup-bean-in">Beans in (g)</label>
        <input id="setup-bean-in" v-model="draft.beanIn" inputmode="decimal" placeholder="Before grinding" />
        <UseWeightButton field="Beans in" :value="draft.beanIn" :round-to="0.1" @use="draft.beanIn = $event" />
      </div>
      <div class="field">
        <label for="setup-ground-out">Grounds out (g)</label>
        <input id="setup-ground-out" :value="draft.groundOut" inputmode="decimal" placeholder="Sets the dose" @input="setupGroundOut(($event.target as HTMLInputElement).value)" />
        <UseWeightButton field="Grounds out" :value="draft.groundOut" :round-to="0.1" @use="setupGroundOut" />
        <span v-if="setupRetention" class="hint">{{ setupRetention }}</span>
      </div>
    </div>
    <!-- Cold styles: fridge or room, the recipe's to start with. -->
    <div v-if="coldStyle && show('brew.steepTemp')" class="field">
      <label for="steep-temp">Steeping in</label>
      <select id="steep-temp" v-model="draft.steepTemp">
        <option value="">Not recorded</option>
        <option v-for="(label, key) in STEEP_TEMPS" :key="key" :value="key">{{ label }}</option>
      </select>
    </div>
    <!-- Long cold styles: the steep window for this brew, the recipe's to start with (the reminder comes at its start). -->
    <fieldset v-if="longStyle && show('brew.window')" class="window">
      <legend>Steep for</legend>
      <div class="window-row">
        <div class="field">
          <label for="steep-from">From (h)</label>
          <input id="steep-from" v-model="windowText.steepFrom" inputmode="decimal" placeholder="12" :aria-invalid="!!windowError.steep" />
        </div>
        <span class="dash" aria-hidden="true">–</span>
        <div class="field">
          <label for="steep-to">To (h)</label>
          <input id="steep-to" v-model="windowText.steepTo" inputmode="decimal" placeholder="18" :aria-invalid="!!windowError.steep" />
        </div>
      </div>
      <span v-if="windowError.steep" class="field-error">{{ windowError.steep }}</span>
      <span v-else-if="recipeSteepNote" class="hint">
        For this brew. The recipe's: {{ recipeSteepNote }}.
        <button class="btn-link small" type="button" @click="resetWindow()">Use it</button>
      </span>
      <span v-else-if="steepWindow" class="hint">You get a reminder when it opens (Settings → Notifications).</span>
    </fieldset>
    <!-- Every other brew: the timer's target for this brew (espresso: the shot time), the recipe's for the batch to start with. -->
    <fieldset v-if="!longStyle && show('brew.window')" class="window">
      <legend>{{ espresso ? 'Target shot time' : 'Target finish' }}</legend>
      <div class="window-row">
        <div class="field">
          <label for="finish-from">From</label>
          <TimeInput id="finish-from" v-model="windowText.finishFrom" placeholder="m:ss" :aria-invalid="!!windowError.finish" @input="finishEdited = true" />
        </div>
        <span class="dash" aria-hidden="true">–</span>
        <div class="field">
          <label for="finish-to">To</label>
          <TimeInput id="finish-to" v-model="windowText.finishTo" placeholder="m:ss" :aria-invalid="!!windowError.finish" @input="finishEdited = true" />
        </div>
      </div>
      <span v-if="windowError.finish" class="field-error">{{ windowError.finish }}</span>
      <span v-else-if="recipeFinishNote" class="hint">
        For this brew. The recipe's{{ shiftSec ? ', for this batch' : '' }}: {{ recipeFinishNote }}.
        <button class="btn-link small" type="button" @click="resetWindow()">Use it</button>
      </span>
    </fieldset>
  </section>
</template>

<style scoped>
h2 {
  font-size: 1.1rem;
}
p {
  margin: 0;
}
.small {
  font-size: 0.85rem;
}
.batch {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.batch-label {
  font-weight: 600;
}
.recipe-summary {
  font-size: 0.9rem;
  margin-top: calc(-1 * var(--space-2));
}
.batch-reset {
  align-self: flex-start;
  margin: calc(-1 * var(--space-2)) 0 0 calc(-1 * var(--space-2));
}
.scale-slider label {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.scale-factor {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
.scale-slider input[type='range'] {
  width: 100%;
  min-height: var(--tap);
  margin: 0;
  accent-color: var(--brand);
  /* A vertical swipe over it scrolls the page; only a sideways drag moves it. */
  touch-action: pan-y;
}
/* ×1 sits a third of the way along: (1 − 0.5) / (2 − 0.5). */
.scale-ends {
  display: grid;
  grid-template-columns: 1fr 2fr;
  position: relative;
}
.scale-ends span:nth-child(2) {
  position: absolute;
  left: calc(100% / 3);
  transform: translateX(-50%);
}
.scale-ends span:last-child {
  justify-self: end;
}
.batch-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-2);
}
.batch-row.two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.batch-row input {
  width: 100%;
  min-width: 0;
}
.ratio-input {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}
.ratio-input span {
  color: var(--text-muted);
  white-space: nowrap;
}
.note {
  color: var(--brand);
  background: var(--brand-tint);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius);
}
.window {
  border: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.window legend {
  font-weight: 600;
  font-size: 0.9rem;
  padding: 0;
  margin-bottom: var(--space-1);
}
.window-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: end;
  gap: var(--space-2);
}
.window .dash {
  padding-bottom: 0.6rem;
  color: var(--text-muted);
}
.grind-hint {
  margin-top: calc(-1 * var(--space-2));
}
</style>
