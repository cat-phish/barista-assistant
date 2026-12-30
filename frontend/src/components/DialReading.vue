<script setup lang="ts">
// The line under a setting typed for a dial with turns: what was read
// ("2 turns, 4 clicks"), or why it can't be.
import { computed } from 'vue';
import { dialReading } from '../lib/dialForm';
import type { TurnsDial } from '../lib/grindDial';

const props = defineProps<{ dial: TurnsDial; text: string }>();
const reading = computed(() => dialReading(props.dial, props.text));
</script>

<template>
  <span v-if="reading.ok" class="hint">{{ reading.value }}</span>
  <span v-else class="field-error">{{ reading.error }}</span>
</template>
