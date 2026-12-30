<script setup lang="ts">
// A grind setting's box, read and written the way the grinder's dial does
// (docs/specs/features/F-GRIND-DIAL.md). On a dial with turns the line under
// it says what was read, or what's wrong, while typing. The label is the form's.
import { computed } from 'vue';
import { type Dial, hasTurns, writeDial } from '../lib/grindDial';
import { parseGrind } from '../lib/format';
import { grindNudge } from '../lib/nudge';
import DialReading from './DialReading.vue';
import NudgeButtons from './NudgeButtons.vue';

const model = defineModel<string>({ required: true });
const props = defineProps<{
  id: string;
  dial: Dial | null; // the grinder's; null = none chosen, so a plain number
  error?: string; // for a plain number: when to show it is the form's choice
  nudge?: boolean; // the −/+ buttons
  required?: boolean;
  placeholder?: string; // for a plain number, instead of an example
}>();
const turns = computed(() => (props.dial && hasTurns(props.dial) ? props.dial : null));
const hint = computed(() => (turns.value ? `e.g. ${writeDial(turns.value, turns.value.clicksPerTurn)}` : (props.placeholder ?? 'e.g. 20')));
const reading = computed(() => turns.value !== null && model.value.trim() !== '');
const invalid = computed(() => (reading.value ? !parseGrind(model.value, turns.value).ok : !!props.error));
</script>

<template>
  <input :id="id" v-model="model" inputmode="decimal" :placeholder="hint" :aria-required="required || undefined" :aria-invalid="invalid" :aria-describedby="reading ? `${id}-reading` : undefined" />
  <DialReading v-if="turns && reading" :id="`${id}-reading`" :dial="turns" :text="model" />
  <NudgeButtons v-if="nudge" v-model="model" :spec="grindNudge(dial)" label="Adjust the grind setting" />
  <span v-if="error && !reading" class="field-error">{{ error }}</span>
</template>
