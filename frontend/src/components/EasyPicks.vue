<script setup lang="ts">
// What easy mode asks about a brew, all optional: stars, quick tastes and who
// it's for (docs/specs/features/F-EASY-MODE.md, EASY-MODE-24, 25 and 48).
import { computed, ref, useId } from 'vue';
import type { BrewLog, Guest } from '../api/types';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import { forWhoError, forWhoValues, type RatingPicks } from '../lib/brewDraft';
import { forWhoText } from '../lib/forWho';
import BrewForWho from './BrewForWho.vue';
import QuickTastes from './QuickTastes.vue';
import RatingInput from './RatingInput.vue';

// saved: the guests the brew was saved for, who may be archived by now.
const props = defineProps<{ drinkTasting: boolean; guests: Guest[]; saved?: BrewLog['guests']; showErrors: boolean }>();
const picks = defineModel<RatingPicks>({ required: true });

// Who it's for: one folded line, which can't be folded away on nobody.
const { show, reveal } = useFieldVisibility();
reveal({ 'brew.forWho': picks.value.forWho.forGuests });
const whoOpen = ref(false);
const whoId = useId();
const whoError = computed(() => forWhoError(picks.value.forWho));
const whoLine = computed(() => {
  if (whoError.value) return '…';
  const { forMe, guestIds, unnamedGuests } = forWhoValues(picks.value.forWho);
  const named = [...props.guests, ...(props.saved ?? [])];
  const guests = guestIds.flatMap((id) => named.find((g) => g.id === id) ?? []);
  const text = forWhoText({ forMe, guests, unnamedGuests }) ?? 'Me';
  return forMe ? text.replace('Me', 'you') : text;
});
</script>

<template>
  <RatingInput v-model="picks.stars" name="easy-rating" :label="drinkTasting ? 'Drink rating' : 'Rating'" />
  <QuickTastes v-model="picks.tastes" />
  <div v-if="show('brew.forWho')" class="stack">
    <button type="button" class="btn-link who-line" :aria-expanded="whoOpen" :aria-controls="whoId" @click="whoOpen = !!whoError || !whoOpen">
      For {{ whoLine }} <span aria-hidden="true">{{ whoOpen ? '▴' : '▾' }}</span>
    </button>
    <div v-if="whoOpen" :id="whoId">
      <BrewForWho v-model="picks.forWho" id-prefix="easy" :guests="guests" :error="showErrors ? whoError : undefined" />
    </div>
  </div>
</template>

<style scoped>
.who-line {
  align-self: flex-start;
}
</style>
