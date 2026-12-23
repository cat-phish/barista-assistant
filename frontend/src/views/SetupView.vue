<script setup lang="ts">
// First-time setup (docs/specs/features/F-SETUP.md, F-STARTER-EXTRAS.md):
// brewers, grinder, extras, review.
// Shown after Create workspace and from Settings → Data; owners only.
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { errorMessage } from '../api/client';
import { brewerMethodsApi } from '../api/brewerMethods';
import type { BrewerMethod } from '../api/types';
import { workspacesApi } from '../api/workspaces';
import AppHeader from '../components/AppHeader.vue';
import {
  SETUP_STEPS, STARTER_BREWERS, STARTER_DRINK_CATEGORIES, STARTER_NAMED_RECIPES, STARTER_WATER_PROFILES,
  setupBody, setupMethods, starterRecipes, tickBrewer, tickNamedRecipe, type SetupState, type SetupStep,
} from '../lib/setup';
import { useWorkspaceStore } from '../stores/workspace';

const workspaces = useWorkspaceStore();
const router = useRouter();
const isOwner = computed(() => workspaces.current?.role === 'owner');

const methods = ref<BrewerMethod[]>([]);
const loadError = ref('');
onMounted(async () => {
  if (!isOwner.value || !workspaces.current) return;
  try {
    methods.value = (await brewerMethodsApi.list(workspaces.current.id)).methods;
    customMethodId.value = methodChoices.value[0]?.id ?? '';
  } catch (err) {
    loadError.value = errorMessage(err);
  }
});

const step = ref<SetupStep>('brewers');
const stepNumber = computed(() => SETUP_STEPS.indexOf(step.value) + 1);
const state = ref<SetupState>({
  brewers: [], customBrewers: [], namedRecipes: [], waterProfiles: [], drinkCategories: [], grinder: { name: '', settings: {} },
});
const grinderSkipped = ref(false);
const stepError = ref('');

// Step 1: a brewer added by name, with one of the workspace's methods (SETUP-2).
const customName = ref('');
const customMethodId = ref('');
const methodChoices = computed(() => methods.value.filter((m) => !m.hidden));
const methodName = (id: string): string => methods.value.find((m) => m.id === id)?.name ?? '';
function addCustom(): void {
  const name = customName.value.trim();
  if (!name || !customMethodId.value) return;
  state.value.customBrewers.push({ name, methodId: customMethodId.value });
  customName.value = '';
}

const grinderMethods = computed(() => setupMethods(state.value, methods.value));
const body = computed(() => setupBody({ ...state.value, grinder: grinderSkipped.value ? null : state.value.grinder }, methods.value));
const recipes = computed(() => starterRecipes(state.value.brewers, state.value.namedRecipes));
const namedFor = (brewer: string): typeof STARTER_NAMED_RECIPES => STARTER_NAMED_RECIPES.filter((r) => r.brewer === brewer);
const checked = (e: Event): boolean => (e.target as HTMLInputElement).checked;
const nothingToAdd = computed(() => !recipes.value.length && !state.value.customBrewers.length && grinderSkipped.value
  && !state.value.waterProfiles.length && !state.value.drinkCategories.length);

function goTo(next: SetupStep): void {
  stepError.value = '';
  step.value = next;
}
function grinderNext(): void {
  grinderSkipped.value = false;
  if (!body.value.ok) {
    stepError.value = body.value.error;
    return;
  }
  goTo('extras');
}
function skipGrinder(): void {
  grinderSkipped.value = true;
  goTo('extras');
}
// Skip on the extras step adds none of them (STARTER-EXTRAS-8, SETUP-7).
function skipExtras(): void {
  state.value.waterProfiles = [];
  state.value.drinkCategories = [];
  goTo('review');
}

// Skip adds nothing (SETUP-7); finishing ends on the Brew page (SETUP-4).
const skip = (): Promise<unknown> => router.push({ name: 'brew' });

