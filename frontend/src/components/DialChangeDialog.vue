<script setup lang="ts">
// Asks what a grinder's saved settings are when its dial changes, and shows
// what each answer does before it's saved (docs/api/grinders.md §3b,
// "Changing the dial"; GRIND-DIAL-20 to 26, 33, 34, 39).
import { computed, ref, watch } from 'vue';
import { errorMessage } from '../api/client';
import type { DialChoice, DialPreview, UnreadableSetting } from '../api/grinders';
import type { Grinder } from '../api/types';
import { coveredText, unreadableLabel } from '../lib/dialChange';
import { DIAL_STYLE_LABELS, dialReading } from '../lib/dialForm';
import { formatGrams, formatGrind, parseDecimal } from '../lib/format';
import { grindCell } from '../lib/grindChart';
import { type Dial, hasTurns, writeDial } from '../lib/grindDial';
import ConfirmDialog from './ConfirmDialog.vue';

export type DialAnswer = DialChoice & { usualAdjustment?: number | null };
const props = defineProps<{
  open: boolean;
  grinder: Grinder; // as saved, with its old dial
  dial: Dial; // the new one
  askUsual: boolean; // its usual adjustment is a distance on the old dial
  load: (choice: DialChoice) => Promise<DialPreview>;
  save: (answer: DialAnswer) => Promise<unknown>;
}>();
const emit = defineEmits<{ cancel: [] }>();

const oldSettings = ref<DialChoice['oldSettings']>('read');
const oneDecimal = ref<'tens' | 'units'>('tens');
const usual = ref('');
const understood = ref(false);
const preview = ref<DialPreview | null>(null);
const loading = ref(false);
const busy = ref(false);
const error = ref('');

const turns = computed(() => (hasTurns(props.dial) ? props.dial : null));
const reads = computed(() => oldSettings.value === 'read');
const choice = computed<DialChoice>(() => (reads.value ? { oldSettings: 'read', oneDecimal: oneDecimal.value } : { oldSettings: 'totals' }));
const parsedUsual = computed(() => (props.askUsual && usual.value.trim() ? parseDecimal(usual.value, { scale: 0, min: 1, max: 9999 }) : null));
const blocking = computed(() => preview.value?.unreadable.filter((u) => u.blocks) ?? []);
const leftAlone = computed(() => preview.value?.unreadable.filter((u) => !u.blocks) ?? []);
const ready = computed(
  () => !loading.value && !!preview.value?.mayApply && blocking.value.length === 0 && parsedUsual.value?.ok !== false && (!reads.value || understood.value),
);

// What an old "2.4" can mean on the new dial (GRIND-DIAL-33).
const meanings = computed(() => {
  const asked = preview.value?.oneDecimal;
  const dial = turns.value;
  if (!asked || !dial) return null;
  const old = formatGrams(asked.setting);
  const meaning = (clicks: number | null, written: string) => {
    const read = clicks === null ? null : dialReading(dial, writeDial(dial, clicks));
    return read?.ok ? read.value : `${written}, which the new dial doesn't have`;
  };
  return { old, tens: meaning(asked.tens, `${old}0`), units: meaning(asked.units, old) };
});
function linkTo(u: UnreadableSetting) {
  if (!u.id) return null;
  const name = u.kind === 'brew' ? 'journal-entry' : u.kind === 'recipe' ? 'recipe-edit' : 'experiment';
  return { name, params: { id: u.id } };
}

let request = 0;
async function loadPreview(): Promise<void> {
  const mine = ++request;
  loading.value = true;
  understood.value = false;
  error.value = '';
  try {
    const loaded = await props.load(choice.value);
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
    oldSettings.value = turns.value ? 'read' : 'totals';
    oneDecimal.value = 'tens';
    usual.value = '';
    preview.value = null;
  },
);
watch([() => props.open, choice], () => {
  if (props.open) void loadPreview();
});

