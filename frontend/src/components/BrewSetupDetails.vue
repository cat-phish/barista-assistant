<script setup lang="ts">
// The rest of the batch on brew setup: grinder speed, weights in and out, and
// the steep window or target finish. In the batch card, or under easy mode's
// More options.
import { computed } from 'vue';
import type { Grinder, Recipe } from '../api/types';
import type { useBrewBatch } from '../composables/useBrewBatch';
import type { useBrewWindow } from '../composables/useBrewWindow';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import type { BrewDraft, setupErrors } from '../lib/brewDraft';
import { isColdStyle, STEEP_TEMPS } from '../lib/coldBrew';
import { num } from '../lib/format';
import { grinderRetentionText } from '../lib/grinderRetention';
import TimeInput from './TimeInput.vue';
import UseWeightButton from './UseWeightButton.vue';

// Changed in place, as in BrewFields.
const draft = defineModel<BrewDraft>({ required: true });
const props = defineProps<{
  brewBatch: ReturnType<typeof useBrewBatch>;
  brewWindow: ReturnType<typeof useBrewWindow>;
  recipe: Recipe | null;
  grinder: Grinder | null;
  espresso: boolean;
  errors: ReturnType<typeof setupErrors>;
}>();
const { setupGroundOut } = props.brewBatch;
const { shiftSec, longStyle, windowText, finishEdited, windowError, steepWindow, recipeSteepNote, recipeFinishNote, resetWindow } = props.brewWindow;
const { show } = useFieldVisibility();
const setupRetention = computed(() => grinderRetentionText(num(draft.value.beanIn), num(draft.value.groundOut)));
const coldStyle = computed(() => isColdStyle(props.recipe?.style?.brewsLike));
</script>

<template>
  <div v-if="grinder?.variableSpeed && show('brew.rpm')" class="field">
    <label for="setup-rpm">Speed (RPM)</label>
    <input id="setup-rpm" v-model="draft.rpm" inputmode="numeric" :placeholder="grinder.rpmMin != null && grinder.rpmMax != null ? `${grinder.rpmMin}–${grinder.rpmMax}` : 'e.g. 900'" :aria-invalid="!!errors.rpm" :aria-describedby="errors.rpm ? 'setup-rpm-error' : undefined" />
    <span v-if="errors.rpm" id="setup-rpm-error" class="field-error">{{ errors.rpm }}</span>
  </div>
  <div v-if="show('brew.grinderWeights')" class="form-row">
    <div class="field">
      <label for="setup-bean-in">Beans in (g)</label>
      <input id="setup-bean-in" v-model="draft.beanIn" inputmode="decimal" placeholder="Before grinding" :aria-invalid="!!errors.beanIn" :aria-describedby="errors.beanIn ? 'setup-bean-in-error' : undefined" />
      <UseWeightButton field="Beans in" :value="draft.beanIn" :round-to="0.1" @use="draft.beanIn = $event" />
      <span v-if="errors.beanIn" id="setup-bean-in-error" class="field-error">{{ errors.beanIn }}</span>
    </div>
    <div class="field">
      <label for="setup-ground-out">Grounds out (g)</label>
      <input id="setup-ground-out" :value="draft.groundOut" inputmode="decimal" placeholder="Sets the dose" :aria-invalid="!!errors.groundOut" :aria-describedby="errors.groundOut ? 'setup-ground-out-error' : undefined" @input="setupGroundOut(($event.target as HTMLInputElement).value)" />
      <UseWeightButton field="Grounds out" :value="draft.groundOut" :round-to="0.1" @use="setupGroundOut" />
      <span v-if="errors.groundOut" id="setup-ground-out-error" class="field-error">{{ errors.groundOut }}</span>
      <span v-else-if="setupRetention" class="hint">{{ setupRetention }}</span>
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
</template>

<style scoped>
.small {
  font-size: 0.85rem;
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
</style>
