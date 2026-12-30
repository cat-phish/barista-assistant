<script setup lang="ts">
// Shifts a grinder's saved settings after its zero point moved, and shows what
// that does first (docs/api/grinders.md §3b, "recalibrate"; GRINDER-DATA-30 to 37).
import { computed, ref, watch } from 'vue';
import { errorMessage } from '../api/client';
import type { Recalibrate, Recalibration } from '../api/grinders';
import type { Grinder } from '../api/types';
import { coveredText } from '../lib/dialChange';
import { formatGrind, formatSigned, parseDecimal } from '../lib/format';
import { hasTurns, MAX_CLICKS } from '../lib/grindDial';
import ConfirmDialog from './ConfirmDialog.vue';
import HeldSettingList from './HeldSettingList.vue';

const props = defineProps<{ open: boolean; grinder: Grinder; run: (body: Recalibrate) => Promise<Recalibration> }>();
const emit = defineEmits<{ cancel: []; done: [] }>();

const sign = ref<'' | '+' | '-'>('');
const amount = ref('');
const from = ref('');
const to = ref('');
const includeRecipes = ref(true);
const understood = ref(false);
const preview = ref<Recalibration | null>(null);
const loading = ref(false);
const busy = ref(false);
const error = ref('');

const turns = computed(() => hasTurns(props.grinder));
const parsedAmount = computed(() => (amount.value.trim() ? parseDecimal(amount.value, { scale: turns.value ? 0 : 2, min: 0, max: MAX_CLICKS, exclusiveMin: true }) : null));
const wrongRange = computed(() => !!from.value && !!to.value && to.value < from.value);
// null until it's filled in right.
const change = computed<Omit<Recalibrate, 'dryRun'> | null>(() =>
  sign.value && parsedAmount.value?.ok && !wrongRange.value
    ? { shift: sign.value === '-' ? -parsedAmount.value.value : parsedAmount.value.value, from: from.value || null, to: to.value || null, includeRecipes: includeRecipes.value }
    : null,
);
const nothing = computed(() => {
  const c = preview.value?.counts;
  return !!c && c.brews + c.recipes + c.startingPoints + c.experiments === 0;
});
const possible = computed(() => !!preview.value?.mayApply && preview.value.inTheWay.length === 0 && !nothing.value);

let request = 0;
async function loadPreview(): Promise<void> {
  const mine = ++request;
  understood.value = false;
  error.value = '';
  loading.value = change.value !== null;
  if (!change.value) {
    preview.value = null;
    return;
  }
  try {
    const loaded = await props.run({ ...change.value, dryRun: true });
    if (mine === request) preview.value = loaded;
  } catch (err) {
    if (mine !== request) return;
    preview.value = null;
    error.value = errorMessage(err);
  } finally {
    if (mine === request) loading.value = false;
  }
}
watch(
  () => props.open,
  (open) => {
    if (!open) return;
    sign.value = '';
    amount.value = from.value = to.value = '';
    includeRecipes.value = true;
  },
);
watch([() => props.open, change], () => {
  if (props.open) void loadPreview();
});

