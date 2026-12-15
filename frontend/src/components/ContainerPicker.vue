<script setup lang="ts">
import { computed } from 'vue';
import type { Container } from '../api/containers';
import { formatGrams } from '../lib/format';

const props = defineProps<{
  id: string;
  label?: string;
  containers: Container[];
  disabled?: boolean;
  defaultId?: string | null;
  useDefault?: boolean;
  existingId?: string | null;
}>();
const value = defineModel<string | null>({ required: true });
const choices = computed(() => props.containers.filter((c) => !c.archivedAt || c.id === props.existingId));
const defaultName = computed(() => choices.value.find((c) => c.id === props.defaultId && !c.archivedAt)?.name);
</script>

<template>
  <div class="field">
    <label :for="id">{{ label ?? 'Container' }}</label>
    <select :id="id" v-model="value" :disabled="disabled">
      <option v-if="useDefault" value="default">{{ defaultName ? `Use default (${defaultName})` : 'Use workspace default' }}</option>
      <option :value="null">None</option>
      <option v-for="c in choices" :key="c.id" :value="c.id">
        {{ c.name }} ({{ formatGrams(c.weightGrams) }} g){{ c.archivedAt ? ' (archived)' : '' }}
      </option>
    </select>
  </div>
</template>
