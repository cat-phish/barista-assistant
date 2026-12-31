<script setup lang="ts">
// After easy mode saved a brew: the mistyped values it was saved without
// (EASY-MODE-53), and the way to fill them in.
import type { UnsavedValue } from '../composables/useEasySave';

defineProps<{ logId: string; values: readonly UnsavedValue[] }>();
</script>

<template>
  <div v-if="values.length" class="unsaved" role="status">
    <p v-for="v in values" :key="v.label">{{ v.label }} “{{ v.typed }}” wasn't saved: {{ v.error }}.</p>
    <RouterLink :to="{ name: 'journal-entry', params: { id: logId }, query: { edit: '1' } }">Edit entry</RouterLink>
  </div>
</template>

<style scoped>
.unsaved {
  color: var(--brand);
  background: var(--brand-tint);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius);
}
p {
  margin: 0;
}
</style>