async function confirm(): Promise<void> {
  if (!change.value) return;
  busy.value = true;
  try {
    await props.run({ ...change.value, dryRun: false });
    emit('done');
  } catch (err) {
    await loadPreview(); // a brew saved meanwhile may be why
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <ConfirmDialog :open="open" :title="`Recalibrate ${grinder.name}`" @cancel="emit('cancel')">
    <p>For when the grinder's zero point has moved. If a coffee now needs a setting 3 {{ turns ? 'clicks ' : '' }}lower than before, choose − and 3.</p>
    <fieldset class="choices">
      <legend>Move the saved settings<span class="req" aria-hidden="true">*</span></legend>
      <label class="checkbox"><input v-model="sign" type="radio" name="recalibrate-sign" value="+" aria-required="true" :disabled="busy" /> + (higher)</label>
      <label class="checkbox"><input v-model="sign" type="radio" name="recalibrate-sign" value="-" aria-required="true" :disabled="busy" /> − (lower)</label>
    </fieldset>
    <div class="field">
      <label for="recalibrate-amount">Amount{{ turns ? ' in clicks' : '' }}<span class="req" aria-hidden="true">*</span></label>
      <input id="recalibrate-amount" v-model="amount" aria-required="true" :inputmode="turns ? 'numeric' : 'decimal'" placeholder="e.g. 3" :disabled="busy" :aria-invalid="parsedAmount?.ok === false" />
      <span v-if="parsedAmount?.ok === false" class="field-error">{{ parsedAmount.error }}</span>
    </div>
    <div class="form-row">
      <div class="field">
        <label for="recalibrate-from">Brews from</label>
        <input id="recalibrate-from" v-model="from" type="date" :disabled="busy" :aria-invalid="wrongRange" />
      </div>
      <div class="field">
        <label for="recalibrate-to">Brews to</label>
        <input id="recalibrate-to" v-model="to" type="date" :disabled="busy" :aria-invalid="wrongRange" />
      </div>
    </div>
    <p v-if="wrongRange" class="field-error">The last day can't be before the first</p>
    <p v-else class="hint">Both days count. Leave them empty for all brews.</p>
    <label class="checkbox">
      <input id="recalibrate-recipes" v-model="includeRecipes" type="checkbox" :disabled="busy" />
      Also update recipes and starting points
    </label>
    <p class="hint">All of them, whatever the dates, and the base grind of open experiments.</p>
    <p v-if="grinder.offsetMode === 'typed'" class="typed-offset">Your typed offset stays at {{ formatSigned(grinder.offsetValue ?? 0) }}. Check that it's still right.</p>
    <p>This changes the saved settings for everyone in this workspace.</p>

    <p v-if="loading && !preview" class="muted" aria-live="polite">Checking the saved settings…</p>
    <p v-if="nothing">No saved settings to change.</p>
    <template v-else-if="preview">
      <p>
        It covers {{ coveredText(preview.counts) }}.
        <template v-if="preview.counts.othersBrews">{{ preview.counts.othersBrews }} of the brews {{ preview.counts.othersBrews === 1 ? 'was made by someone else' : 'were made by other people' }}.</template>
      </p>
      <ul v-if="preview.examples.length" class="examples">
        <li v-for="e in preview.examples" :key="e.before">An old setting of {{ formatGrind(e.before, grinder) }} is now {{ formatGrind(e.after, grinder) }}</li>
      </ul>
      <template v-if="preview.inTheWay.length">
        <p class="form-error" role="alert">These would go below 0 or above {{ MAX_CLICKS }}, so nothing can be changed:</p>
        <HeldSettingList class="in-the-way" :settings="preview.inTheWay" :dial="grinder" />
      </template>
      <p v-if="!preview.mayApply" class="form-error" role="alert">Some of these brews, or experiments on this grinder, are someone else's, so an owner has to do this.</p>
      <label v-if="possible" class="checkbox">
        <input v-model="understood" type="checkbox" :disabled="busy || loading" />
        I understand
      </label>
    </template>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <template #actions>
      <button class="btn btn-danger" type="button" :disabled="busy || loading || !possible || !understood" @click="confirm">{{ busy ? 'Saving…' : 'Recalibrate' }}</button>
      <button class="btn btn-secondary" type="button" :disabled="busy" @click="emit('cancel')">Cancel</button>
    </template>
  </ConfirmDialog>
</template>

<style scoped>
p {
  margin: 0 0 var(--space-2);
}
.choices {
  border: 0;
  margin: 0 0 var(--space-3);
  padding: 0;
  min-width: 0;
}
.choices legend {
  font-weight: 600;
  padding: 0;
}
.examples {
  margin: 0 0 var(--space-3);
  padding-left: var(--space-4);
}
.field {
  margin-bottom: var(--space-3);
}
</style>
