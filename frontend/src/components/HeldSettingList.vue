<script setup lang="ts">
// Saved settings of a grinder that need a look, each with a link to its brew,
// recipe or experiment.
import type { HeldSetting } from '../api/grinders';
import { settingLabel } from '../lib/dialChange';
import { formatGrind } from '../lib/format';
import { grindCell } from '../lib/grindChart';
import type { Dial } from '../lib/grindDial';

// dial: the one they're written in. newDial: also shows what each becomes there.
defineProps<{ settings: Array<HeldSetting & { after?: number }>; dial: Dial; newDial?: Dial }>();

function linkTo(s: HeldSetting) {
  if (!s.id) return null;
  const name = s.kind === 'brew' ? 'journal-entry' : s.kind === 'recipe' ? 'recipe-edit' : 'experiment';
  return { name, params: { id: s.id } };
}
</script>

<template>
  <ul>
    <li v-for="(s, i) in settings" :key="i">
      {{ formatGrind(s.setting, dial) }}{{ newDial && s.after !== undefined ? ` → ${grindCell(s.after, newDial)}` : '' }}:
      <RouterLink v-if="linkTo(s)" :to="linkTo(s)!">{{ settingLabel(s) }}</RouterLink>
      <template v-else>{{ settingLabel(s) }}</template>
    </li>
  </ul>
</template>

<style scoped>
ul {
  margin: 0 0 var(--space-3);
  padding-left: var(--space-4);
  max-height: 10rem;
  overflow-y: auto;
}
</style>
