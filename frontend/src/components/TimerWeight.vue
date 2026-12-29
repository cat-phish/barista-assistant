<script setup lang="ts">
// The connected scale's weight on the timer (docs/specs/features/F-BT-SCALE.md,
// BT-SCALE-21, 22): "142.3 / 150 g · 4.3 g/s", coloured near and over the
// target; "Lifted" while the brewer is off the scale (SCALE-START-23); without a
// scale, the slot. Its own component, so a new reading doesn't redraw the
// whole timer.
import { computed } from 'vue';
import { formatGrams } from '../lib/format';
import { nearTarget } from '../lib/btScale/steady';
import { useScaleStore } from '../stores/scale';

const props = defineProps<{ target: number | null; lifts?: boolean }>(); // lifts: this brew's start trigger includes a lift
const scale = useScaleStore();
const grams = computed(() => (scale.reading ? Math.round(scale.reading.weightG * 10) / 10 : null));
const near = computed(() => (scale.colour && grams.value !== null && props.target !== null ? nearTarget(grams.value, props.target) : null));
</script>

<template>
  <span v-if="lifts && scale.lifted" class="timer-weight"><span class="live">Lifted</span></span>
  <span v-else-if="scale.attached" class="timer-weight">
    <span class="live" :class="near">{{ grams?.toFixed(1) ?? '–' }}</span><template v-if="target !== null"> / {{ formatGrams(target) }}</template> g<template v-if="scale.reading"> · {{ Math.max(0, scale.reading.flowGs).toFixed(1) }} g/s</template>
  </span>
  <slot v-else />
</template>

<style scoped>
.timer-weight {
  color: var(--text);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.live {
  font-size: 1.15em;
  line-height: 1;
}
.near {
  color: var(--warning);
}
.over {
  color: var(--danger);
}
</style>
