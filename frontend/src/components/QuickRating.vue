<script setup lang="ts">
// "Rate this brew" on a journal entry (docs/api/notifications.md §1b): a brew
// saved without a rating (e.g. "Save, rate later", whose reminder links here)
// is rated in place. It starts from what's saved when it's mounted; the entry
// gives it a new key once the brew is another one or was edited.
import { computed, reactive, ref } from 'vue';
import { brewLogsApi } from '../api/brews';
import { errorMessage } from '../api/client';
import type { BrewLog } from '../api/types';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import { useWorkspaceStore } from '../stores/workspace';
import FlavorWheel from './FlavorWheel.vue';
import RatingInput from './RatingInput.vue';
import TasteAttributesInput from './TasteAttributesInput.vue';

const props = defineProps<{ log: BrewLog }>();
const emit = defineEmits<{ (e: 'saved', log: BrewLog): void }>();
const workspaces = useWorkspaceStore();

// A drink with ingredients is tasted twice: the brew (if tried on its own) and the drink.
const drinkTasting = computed(() => !!props.log.drink?.hasIngredients);
const { sweetness, acidity, body, bitterness, clarity } = props.log;
const quick = reactive({
  rating: props.log.rating,
  flavors: props.log.flavors.map((f) => f.key),
  attributes: { sweetness, acidity, body, bitterness, clarity },
  notes: props.log.tastingNotes ?? '',
  drinkRating: props.log.drinkRating,
  drinkNotes: props.log.drinkTastingNotes ?? '',
});
// The wheel and taste attributes start from anything already recorded
// (Settings → Fields can hide them; experiment cups always show attributes).
const { show, reveal } = useFieldVisibility();
reveal({
  'brew.flavors': quick.flavors,
  'brew.attributes': Object.values(quick.attributes).some((v) => v !== null),
});
const showAttributes = computed(() => !!props.log.experimentOption || show('brew.attributes'));

const saving = ref(false);
const error = ref('');
async function save(): Promise<void> {
  const ws = workspaces.current?.id;
  if (!ws) return;
  saving.value = true;
  error.value = '';
  try {
    const { brewLog } = await brewLogsApi.update(ws, props.log.id, {
      rating: quick.rating,
      flavors: quick.flavors,
      ...quick.attributes,
      tastingNotes: quick.notes.trim() || null,
      ...(drinkTasting.value ? { drinkRating: quick.drinkRating, drinkTastingNotes: quick.drinkNotes.trim() || null } : {}),
    });
    emit('saved', brewLog);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="card stack quick-rate" novalidate @submit.prevent="save">
    <h2>Rate this brew</h2>
    <fieldset v-if="drinkTasting" class="tasting">
      <legend>The brew <span class="muted">(if you tasted it on its own)</span></legend>
      <RatingInput v-model="quick.rating" name="quick-rating" label="Brew rating" />
      <FlavorWheel v-if="show('brew.flavors') || quick.flavors.length" v-model="quick.flavors" :saved="log.flavors" label="Brew flavors" />
      <TasteAttributesInput v-if="showAttributes" v-model="quick.attributes" name="quick-taste" />
      <div class="field">
        <label for="quick-notes">Brew notes</label>
        <textarea id="quick-notes" v-model="quick.notes" rows="2" maxlength="5000" />
      </div>
    </fieldset>
    <template v-else>
      <RatingInput v-model="quick.rating" name="quick-rating" label="Rating" />
      <FlavorWheel v-if="show('brew.flavors') || quick.flavors.length" v-model="quick.flavors" :saved="log.flavors" />
      <TasteAttributesInput v-if="showAttributes" v-model="quick.attributes" name="quick-taste" />
      <div class="field">
        <label for="quick-notes">Tasting notes</label>
        <textarea id="quick-notes" v-model="quick.notes" rows="3" maxlength="5000" placeholder="e.g. Sweet, round, a bit flat at the end" />
      </div>
    </template>
    <fieldset v-if="drinkTasting" class="tasting">
      <legend>The drink</legend>
      <RatingInput v-model="quick.drinkRating" name="quick-drink-rating" label="Drink rating" />
      <div class="field">
        <label for="quick-drink-notes">Drink notes</label>
        <textarea id="quick-drink-notes" v-model="quick.drinkNotes" rows="2" maxlength="5000" />
      </div>
    </fieldset>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <button class="btn btn-primary" type="submit" :disabled="saving || (quick.rating === null && quick.drinkRating === null)">
      {{ saving ? 'Saving…' : 'Save rating' }}
    </button>
  </form>
</template>

<style scoped>
h2 {
  font-size: 1.15rem;
  margin: 0;
}
p {
  margin: 0;
}
.tasting {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: var(--space-2) var(--space-3);
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
</style>
