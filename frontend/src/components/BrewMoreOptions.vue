<script setup lang="ts">
// Easy mode's More options on brew setup: the cards most brews don't need,
// folded until asked for. Their values count either way, so one that stops
// the brew opens it, and keeps it open until it's fixed.
import { ref, useId, watch } from 'vue';

const props = defineProps<{ blocked: boolean }>(); // a value in here stops the brew
const open = ref(false);
const panelId = useId();
watch(
  () => props.blocked,
  (blocked) => {
    if (blocked) open.value = true;
  },
  { immediate: true },
);
function toggle(): void {
  open.value = props.blocked || !open.value;
}
</script>

<template>
  <div class="more-options stack">
    <button type="button" class="btn-link" :aria-expanded="open" :aria-controls="panelId" @click="toggle">
      More options <span aria-hidden="true">{{ open ? '▴' : '▾' }}</span>
    </button>
    <div v-if="open" :id="panelId" class="stack">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.btn-link {
  align-self: flex-start;
}
</style>
