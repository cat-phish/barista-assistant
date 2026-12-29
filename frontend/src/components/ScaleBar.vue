<script setup lang="ts">
// The scale bar (docs/specs/features/F-BT-SCALE.md): Connect, then the live
// weight, battery and Tare of a Bluetooth scale. Nothing with the switch off
// (Settings → Brew setup). Plain is for the timer page, beside Cancel brew:
// no box or battery label, so it adds no height there.
import { computed } from 'vue';
import { useScaleStore } from '../stores/scale';

defineProps<{ plain?: boolean }>();
const scale = useScaleStore();
// Rounded first, so a hair under zero reads "0.0" and not "-0.0".
const weight = computed(() => (scale.reading ? (Math.round(scale.reading.weightG * 10) / 10).toFixed(1) : '–'));
</script>

<template>
  <section v-if="scale.enabled" class="scale-bar" :class="{ plain }" aria-label="Bluetooth scale">
    <div class="row">
      <template v-if="scale.status === 'connected'">
        <strong class="weight">{{ weight }} g</strong>
        <span v-if="scale.untested" class="badge">untested</span>
        <span v-if="scale.reading" class="muted battery"><span :class="{ 'visually-hidden': plain }">Battery </span>{{ scale.reading.batteryPct }}%</span>
        <button class="btn-link" type="button" :disabled="scale.taring" @click="scale.tare()">Tare</button>
      </template>
      <template v-else>
        <span class="muted status">{{ scale.overdue ? 'Waiting for scale…' : scale.status === 'reconnecting' ? 'Reconnecting…' : 'No scale' }}</span>
        <button class="btn-link" type="button" :disabled="scale.status === 'connecting'" @click="scale.connect()">
          {{ scale.status === 'connecting' ? 'Connecting…' : 'Connect' }}
        </button>
      </template>
    </div>
    <p v-if="scale.error" class="form-error" role="alert">{{ scale.error }}</p>
    <!-- A page can't tell that Bluetooth is off, so it can only say to check. -->
    <p v-else-if="scale.advise" class="muted advice">Check that the scale and Bluetooth are on: some phones turn Bluetooth off by themselves.</p>
  </section>
</template>

<style scoped>
.scale-bar {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
/* The same height connected or not, so nothing below it moves. */
.row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--tap);
  padding: 0 var(--space-3);
  white-space: nowrap;
}
.plain {
  flex: 1;
  min-width: 0;
  background: none;
  border: none;
}
.plain .row {
  justify-content: flex-end;
  padding: 0;
}
.scale-bar:not(.plain) .row > :last-child:not(:first-child) {
  margin-left: auto;
}
.status {
  overflow: hidden;
  text-overflow: ellipsis;
}
.weight {
  font-size: 1.25rem;
  font-variant-numeric: tabular-nums;
}
.battery {
  font-size: 0.85rem;
}
.advice {
  margin: 0;
  padding: 0 var(--space-3) var(--space-2);
  font-size: 0.85rem;
}
/* Beside Cancel brew on a phone, "Waiting for scale…" just fits. */
.plain .status {
  font-size: 0.9rem;
}
.plain .advice {
  padding: 0;
}
.btn-link:disabled {
  opacity: 0.6;
}
</style>
