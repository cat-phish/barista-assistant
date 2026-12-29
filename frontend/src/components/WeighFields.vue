<script setup lang="ts">
// One bean's weigh-in (F-INVENTORY INVENTORY-10, 11, 15): container, scale
// reading, and what it comes to. Used by the Do inventory list and Weigh.
import { computed } from 'vue';
import type { Container } from '../api/containers';
import type { Bean } from '../api/types';
import ContainerPicker from './ContainerPicker.vue';
import UseWeightButton from './UseWeightButton.vue';
import { changeLabel, countResult, type CountEntry } from '../lib/inventory';

const props = defineProps<{
  id: string;
  bean: Bean;
  containers: Container[];
  containersDisabled?: boolean;
}>();
const entry = defineModel<CountEntry>({ required: true });
const result = computed(() => countResult(props.bean, entry.value, props.containers));
const field = <K extends 'containerId' | 'gross'>(key: K) =>
  computed({ get: () => entry.value[key], set: (value: CountEntry[K]) => (entry.value = { ...entry.value, [key]: value }) });
const containerId = field('containerId');
const gross = field('gross');
</script>

<template>
  <div class="weigh">
    <ContainerPicker :id="`${id}-container`" v-model="containerId" :containers="containers" :existing-id="bean.containerId" :disabled="containersDisabled" />
    <div class="field">
      <label :for="`${id}-gross`">On the scale (g)</label>
      <input :id="`${id}-gross`" v-model="gross" type="text" inputmode="decimal" autocomplete="off" :disabled="entry.mark !== null"
        :aria-invalid="result.kind === 'error'" :aria-describedby="`${id}-result`" />
      <UseWeightButton field="On the scale" :value="entry.gross" :round-to="0.1" :disabled="entry.mark !== null" @use="gross = $event" />
    </div>
    <p :id="`${id}-result`" class="result small" aria-live="polite">
      <span v-if="result.kind === 'weighed'">
        Net {{ result.net }} g ({{ changeLabel(result.change) }})<span v-if="result.noContainer" class="muted"> · no container: gross used as net</span>
      </span>
      <span v-else-if="result.kind === 'error'" class="form-error">{{ result.error }}</span>
      <span v-else-if="result.kind === 'matches'">Matches: stays {{ bean.inventoryWeightGrams }} g</span>
      <span v-else-if="entry.mark === 'skip'" class="muted">Skipped</span>
      <span v-else class="muted">Now {{ bean.inventoryWeightGrams }} g</span>
    </p>
  </div>
</template>

<style scoped>
.weigh {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  gap: 0.5rem 1rem;
  align-items: start;
}
.result {
  grid-column: 1 / -1;
  margin: 0;
}
</style>
