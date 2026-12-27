<script setup lang="ts">
// The home page's What's new card (docs/specs/features/F-WHATS-NEW.md,
// WHATS-NEW-10 to -17): release notes the person hasn't seen, up to 3, until
// dismissed. Not shown mid-brew. Notes are rendered as text, never HTML.
import { computed, ref, watch } from 'vue';
import { errorMessage } from '../api/client';
import { unseenEntries, WHATS_NEW } from '../lib/whatsNew';
import { useAuthStore } from '../stores/auth';
import { useBrewSessionStore } from '../stores/brewSession';

const SHOWN = 3;
const auth = useAuthStore();
const brewSession = useBrewSessionStore();
const unseen = computed(() => (auth.user ? unseenEntries(auth.user.preferences.whatsNewSeen) : null));
const error = ref('');
const saving = ref(false);

async function save(marker: string): Promise<void> {
  error.value = '';
  saving.value = true;
  try {
    await auth.setPreferences({ whatsNewSeen: marker });
  } catch (err) {
    error.value = errorMessage(err); // the card stays; retried on the next dismiss or load
  } finally {
    saving.value = false;
  }
}

// A marker that matches no entry, or none with an empty notes file: save it and show nothing.
watch(
  () => unseen.value?.save,
  (marker) => {
    if (marker != null) void save(marker);
  },
  { immediate: true },
);
</script>

<template>
  <aside v-if="unseen?.entries.length && !brewSession.inProgress" class="card stack whats-new" aria-labelledby="whats-new-title">
    <div class="head">
      <h2 id="whats-new-title">What's new</h2>
      <button type="button" class="close" aria-label="Dismiss what's new" :disabled="saving" @click="save(WHATS_NEW[0]!.version)">×</button>
    </div>
    <section v-for="entry in unseen.entries.slice(0, SHOWN)" :key="entry.version">
      <h3>Version {{ entry.version }}</h3>
      <ul>
        <li v-for="(item, i) in entry.items" :key="i">{{ item }}</li>
      </ul>
    </section>
    <RouterLink v-if="unseen.entries.length > SHOWN" :to="{ name: 'settings-whats-new' }">See all</RouterLink>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
  </aside>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
h2 {
  font-size: 1.15rem;
  margin: 0;
}
h3 {
  font-size: 1rem;
  margin: 0;
}
ul,
p {
  margin: 0;
}
.close {
  min-width: var(--tap);
  min-height: var(--tap);
  border: 0;
  background: none;
  color: var(--text-muted);
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
}
.close:hover {
  color: var(--text);
}
</style>
