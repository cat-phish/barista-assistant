<script setup lang="ts">
// Freeze/thaw, rest, and make-active dialogs for a bean, sharing the container
// pick + state default logic (docs/api/beans.md §4, F-INVENTORY).
import { computed, ref, watch } from 'vue';
import { beansApi } from '../api/beans';
import { errorMessage } from '../api/client';
import type { Container } from '../api/containers';
import type { Bean, DefaultContainerState, WorkspaceSettings } from '../api/types';
import { batchSuffix, latestThaw } from '../lib/beans';
import { localDateInput, toDateInput } from '../lib/format';
import ConfirmDialog from './ConfirmDialog.vue';
import ContainerPicker from './ContainerPicker.vue';

export type BeanStateAction = { kind: 'freeze' | 'rest' | 'activate'; bean: Bean };

const props = defineProps<{
  action: BeanStateAction | null;
  workspaceId: string | null;
  containers: Container[];
  containersLoading: boolean;
  containerError: string;
  defaultContainers: WorkspaceSettings['defaultContainers'];
  restingInBrewPickerDefault: boolean;
}>();

const emit = defineEmits<{
  close: [];
  saved: [bean: Bean, collapseRow?: boolean];
}>();

const beanTitle = (b: Bean) => `${b.roasterName} ${b.beanName}${batchSuffix(b)}`;
const openFreeze = (b: Bean) => b.freezePeriods.find((p) => p.thawedOn === null);

const plusDays = (n: number) => {
  const [y, m, d] = localDateInput().split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
};

// All state dialogs share the current pick. Until it is changed, a usable
// state default wins, then the bean's existing container.
const dialogContainer = ref<string | null>();
const pickerDisabled = computed(() => props.containersLoading || !!props.containerError);
function containerFor(bean: Bean, state: DefaultContainerState): string | null {
  if (dialogContainer.value !== undefined) return dialogContainer.value;
  const defaultId = props.defaultContainers[state];
  return defaultId && props.containers.some((c) => c.id === defaultId && !c.archivedAt) ? defaultId : bean.containerId;
}
const containerChange = (bean: Bean, state: DefaultContainerState) => {
  const selected = containerFor(bean, state);
  return selected === bean.containerId ? undefined : selected;
};

const freezeTarget = computed(() => (props.action?.kind === 'freeze' ? props.action.bean : null));
const restTarget = computed(() => (props.action?.kind === 'rest' ? props.action.bean : null));
const activateTarget = computed(() => (props.action?.kind === 'activate' ? props.action.bean : null));

const freezeDate = ref('');
const restOn = ref('');
const restInPicker = ref(true);
const error = ref('');
const busy = ref(false);

watch(
  () => props.action,
  (next) => {
    if (!next) return;
    dialogContainer.value = undefined;
    error.value = '';
    if (next.kind === 'freeze') {
      freezeDate.value = localDateInput();
    } else if (next.kind === 'rest') {
      restOn.value = next.bean.restingUntil ?? plusDays(7);
      restInPicker.value = next.bean.restingUntil ? next.bean.restInBrewPicker : props.restingInBrewPickerDefault;
    }
  },
);

const freezeAction = computed(() => (freezeTarget.value && openFreeze(freezeTarget.value) ? 'thaw' : 'freeze'));
// Same limits as the API: not before the roast / last thaw / freeze start, not in the future.
const freezeMin = computed(() => {
  const bean = freezeTarget.value;
  if (!bean) return '';
  const open = openFreeze(bean);
  if (open) return open.frozenOn;
  const lastThaw = latestThaw(bean.freezePeriods);
  const roast = toDateInput(bean.roastDate);
  return lastThaw > roast ? lastThaw : roast;
});

