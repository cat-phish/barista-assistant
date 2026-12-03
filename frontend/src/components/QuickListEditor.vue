<script setup lang="ts">
// A quick entry list (docs/api/auth.md §1 quickEntry): tick the fields to
// ask, ↑/↓ to order them. The ticked ones come first, in their order.
import { computed } from 'vue';
import type { QuickKey } from '../api/types';
import { moveQuick, QUICK_OPTIONS, toggleQuick } from '../lib/quickEntry';

const props = defineProps<{ list: QuickKey[]; disabled?: boolean }>();
const emit = defineEmits<{ (e: 'change', list: QuickKey[]): void }>();
const rows = computed(() => [...props.list.map((k) => QUICK_OPTIONS.find((o) => o.key === k)!), ...QUICK_OPTIONS.filter((o) => !props.list.includes(o.key))]);
</script>

<template>
  <fieldset class="quick-list" :disabled="disabled">
    <legend class="visually-hidden">Fields asked, in order</legend>
    <div v-for="o in rows" :key="o.key" class="quick-row">
      <label class="checkbox">
        <input type="checkbox" :checked="list.includes(o.key)" @change="emit('change', toggleQuick(list, o.key, ($event.target as HTMLInputElement).checked))" />
        <span>{{ o.label }}</span>
      </label>
      <template v-if="list.includes(o.key)">
        <button class="btn-link" type="button" :disabled="list.indexOf(o.key) === 0" :aria-label="`Move ${o.label} up`" @click="emit('change', moveQuick(list, o.key, -1))">↑</button>
        <button class="btn-link" type="button" :disabled="list.indexOf(o.key) === list.length - 1" :aria-label="`Move ${o.label} down`" @click="emit('change', moveQuick(list, o.key, 1))">↓</button>
      </template>
    </div>
  </fieldset>
</template>

<style scoped>
.quick-list {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.quick-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
</style>
