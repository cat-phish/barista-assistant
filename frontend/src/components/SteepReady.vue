<script setup lang="ts">
// Easy mode's It's ready (docs/specs/features/F-EASY-MODE.md, EASY-MODE-33),
// in place of Finish on a steeping brew's journal entry: saves the time since
// the start as the steep time. The entry then shows EasyRating.vue.
import { ref } from 'vue';
import { brewLogsApi } from '../api/brews';
import { errorMessage } from '../api/client';
import type { BrewLog } from '../api/types';
import { steepSoFarSec } from '../lib/coldBrew';
import { useWorkspaceStore } from '../stores/workspace';

const props = defineProps<{ log: BrewLog }>();
const emit = defineEmits<{ ready: [log: BrewLog] }>();
const workspaces = useWorkspaceStore();

const saving = ref(false);
const error = ref('');
async function finish(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  saving.value = true;
  error.value = '';
  try {
    emit('ready', (await brewLogsApi.update(ws, props.log.id, { steeping: false, actualTimeSec: steepSoFarSec(props.log.timestamp) })).brewLog);
  } catch (err) {
    error.value = `Couldn't save, so the brew is still steeping: ${errorMessage(err)}`;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="stack">
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <button class="btn btn-primary btn-block" type="button" :disabled="saving" @click="finish">{{ saving ? 'Saving…' : "It's ready" }}</button>
  </div>
</template>