async function confirmFreeze(): Promise<void> {
  const bean = freezeTarget.value;
  if (!props.workspaceId || !bean || !freezeDate.value) return;
  busy.value = true;
  error.value = '';
  try {
    const { bean: updated } =
      freezeAction.value === 'freeze'
        ? await beansApi.freeze(props.workspaceId, bean.id, freezeDate.value, containerChange(bean, 'frozen'))
        : await beansApi.thaw(props.workspaceId, bean.id, freezeDate.value, containerChange(bean, 'thawed'));
    emit('saved', updated);
    emit('close');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}

async function saveRest(): Promise<void> {
  const bean = restTarget.value;
  if (!props.workspaceId || !bean || !restOn.value) return;
  busy.value = true;
  error.value = '';
  try {
    const { bean: updated } = await beansApi.update(props.workspaceId, bean.id, {
      restingUntil: restOn.value,
      restInBrewPicker: restInPicker.value,
      containerId: containerChange(bean, 'resting'),
    });
    emit('saved', updated, true);
    emit('close');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}

async function activate(freeze: boolean): Promise<void> {
  const bean = activateTarget.value;
  if (!props.workspaceId || !bean) return;
  busy.value = true;
  error.value = '';
  try {
    const containerId = containerChange(bean, 'madeActive');
    const { bean: updated } = freeze
      ? await beansApi.freeze(props.workspaceId, bean.id, localDateInput(), containerId)
      : await beansApi.update(props.workspaceId, bean.id, { restingUntil: null, containerId });
    emit('saved', updated, true);
    emit('close');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <ConfirmDialog
    :open="freezeTarget !== null"
    :title="freezeAction === 'freeze' ? 'Freeze this bean?' : 'Thaw this bean?'"
    @cancel="emit('close')"
  >
    <form id="freeze-form" class="stack" @submit.prevent="confirmFreeze">
      <p v-if="freezeAction === 'freeze'">
        Its roast age stops counting while frozen and picks up again when you thaw it.
      </p>
      <p v-else>Its roast age starts counting again from where it paused.</p>
      <div class="field">
        <label for="freeze-date">{{ freezeAction === 'freeze' ? 'Frozen on' : 'Thawed on' }}<span class="req" aria-hidden="true">*</span></label>
        <input id="freeze-date" aria-required="true" v-model="freezeDate" type="date" :min="freezeMin || undefined" :max="localDateInput()" required />
      </div>
      <ContainerPicker v-if="freezeTarget" id="freeze-container" :model-value="containerFor(freezeTarget, freezeAction === 'freeze' ? 'frozen' : 'thawed')"
        :containers="containers" :existing-id="freezeTarget.containerId" :disabled="pickerDisabled"
        @update:model-value="dialogContainer = $event" />
      <p v-if="containerError" class="form-error" role="alert">Could not load containers. {{ containerError }}</p>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </form>
    <template #actions>
      <button class="btn btn-primary" type="submit" form="freeze-form" :disabled="busy || containersLoading || !freezeDate">
        {{ freezeAction === 'freeze' ? 'Freeze' : 'Thaw' }}
      </button>
      <button class="btn btn-secondary" type="button" :disabled="busy" @click="emit('close')">Cancel</button>
    </template>
  </ConfirmDialog>

  <ConfirmDialog :open="restTarget !== null" :title="restTarget?.restingUntil ? 'Change the rest' : 'Rest this bean?'" @cancel="emit('close')">
    <form id="rest-form" class="stack" @submit.prevent="saveRest">
      <p>{{ restTarget && beanTitle(restTarget) }} moves to Resting while it ages. It stays there until you make it active.</p>
      <div class="field">
        <label for="rest-on">Ready on<span class="req" aria-hidden="true">*</span></label>
        <input id="rest-on" v-model="restOn" aria-required="true" type="date" required />
      </div>
      <label class="checkbox">
        <input v-model="restInPicker" type="checkbox" />
        Show in the brew picker while resting
      </label>
      <p class="muted small">You get a reminder the morning it's ready, if rest reminders are on in Settings → Notifications.</p>
      <ContainerPicker v-if="restTarget" id="rest-container" :model-value="containerFor(restTarget, 'resting')"
        :containers="containers" :existing-id="restTarget.containerId" :disabled="pickerDisabled"
        @update:model-value="dialogContainer = $event" />
      <p v-if="containerError" class="form-error" role="alert">Could not load containers. {{ containerError }}</p>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </form>
    <template #actions>
      <button class="btn btn-primary" type="submit" form="rest-form" :disabled="busy || containersLoading || !restOn">{{ restTarget?.restingUntil ? 'Save' : 'Rest' }}</button>
      <button class="btn btn-secondary" type="button" :disabled="busy" @click="emit('close')">Cancel</button>
    </template>
  </ConfirmDialog>

  <ConfirmDialog :open="activateTarget !== null" title="Make this bean active?" @cancel="emit('close')">
    <p>
      {{ activateTarget && beanTitle(activateTarget) }} moves to Active.
      Freeze it to stop its roast age here; it stays active while frozen.
    </p>
    <ContainerPicker v-if="activateTarget" id="active-container" :model-value="containerFor(activateTarget, 'madeActive')"
      :containers="containers" :existing-id="activateTarget.containerId" :disabled="pickerDisabled"
      @update:model-value="dialogContainer = $event" />
    <p v-if="containerError" class="form-error" role="alert">Could not load containers. {{ containerError }}</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <template #actions>
      <button class="btn btn-primary" type="button" :disabled="busy || containersLoading" @click="activate(false)">Make active</button>
      <button class="btn btn-secondary" type="button" :disabled="busy || containersLoading" @click="activate(true)">Freeze and make active</button>
      <button class="btn btn-secondary" type="button" :disabled="busy" @click="emit('close')">Cancel</button>
    </template>
  </ConfirmDialog>
</template>
