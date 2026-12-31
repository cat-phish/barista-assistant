<script lang="ts">
import type { ForWhoDraft } from '../lib/brewDraft';

// Survives closing and reopening Easy mode's folded "For …" panel for the same draft.
const startedOnOne = new WeakSet<ForWhoDraft>();
</script>

<script setup lang="ts">
// Who a brew is for (docs/api/brew-logs.md §6, "Who it's for"; backlog 67):
// off, it's yours alone; on, you and/or the workspace's guests (Settings →
// Guests, §2d) and unnamed ones. Its volume and caffeine split among them.
import { computed } from 'vue';
import type { Guest } from '../api/types';

const draft = defineModel<ForWhoDraft>({ required: true });
const props = defineProps<{
  guests: Guest[]; // the workspace's
  error?: string; // shown once the form was submitted
  idPrefix?: string; // Quick entry opens over the log form, which has this field too
}>();

// Active guests, plus archived ones this brew already names.
const options = computed(() => props.guests.filter((g) => !g.archivedAt || draft.value.guestIds.includes(g.id)));

// Ticking the box starts on one unnamed guest, without you. Naming a guest
// then replaces that one, unless the number was typed.
const forGuests = computed({
  get: () => draft.value.forGuests,
  set: (on: boolean) => {
    const d = draft.value;
    d.forGuests = on;
    if (!on || !d.forMe || d.guestIds.length || d.unnamedGuests) return; // keeps what was picked
    d.forMe = false;
    d.unnamedGuests = 1;
    startedOnOne.add(d);
  },
});
const guestIds = computed({
  get: () => draft.value.guestIds,
  set: (ids: string[]) => {
    draft.value.guestIds = ids;
    if (startedOnOne.has(draft.value)) draft.value.unnamedGuests = 0;
    startedOnOne.delete(draft.value);
  },
});

const unnamed = computed({
  get: () => String(draft.value.unnamedGuests),
  set: (v: string) => {
    startedOnOne.delete(draft.value);
    const n = Math.trunc(Number(v));
    draft.value.unnamedGuests = Number.isFinite(n) ? Math.min(50, Math.max(0, n)) : 0;
  },
});
</script>

<template>
  <div class="stack for-who">
    <label class="checkbox">
      <input v-model="forGuests" type="checkbox" />
      For a guest
    </label>
    <fieldset v-if="draft.forGuests" class="who">
      <legend>Who drank it</legend>
      <div class="who-list">
        <label class="checkbox">
          <input v-model="draft.forMe" type="checkbox" />
          Me
        </label>
        <label v-for="g in options" :key="g.id" class="checkbox">
          <input v-model="guestIds" type="checkbox" :value="g.id" />
          {{ g.name }}{{ g.archivedAt ? ' (archived)' : '' }}
        </label>
      </div>
      <div class="field unnamed">
        <label :for="`${idPrefix ?? 'brew'}-unnamed-guests`">Other guests</label>
        <input :id="`${idPrefix ?? 'brew'}-unnamed-guests`" v-model="unnamed" type="number" inputmode="numeric" min="0" max="50" step="1" />
      </div>
      <span v-if="error" class="field-error" role="alert">{{ error }}</span>
      <span class="hint">
        Its volume and caffeine are shared equally among them.
        <RouterLink :to="{ name: 'settings-guests' }">{{ guests.length ? 'Manage guests' : 'Add guests by name' }}</RouterLink>
      </span>
    </fieldset>
  </div>
</template>

<style scoped>
.who {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.who-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
}
.unnamed input {
  max-width: 6rem;
}
</style>
