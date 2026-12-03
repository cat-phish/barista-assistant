<script setup lang="ts">
// A brewer's or recipe's own quick entry list (docs/api/auth.md §1
// quickEntry), opened from its form. It's yours, not the workspace's, and
// saves as soon as it changes, apart from the form's own Save.
import { computed, ref, watch } from 'vue';
import { errorMessage } from '../api/client';
import type { QuickEntry, QuickKey } from '../api/types';
import { DEFAULT_PREFERENCES, usePreferences } from '../composables/usePreferences';
import { quickLabel, quickList } from '../lib/quickEntry';
import { useAuthStore } from '../stores/auth';
import QuickListEditor from './QuickListEditor.vue';

const props = defineProps<{ open: boolean; kind: 'brewer' | 'recipe'; id: string; name: string; brewerId?: string | null }>();
const emit = defineEmits<{ (e: 'close'): void }>();
const auth = useAuthStore();
const { prefs } = usePreferences();
const dialog = ref<HTMLDialogElement | null>(null);
const saving = ref(false);
const error = ref('');

const quick = computed<QuickEntry>(() => prefs.value.quickEntry ?? DEFAULT_PREFERENCES.quickEntry);
const own = computed(() => (props.kind === 'brewer' ? quick.value.brewers : quick.value.recipes)[props.id]);
// What it uses without its own: a recipe its brewer's, else yours.
const inherited = computed(() => (props.kind === 'recipe' ? quickList(quick.value, { brewerId: props.brewerId ?? null, recipeId: null }) : quick.value.fields));
const inheritedFrom = computed(() => (props.kind === 'recipe' && props.brewerId && quick.value.brewers[props.brewerId] ? "its brewer's list" : 'your own list'));

async function setList(list: QuickKey[] | null): Promise<void> {
  const map = { ...(props.kind === 'brewer' ? quick.value.brewers : quick.value.recipes) };
  if (list) map[props.id] = list;
  else delete map[props.id];
  saving.value = true;
  error.value = '';
  try {
    await auth.setPreferences({ quickEntry: { ...quick.value, [props.kind === 'brewer' ? 'brewers' : 'recipes']: map } });
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

watch(
  () => props.open,
  (open) => {
    if (open && !dialog.value?.open) dialog.value?.showModal();
    if (!open && dialog.value?.open) dialog.value.close();
  },
  { flush: 'post' },
);
</script>

<template>
  <dialog ref="dialog" class="quick-lists" aria-labelledby="quick-lists-title" @cancel.prevent="emit('close')">
    <h2 id="quick-lists-title">Quick entry for {{ name }}</h2>
    <p class="muted small">The fields the pop-up after Finish on the timer asks for, one at a time, when you brew with this {{ kind }}. Just for you; saved as you change it.</p>
    <template v-if="own">
      <QuickListEditor :list="own" :disabled="saving" @change="setList" />
      <button class="btn-link small" type="button" :disabled="saving" @click="setList(null)">Use {{ inheritedFrom }} instead</button>
    </template>
    <template v-else>
      <p class="small">Uses {{ inheritedFrom }}: {{ inherited.length ? inherited.map(quickLabel).join(', ') : 'no fields, so no pop-up' }}.</p>
      <button class="btn btn-secondary" type="button" :disabled="saving" @click="setList([...inherited])">Give it its own list</button>
    </template>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <div class="actions">
      <button class="btn btn-primary" type="button" @click="emit('close')">Done</button>
    </div>
  </dialog>
</template>

<style scoped>
.quick-lists {
  width: min(440px, calc(100vw - 2 * var(--space-3)));
  max-height: calc(100dvh - 2 * var(--space-3));
  border: none;
  border-radius: var(--radius-lg);
  padding: var(--space-4);
  background: var(--surface);
  color: var(--text);
}
.quick-lists::backdrop {
  background: rgb(0 0 0 / 0.45);
}
.quick-lists > * + * {
  margin-top: var(--space-3);
}
h2 {
  font-size: 1.2rem;
}
.small {
  font-size: 0.9rem;
}
.actions {
  display: flex;
  justify-content: flex-end;
}
</style>
