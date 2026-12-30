<script setup lang="ts">
// Adds a grinder's new burrs as a grinder of their own (docs/api/grinders.md
// §3b, "new-burrs"; GRINDER-DATA-39 to 43).
import { computed, ref, watch } from 'vue';
import { ApiError, errorMessage } from '../api/client';
import type { NewBurrs } from '../api/grinders';
import type { Grinder } from '../api/types';
import { BURR_TYPES } from '../lib/equipment';
import { parseDecimal } from '../lib/format';
import ConfirmDialog from './ConfirmDialog.vue';

const props = defineProps<{ open: boolean; grinder: Grinder; save: (body: NewBurrs) => Promise<unknown> }>();
const emit = defineEmits<{ cancel: []; done: [] }>();

const burrs = ref('');
const typedName = ref<string | null>(null); // null = the suggested one
const burrType = ref<NewBurrs['burrType'] | ''>('');
const burrSize = ref('');
const archiveOld = ref(true);
const submitted = ref(false);
const busy = ref(false);
const takenName = ref(''); // the name the server refused
const error = ref('');

const name = computed({
  get: () => typedName.value ?? (burrs.value.trim() ? `${props.grinder.name} (${burrs.value.trim()})` : ''),
  set: (text) => (typedName.value = text),
});
const nameError = computed(() => {
  const text = name.value.trim();
  if (!text) return 'Required';
  if (text.length > 100) return 'Use at most 100 characters';
  return text === takenName.value ? 'A grinder with that name already exists' : '';
});
const size = computed(() => (burrSize.value.trim() ? parseDecimal(burrSize.value, { scale: 0, min: 10, max: 200 }) : null));

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    burrs.value = takenName.value = error.value = '';
    typedName.value = null;
    burrType.value = props.grinder.burrType ?? '';
    burrSize.value = props.grinder.burrSizeMm === null ? '' : String(props.grinder.burrSizeMm);
    archiveOld.value = true;
    submitted.value = false;
  },
);

async function submit(): Promise<void> {
  submitted.value = true;
  error.value = '';
  if (busy.value || nameError.value || size.value?.ok === false) return;
  const body = { name: name.value.trim(), burrType: burrType.value || null, burrSizeMm: size.value?.value ?? null, archiveOld: archiveOld.value };
  busy.value = true;
  try {
    await props.save(body);
    emit('done');
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) takenName.value = body.name;
    else error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <ConfirmDialog :open="open" :title="`New burrs in ${grinder.name}`" @cancel="emit('cancel')">
    <form id="new-burrs-form" class="stack" novalidate @submit.prevent="submit">
      <p>This adds a grinder with the same dial, range, power and speed. Brews, recipe settings, starting points, the usual adjustment and notes stay with {{ grinder.name }}.</p>
      <div class="field">
        <label for="new-burrs-burrs">New burrs</label>
        <input id="new-burrs-burrs" v-model="burrs" maxlength="100" placeholder="e.g. SSP MP" :disabled="busy" />
      </div>
      <div class="field">
        <label for="new-burrs-name">Name of the new grinder<span class="req" aria-hidden="true">*</span></label>
        <input id="new-burrs-name" v-model="name" aria-required="true" maxlength="100" :placeholder="`e.g. ${grinder.name} (SSP MP)`" :disabled="busy" :aria-invalid="submitted && !!nameError" />
        <span v-if="submitted && nameError" class="field-error" role="alert">{{ nameError }}</span>
      </div>
      <div class="form-row">
        <div class="field">
          <label for="new-burrs-type">Burrs</label>
          <select id="new-burrs-type" v-model="burrType" :disabled="busy">
            <option value="">Not set</option>
            <option v-for="(label, key) in BURR_TYPES" :key="key" :value="key">{{ label }}</option>
          </select>
        </div>
        <div class="field">
          <label for="new-burrs-size">Burr size (mm)</label>
          <input id="new-burrs-size" v-model="burrSize" inputmode="numeric" placeholder="e.g. 64" :disabled="busy" :aria-invalid="submitted && size?.ok === false" />
          <span v-if="submitted && size?.ok === false" class="field-error" role="alert">{{ size.error }}</span>
        </div>
      </div>
      <div v-if="!grinder.archivedAt" class="field">
        <label class="checkbox">
          <input id="new-burrs-archive" v-model="archiveOld" type="checkbox" :disabled="busy" />
          Archive the old entry
        </label>
        <span class="hint">You can restore it from the grinder list.</span>
      </div>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </form>
    <template #actions>
      <button class="btn btn-primary" type="submit" form="new-burrs-form" :disabled="busy">{{ busy ? 'Saving…' : 'Add grinder' }}</button>
      <button class="btn btn-secondary" type="button" :disabled="busy" @click="emit('cancel')">Cancel</button>
    </template>
  </ConfirmDialog>
</template>

<style scoped>
p {
  margin: 0;
}
</style>