async function confirm(): Promise<void> {
  busy.value = true;
  try {
    await props.save({ ...choice.value, ...(props.askUsual ? { usualAdjustment: parsedUsual.value?.ok ? parsedUsual.value.value : null } : {}) });
  } catch (err) {
    await loadPreview(); // a brew saved meanwhile may be why
    error.value = errorMessage(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <ConfirmDialog :open="open" :title="`Change ${grinder.name}'s dial?`" @cancel="emit('cancel')">
    <p v-if="preview">{{ grinder.name }} has saved settings: {{ coveredText(preview.counts) }}.</p>
    <fieldset v-if="turns" class="choices">
      <legend>What are the saved numbers?</legend>
      <label class="checkbox">
        <input v-model="oldSettings" type="radio" name="old-settings" value="read" :disabled="busy" />
        Read old settings as {{ DIAL_STYLE_LABELS[dial.dialStyle].toLowerCase() }}
      </label>
      <label class="checkbox">
        <input v-model="oldSettings" type="radio" name="old-settings" value="totals" :disabled="busy" />
        They're already total clicks
      </label>
    </fieldset>
    <p v-else>Keep the total clicks: the numbers stay, and are shown as clicks from zero.</p>

    <p v-if="loading && !preview" class="muted" aria-live="polite">Checking the saved settings…</p>
    <template v-if="preview">
      <fieldset v-if="meanings" class="choices">
        <legend>Your old {{ meanings.old }} means:</legend>
        <label class="checkbox"><input v-model="oneDecimal" type="radio" name="one-decimal" value="tens" :disabled="busy" /> {{ meanings.tens }}</label>
        <label class="checkbox"><input v-model="oneDecimal" type="radio" name="one-decimal" value="units" :disabled="busy" /> {{ meanings.units }}</label>
        <span class="hint">{{ meanings.old }} and {{ meanings.old }}0 were saved as the same number. This goes for every setting with one decimal.</span>
      </fieldset>
      <template v-if="preview.examples.length">
        <p>Before and after:</p>
        <ul class="examples">
          <li v-for="e in preview.examples" :key="e.before">{{ formatGrind(e.before, grinder) }} → {{ grindCell(e.after, dial) }}</li>
        </ul>
      </template>
      <template v-if="blocking.length">
        <p class="form-error" role="alert">These don't exist on the new dial, so nothing can be converted. Fix them first{{ blocking.some((u) => u.kind === 'experiment') ? ' (an experiment has to be deleted)' : '' }}:</p>
        <ul class="unreadable blocking">
          <li v-for="(u, i) in blocking" :key="i">
            {{ formatGrind(u.setting, grinder) }}:
            <RouterLink v-if="linkTo(u)" :to="linkTo(u)!">{{ unreadableLabel(u) }}</RouterLink>
            <template v-else>{{ unreadableLabel(u) }}</template>
          </li>
        </ul>
      </template>
      <template v-if="leftAlone.length">
        <p>These can't be read on the new dial. They stay as they are, marked "(old setting)", and aren't used until you edit them:</p>
        <ul class="unreadable left-alone">
          <li v-for="(u, i) in leftAlone" :key="i">
            {{ formatGrind(u.setting, grinder) }}:
            <RouterLink v-if="linkTo(u)" :to="linkTo(u)!">{{ unreadableLabel(u) }}</RouterLink>
            <template v-else>{{ unreadableLabel(u) }}</template>
          </li>
        </ul>
      </template>
      <p v-if="preview.emptied">
        {{ preview.emptied === 1 ? '1 setting' : `${preview.emptied} settings` }} on AI suggestions and chat cards can't be read on the new dial and will be emptied.
      </p>
      <div v-if="askUsual" class="field">
        <label for="dial-usual">Usual adjustment (clicks)</label>
        <input id="dial-usual" v-model="usual" inputmode="numeric" placeholder="e.g. 3" :disabled="busy" :aria-invalid="parsedUsual?.ok === false" aria-describedby="dial-usual-hint" />
        <span v-if="parsedUsual?.ok === false" id="dial-usual-hint" class="field-error">{{ parsedUsual.error }}</span>
        <span v-else id="dial-usual-hint" class="hint">It was {{ formatGrams(grinder.usualAdjustment ?? 0) }} on the old dial, which can't be converted. Left empty, it's cleared.</span>
      </div>
      <p v-if="!preview.mayApply" class="form-error" role="alert">Some of these brews or experiments are someone else's, so an owner has to do this.</p>
      <template v-else-if="reads && !blocking.length">
        <p>This rewrites all of them, and its settings on AI suggestions and chat cards. It can't be undone.</p>
        <label class="checkbox">
          <input v-model="understood" type="checkbox" :disabled="busy || loading" />
          I understand
        </label>
      </template>
    </template>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <template #actions>
      <button class="btn" :class="reads ? 'btn-danger' : 'btn-primary'" type="button" :disabled="busy || !ready" @click="confirm">
        {{ busy ? 'Saving…' : reads ? 'Convert and save' : 'Save grinder' }}
      </button>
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
.examples,
.unreadable {
  margin: 0 0 var(--space-3);
  padding-left: var(--space-4);
}
.unreadable {
  max-height: 10rem;
  overflow-y: auto;
}
.field {
  margin-bottom: var(--space-3);
}
</style>
