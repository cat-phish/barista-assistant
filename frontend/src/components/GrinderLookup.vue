<script setup lang="ts">
// "Look up this grinder" on a saved grinder's page (docs/api/grinders.md §3b,
// "lookup"): what the web says for its blank boxes, each with its page and
// Use. The results live here only, so leaving the page drops them.
import { computed, ref, watch } from 'vue';
import { errorMessage } from '../api/client';
import type { GrinderLookup } from '../api/grinders';
import { parseDial } from '../lib/dialForm';
import type { GrinderForm } from '../lib/equipment';
import { followDial, lookupOffers, useOffer, type UsedRanges } from '../lib/grinderLookup';
import { pageLabel } from '../lib/labelFill';

const form = defineModel<GrinderForm>({ required: true });
// name: the saved one, which is what's looked up.
const props = defineProps<{ name: string; run: () => Promise<GrinderLookup> }>();

const result = ref<GrinderLookup | null>(null);
const running = ref(false);
const error = ref('');
const offers = computed(() => (result.value ? lookupOffers(form.value, result.value) : []));
const foundNothing = computed(() => !!result.value && !Object.keys(result.value.specs).length && !result.value.typical.length);

async function lookUp(): Promise<void> {
  running.value = true;
  error.value = '';
  result.value = null;
  try {
    const found = await props.run();
    if (found.error) error.value = found.error;
    else result.value = found;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    running.value = false;
  }
}

const used: UsedRanges = new Map();
watch(
  () => parseDial(form.value).dial,
  () => followDial(form.value, used),
);
</script>

<template>
  <h2>Web lookup</h2>
  <p class="muted small">Searches the web for the specs and typical settings of “{{ name }}”. You choose what to use, and nothing is saved until you save the grinder.</p>
  <div>
    <button type="button" class="btn btn-secondary" :disabled="running" @click="lookUp">{{ running ? 'Looking it up…' : 'Look up this grinder' }}</button>
  </div>
  <p class="small" role="status">
    <template v-if="running">This can take a couple of minutes. You can edit the form meanwhile, but stay on this page.</template>
    <template v-else-if="foundNothing">Nothing found for this grinder. You can type its settings yourself.</template>
    <template v-else-if="result && !offers.length">Nothing to add: the boxes it found something for are filled in.</template>
  </p>
  <p v-if="error" class="form-error" role="alert">{{ error }}</p>
  <ul v-if="offers.length" class="offers">
    <li v-for="o in offers" :key="o.key">
      <div class="found">
        <span><strong>{{ o.label }}:</strong> {{ o.text }}</span>
        <span v-if="o.missing" class="muted small">{{ o.missing }}</span>
        <a class="small" :href="o.url" target="_blank" rel="noopener noreferrer">{{ pageLabel(o.url) }}</a>
      </div>
      <button v-if="!o.missing" type="button" class="btn btn-secondary" :aria-label="`Use ${o.label}: ${o.text}`" @click="useOffer(form, o, used)">Use</button>
    </li>
  </ul>
  <div v-if="result?.sources.length" class="sources small">
    <p class="muted">Pages the web lookup looked at, for anything it missed:</p>
    <ul>
      <li v-for="url in result.sources" :key="url">
        <a :href="url" target="_blank" rel="noopener noreferrer">{{ pageLabel(url) }}</a>
      </li>
    </ul>
  </div>
</template>

<style scoped>
h2 {
  font-size: 1rem;
  margin: 0;
}
p {
  margin: 0;
}
.small {
  font-size: 0.85rem;
}
.offers {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.offers li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.found {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
.sources ul {
  margin: var(--space-1) 0 0;
  padding-left: var(--space-4);
}
.sources li {
  overflow-wrap: anywhere;
}
</style>
