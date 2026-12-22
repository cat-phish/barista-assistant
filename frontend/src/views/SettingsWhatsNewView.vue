<script setup lang="ts">
// Settings → What's new (docs/specs/features/F-WHATS-NEW.md, WHATS-NEW-18):
// every release-notes entry, newest first. Reading it never changes the
// person's whatsNewSeen marker (WHATS-NEW-19); only the home card does.
import SettingsLayout from '../components/SettingsLayout.vue';
import { WHATS_NEW } from '../lib/whatsNew';

const version = __APP_VERSION__;
</script>

<template>
  <SettingsLayout title="What's new">
    <p class="muted">This is version {{ version }}.</p>
    <section v-for="entry in WHATS_NEW" :key="entry.version" class="card stack" :aria-labelledby="`whats-new-${entry.version}`">
      <h2 :id="`whats-new-${entry.version}`">Version {{ entry.version }}</h2>
      <ul>
        <li v-for="(item, i) in entry.items" :key="i">{{ item }}</li>
      </ul>
    </section>
    <p v-if="!WHATS_NEW.length" class="muted">No release notes yet.</p>
  </SettingsLayout>
</template>

<style scoped>
h2 {
  font-size: 1.15rem;
}
p,
ul {
  margin: 0;
}
</style>
