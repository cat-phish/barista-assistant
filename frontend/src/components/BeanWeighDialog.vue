<script setup lang="ts">
// Weigh one bean (F-INVENTORY INVENTORY-15): the same row as Do inventory.
import { computed, ref, watch } from 'vue';
import { beansApi } from '../api/beans';
import { errorMessage } from '../api/client';
import type { Container } from '../api/containers';
import type { Bean } from '../api/types';
import { batchSuffix } from '../lib/beans';
import { countResult, startEntry, toCount, type CountEntry } from '../lib/inventory';
import ConfirmDialog from './ConfirmDialog.vue';
import WeighFields from './WeighFields.vue';

const props = defineProps<{
  bean: Bean | null;
  workspaceId: string | null;
  containers: Container[];
  containersLoading: boolean;
  containerError: string;
}>();

const emit = defineEmits<{
  close: [];
  saved: [bean: Bean];
}>();

const entry = ref<CountEntry>({ containerId: null, gross: '', mark: null });
const error = ref('');
const saving = ref(false);

watch(
  () => props.bean,
  (bean) => {
    if (!bean) return;
    entry.value = startEntry(bean);
    error.value = '';
  },
);

const result = computed(() => (props.bean ? countResult(props.bean, entry.value, props.containers) : null));
const title = computed(() => (props.bean ? `Weigh ${props.bean.roasterName} ${props.bean.beanName}${batchSuffix(props.bean)}` : 'Weigh'));
const pickerDisabled = computed(() => props.containersLoading || !!props.containerError);

async function save(matches: boolean): Promise<void> {
  if (!props.workspaceId || !props.bean) return;
  const next: CountEntry = { ...entry.value, mark: matches ? 'matches' : null };
  const count = toCount(props.bean, next, countResult(props.bean, next, props.containers));
  if (!count) return;
  saving.value = true;
  error.value = '';
  try {
    const {
      beans: [updated],
    } = await beansApi.count(props.workspaceId, [count]);
    if (updated) emit('saved', updated);
    emit('close');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <ConfirmDialog :open="bean !== null" :title="title" @cancel="emit('close')">
    <form v-if="bean" id="weigh-form" class="stack" @submit.prevent="save(false)">
      <p class="muted small">Put it on the scale in its container. Stock becomes the weight minus the container.</p>
      <WeighFields id="weigh" v-model="entry" :bean="bean" :containers="containers" :containers-disabled="pickerDisabled" />
      <p v-if="containerError" class="form-error" role="alert">Could not load containers. {{ containerError }}</p>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </form>
    <template #actions>
      <button class="btn btn-primary" type="submit" form="weigh-form" :disabled="saving || containersLoading || result?.kind !== 'weighed'">Save</button>
      <button class="btn btn-secondary" type="button" :disabled="saving || containersLoading" @click="save(true)">Matches</button>
      <button class="btn btn-secondary" type="button" :disabled="saving" @click="emit('close')">Cancel</button>
    </template>
  </ConfirmDialog>
</template>