const installing = ref(false);
const installError = ref('');
async function install(): Promise<void> {
  if (!workspaces.current || !body.value.ok) return;
  installing.value = true;
  installError.value = '';
  try {
    await workspacesApi.setup(workspaces.current.id, body.value.body);
    await router.push({ name: 'brew' });
  } catch (err) {
    // The install is one transaction: nothing was added, so retry or skip (SETUP-13).
    installError.value = errorMessage(err);
  } finally {
    installing.value = false;
  }
}
</script>

<template>
  <AppHeader />
  <main class="page stack">
    <div class="page-header">
      <h1>Set up {{ workspaces.current?.name }}</h1>
    </div>
    <p v-if="!isOwner" class="muted">Only owners can add starter equipment.</p>
    <p v-else-if="loadError" class="form-error" role="alert">{{ loadError }}</p>
    <template v-else>
      <p class="muted small" aria-live="polite">Step {{ stepNumber }} of {{ SETUP_STEPS.length }}</p>

      <section v-if="step === 'brewers'" class="card stack" aria-labelledby="setup-brewers">
        <h2 id="setup-brewers">Your brewers</h2>
        <p class="muted small">Each one you tick gets a starter recipe.</p>
        <div class="choices">
          <div v-for="b in STARTER_BREWERS" :key="b.name" class="brewer">
            <label class="checkbox">
              <input type="checkbox" :checked="state.brewers.includes(b.name)" @change="tickBrewer(state, b.name, checked($event))" />
              {{ b.name }} <span class="muted small">{{ b.recipe }}</span>
            </label>
            <p v-if="namedFor(b.name).length" class="named muted small">Named recipes for {{ b.name }}:</p>
            <label v-for="r in namedFor(b.name)" :key="r.name" class="checkbox named">
              <input type="checkbox" :checked="state.namedRecipes.includes(r.name)" @change="tickNamedRecipe(state, r.name, checked($event))" />
              <span>{{ r.name }} <span class="muted small">{{ r.summary }}</span></span>
            </label>
          </div>
        </div>
        <ul v-if="state.customBrewers.length" class="list">
          <li v-for="(b, i) in state.customBrewers" :key="i" class="custom">
            <span>{{ b.name }} <span class="muted small">({{ methodName(b.methodId) }})</span></span>
            <button class="btn-link" type="button" @click="state.customBrewers.splice(i, 1)">Remove</button>
          </li>
        </ul>
        <form class="add" @submit.prevent="addCustom">
          <div class="field">
            <label for="setup-custom-name">Another brewer</label>
            <input id="setup-custom-name" v-model="customName" type="text" maxlength="100" placeholder="e.g. Siphon" />
          </div>
          <div class="field">
            <label for="setup-custom-method">Method</label>
            <select id="setup-custom-method" v-model="customMethodId">
              <option v-for="m in methodChoices" :key="m.id" :value="m.id">{{ m.name }}</option>
            </select>
          </div>
          <button class="btn btn-secondary" type="submit" :disabled="!customName.trim()">Add</button>
        </form>
        <div class="buttons">
          <button class="btn btn-secondary" type="button" @click="skip">Skip setup</button>
          <button class="btn btn-primary" type="button" @click="goTo('grinder')">Next</button>
        </div>
      </section>

      <section v-else-if="step === 'grinder'" class="card stack" aria-labelledby="setup-grinder">
        <h2 id="setup-grinder">Your grinder</h2>
        <div v-if="state.grinder" class="field">
          <label for="setup-grinder-name">Name<span class="req" aria-hidden="true">*</span></label>
          <input id="setup-grinder-name" v-model="state.grinder.name" aria-required="true" type="text" maxlength="100" placeholder="e.g. Comandante C40" />
        </div>
        <template v-if="state.grinder && grinderMethods.length">
          <p class="muted small">Where you usually start, so the starter recipes start there too.</p>
          <div v-for="m in grinderMethods" :key="m.id" class="field">
            <label :for="`setup-start-${m.id}`">{{ m.name }} setting</label>
            <input :id="`setup-start-${m.id}`" v-model="state.grinder.settings[m.behaviour]" inputmode="decimal" placeholder="e.g. 21" />
          </div>
        </template>
        <p v-if="stepError" class="form-error" role="alert">{{ stepError }}</p>
        <div class="buttons">
          <button class="btn btn-secondary" type="button" @click="goTo('brewers')">Back</button>
          <button class="btn btn-secondary" type="button" @click="skipGrinder">Skip this step</button>
          <button class="btn btn-primary" type="button" @click="grinderNext">Next</button>
        </div>
      </section>

      <section v-else-if="step === 'extras'" class="card stack" aria-labelledby="setup-extras">
        <h2 id="setup-extras">Extras</h2>
        <fieldset class="stack">
          <legend>Water profiles</legend>
          <label v-for="w in STARTER_WATER_PROFILES" :key="w.name" class="checkbox">
            <input v-model="state.waterProfiles" type="checkbox" :value="w.name" />
            <span>{{ w.name }} <span class="muted small">{{ w.summary }}</span></span>
          </label>
        </fieldset>
        <fieldset class="stack">
          <legend>Drink categories</legend>
          <label v-for="c in STARTER_DRINK_CATEGORIES" :key="c" class="checkbox">
            <input v-model="state.drinkCategories" type="checkbox" :value="c" />
            {{ c }}
          </label>
        </fieldset>
        <div class="buttons">
          <button class="btn btn-secondary" type="button" @click="goTo('grinder')">Back</button>
          <button class="btn btn-secondary" type="button" @click="skipExtras">Skip this step</button>
          <button class="btn btn-primary" type="button" @click="goTo('review')">Next</button>
        </div>
      </section>

      <section v-else class="card stack" aria-labelledby="setup-review">
        <h2 id="setup-review">Review</h2>
        <p v-if="nothingToAdd" class="muted">Nothing to add.</p>
        <template v-if="state.brewers.length || state.customBrewers.length">
          <h3>Brewers</h3>
          <ul class="list">
            <li v-for="b in state.brewers" :key="b">{{ b }}</li>
            <li v-for="(b, i) in state.customBrewers" :key="`c${i}`">{{ b.name }}</li>
          </ul>
        </template>
        <template v-if="!grinderSkipped && state.grinder">
          <h3>Grinder</h3>
          <p>{{ state.grinder.name.trim() }}</p>
        </template>
        <template v-if="recipes.length">
          <h3>Starter recipes</h3>
          <ul class="list">
            <li v-for="r in recipes" :key="r">{{ r }}</li>
          </ul>
        </template>
        <template v-if="state.waterProfiles.length">
          <h3>Water profiles</h3>
          <ul class="list">
            <li v-for="w in state.waterProfiles" :key="w">{{ w }}</li>
          </ul>
        </template>
        <template v-if="state.drinkCategories.length">
          <h3>Drink categories</h3>
          <ul class="list">
            <li v-for="c in state.drinkCategories" :key="c">{{ c }}</li>
          </ul>
        </template>
        <p class="muted small">Anything already in this workspace with the same name is kept, not added twice.</p>
        <p v-if="installError" class="form-error" role="alert">{{ installError }}</p>
        <div class="buttons">
          <button class="btn btn-secondary" type="button" :disabled="installing" @click="goTo('extras')">Back</button>
          <button class="btn btn-secondary" type="button" :disabled="installing" @click="skip">Skip setup</button>
          <button class="btn btn-primary" type="button" :disabled="installing" @click="install">
            {{ installing ? 'Adding…' : installError ? 'Try again' : 'Add and start brewing' }}
          </button>
        </div>
      </section>
    </template>
  </main>
</template>

<style scoped>
.page {
  max-width: 560px;
  margin: 0 auto;
  padding: var(--space-4) var(--space-3);
}
.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
p,
h2,
h3 {
  margin: 0;
}
h2 {
  font-size: 1.15rem;
}
h3 {
  font-size: 1rem;
}
.choices,
.brewer {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.choices {
  gap: var(--space-2);
}
.named {
  margin-left: var(--space-4);
}
fieldset {
  border: 0;
  margin: 0;
  padding: 0;
  gap: var(--space-1);
}
legend {
  font-weight: 600;
  margin-bottom: var(--space-1);
}
.custom,
.add {
  display: flex;
  align-items: end;
  gap: var(--space-2);
  flex-wrap: wrap;
}
.custom {
  justify-content: space-between;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
