<script setup lang="ts">
// How the grinder's dial writes a setting (docs/api/grinders.md §3b, "Dial
// style"), part of GrinderFields.
import { computed } from 'vue';
import { DIAL_STYLE_LABELS, type DialForm, type DialFormErrors, dialExamples, parseDial } from '../lib/dialForm';
import { hasTurns } from '../lib/grindDial';

const form = defineModel<DialForm>({ required: true });
defineProps<{ idPrefix: string; errors: DialFormErrors; showErrors: boolean }>();

const dial = computed(() => {
  const { dial } = parseDial(form.value);
  return dial && hasTurns(dial) ? dial : null;
});
</script>

<template>
  <div class="field">
    <label :for="`${idPrefix}-dial-style`">Dial style</label>
    <select :id="`${idPrefix}-dial-style`" v-model="form.dialStyle">
      <option v-for="(label, key) in DIAL_STYLE_LABELS" :key="key" :value="key">{{ label }}</option>
    </select>
    <span class="hint">How the grinder writes a setting: 20, 2.42 (2 turns, 42 clicks) or 2.1.0 (2 turns, number 1, 0 clicks).</span>
  </div>
  <div v-if="form.dialStyle === 'turns'" class="field">
    <label :for="`${idPrefix}-clicks-per-turn`">Clicks per turn<span class="req" aria-hidden="true">*</span></label>
    <input :id="`${idPrefix}-clicks-per-turn`" v-model="form.clicksPerTurn" aria-required="true" inputmode="numeric" placeholder="e.g. 60" :aria-invalid="showErrors && !!errors.clicksPerTurn" />
    <span v-if="showErrors && errors.clicksPerTurn" class="field-error">{{ errors.clicksPerTurn }}</span>
  </div>
  <template v-else-if="form.dialStyle === 'numbers'">
    <div class="form-row">
      <div class="field">
        <label :for="`${idPrefix}-numbers-per-turn`">Numbers per turn<span class="req" aria-hidden="true">*</span></label>
        <input :id="`${idPrefix}-numbers-per-turn`" v-model="form.numbersPerTurn" aria-required="true" inputmode="numeric" placeholder="e.g. 10" :aria-invalid="showErrors && !!errors.numbersPerTurn" />
        <span v-if="showErrors && errors.numbersPerTurn" class="field-error">{{ errors.numbersPerTurn }}</span>
      </div>
      <div class="field">
        <label :for="`${idPrefix}-clicks-per-number`">Clicks per number<span class="req" aria-hidden="true">*</span></label>
        <input :id="`${idPrefix}-clicks-per-number`" v-model="form.clicksPerNumber" aria-required="true" inputmode="numeric" placeholder="e.g. 3" :aria-invalid="showErrors && !!errors.clicksPerNumber" />
        <span v-if="showErrors && errors.clicksPerNumber" class="field-error">{{ errors.clicksPerNumber }}</span>
      </div>
    </div>
    <label class="checkbox">
      <input :id="`${idPrefix}-numbers-backwards`" v-model="form.numbersBackwards" type="checkbox" />
      Numbers run backwards within a turn (1.9 is finer than 1.5)
    </label>
  </template>
  <p v-if="dial" class="dial-check" aria-live="polite">
    <template v-if="dial.dialStyle === 'numbers'">{{ dial.clicksPerTurn }} clicks per turn. </template>From fine to coarse: {{ dialExamples(dial) }}
  </p>
</template>

<style scoped>
.dial-check {
  margin: 0;
  font-size: 0.85rem;
  color: var(--text-muted);
}
</style>
