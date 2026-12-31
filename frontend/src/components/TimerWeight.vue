<script setup lang="ts">
// The connected scale's weight on the timer (docs/specs/features/F-BT-SCALE.md,
// BT-SCALE-21, 22): "142.3 / 150 g · 4.5 g/s", coloured near and over the
// target; "Lifted" while the brewer is off the scale (SCALE-START-23); without a
// scale, the slot. big: a filter brew's readout, on two lines, with the
// pour rate's target and colour (docs/specs/features/F-POUR-RATE.md). Its own
// component, so a new reading doesn't redraw the whole timer.
import { computed } from 'vue';
import { formatGrams } from '../lib/format';
import { nearTarget } from '../lib/btScale/steady';
import { halfGrams, rateColour } from '../lib/pourRate';
import { round1, type ShotUnit } from '../lib/units';
import { useScaleStore } from '../stores/scale';

const props = defineProps<{
  target: number | null;
  lifts?: boolean; // this brew's start trigger includes a lift
  whole?: boolean; // target and colours in whole grams, rate in 0.5 g/s steps; else tenths (espresso, prep)
  big?: boolean;
  rateTarget?: number | null; // g/s, unrounded; big only
  targetUnit?: ShotUnit; // the target's; the live weight is always grams. Not for big
}>();
const scale = useScaleStore();
const shown = computed(() => (scale.reading ? round1(scale.reading.weightG).toFixed(1) : '–'));
// What the colours compare: whole grams, so 150.1 of 150 g isn't over (POUR-RATE-12).
const grams = computed(() => (scale.reading ? (props.whole ? Math.round(scale.reading.weightG) : round1(scale.reading.weightG)) : null));
const goal = computed(() => (props.target !== null && props.whole ? Math.round(props.target) : props.target));
const near = computed(() => (scale.colour && grams.value !== null && goal.value !== null ? nearTarget(grams.value, goal.value) : null));
const isLifted = computed(() => !!props.lifts && scale.lifted);
const rate = computed(() => {
  if (!scale.reading) return null;
  return props.whole ? halfGrams(scale.pourRate ?? 0) : Math.max(0, scale.reading.flowGs).toFixed(1);
});
// No colour once the weight is reached or while the brewer is lifted (POUR-RATE-9).
const rateClass = computed(() => {
  if (!scale.colour || scale.lifted || scale.pourRate === null || !props.rateTarget) return null;
  if (grams.value !== null && goal.value !== null && grams.value >= goal.value) return null;
  return rateColour(scale.pourRate, props.rateTarget);
});
</script>

<template>
  <span v-if="big && scale.attached" class="timer-weight big">
    <span class="weight" :class="{ long: (goal ?? 0) >= 1000 }">
      <span v-if="isLifted" class="live">Lifted</span>
      <template v-else><span class="live" :class="near">{{ shown }}</span><span class="of"> / {{ formatGrams(goal ?? 0) }} g</span></template>
    </span>
    <!-- Kept when empty, so the card doesn't jump. -->
    <span class="rate">
      <template v-if="rate !== null && !isLifted"><span class="live" :class="rateClass">{{ rate }}</span><span class="of"><template v-if="rateTarget"> / {{ halfGrams(rateTarget) }}</template> g/s</span></template>
    </span>
  </span>
  <span v-else-if="isLifted" class="timer-weight"><span class="live">Lifted</span></span>
  <span v-else-if="scale.attached" class="timer-weight">
    <span class="live" :class="near">{{ shown }}</span><template v-if="goal !== null && targetUnit === 'ml'"> g / {{ formatGrams(goal) }} ml</template><template v-else><template v-if="goal !== null"> / {{ formatGrams(goal) }}</template> g</template><template v-if="rate !== null"> · {{ rate }} g/s</template>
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
/* The biggest text on the card, read from the kettle (POUR-RATE-14). */
.big {
  display: flex;
  flex-direction: column;
  font-weight: 700;
}
.big .live {
  font-size: 1em;
}
.big .of {
  font-size: 0.55em;
}
/* Fits "142.3 / 150 g" beside "Until done" at 390 px. */
.big .weight .of {
  font-size: 0.45em;
}
.weight {
  font-size: 3rem;
  line-height: 1;
}
.weight.long {
  font-size: 2.4rem;
}
.rate {
  height: 1.1em;
  font-size: 2.2rem;
  line-height: 1.1;
}
/* A tablet held upright: the Galaxy Tab A is 601 px wide (POUR-RATE-15). */
@media (min-width: 560px) {
  .weight {
    font-size: 4.5rem;
  }
  .weight.long {
    font-size: 3.6rem;
  }
  .rate {
    font-size: 3.2rem;
  }
}
.near,
.off {
  color: var(--warning);
}
.over,
.wrong {
  color: var(--danger);
}
.good {
  color: var(--success);
}
</style>
