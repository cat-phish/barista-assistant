<script setup lang="ts">
// Settings → Brew setup: how the brew page fills itself in.
// - Remember from last time (docs/api/auth.md §1 rememberSetup): the choices
//   a new brew starts with, from the last brew on this device.
// - Repeat buttons (§1 repeatButtonsBy): what the brew page's quick repeat
//   buttons tell apart, newest first over every brew.
// - Copy when repeating (§1 repeatKeeps): what "Brew again" and the brew
//   page's repeat buttons copy from the earlier brew.
// - Nudge buttons (§1 nudgeButtons): the brew-log fields with −/+ buttons.
// - Quick entry (§1 quickEntry): the pop-up after the timer's Finish; your
//   list, a brewer's or a recipe's own, and its −/+ buttons.
// Yours only; saved as soon as a box changes.
import { computed, onMounted, ref } from 'vue';
import { errorMessage } from '../api/client';
import type { Brewer, MethodKind, NudgeKey, QuickEntry, QuickKey, Recipe, RememberKey, RepeatKeep, UserPreferences } from '../api/types';
import { brewersApi } from '../api/brewers';
import { recipesApi } from '../api/recipes';
import { moveQuick, QUICK_OPTIONS, quickList, toggleQuick } from '../lib/quickEntry';
import { useWorkspaceStore } from '../stores/workspace';
import SettingsLayout from '../components/SettingsLayout.vue';
import { DEFAULT_PREFERENCES, usePreferences } from '../composables/usePreferences';
import { NUDGE_OPTIONS, nudgeAllState, withNudge } from '../lib/nudge';
import { REMEMBER_OPTIONS } from '../lib/rememberSetup';
import { REPEAT_GROUP_OPTIONS, REPEAT_OPTIONS } from '../lib/repeatBrew';
import { METHOD_KINDS, METHOD_ORDER } from '../lib/equipment';
import { startDelayFor } from '../lib/startDelay';
import { useAuthStore } from '../stores/auth';

type Section = 'remember' | 'repeat' | 'buttons' | 'timer' | 'nudge' | 'quick';
const auth = useAuthStore();
const { prefs } = usePreferences();
const remembers = computed(() => new Set(prefs.value.rememberSetup));
const keeps = computed(() => new Set(prefs.value.repeatKeeps));
const saving = ref(false);
const error = ref<{ in: Section; text: string } | null>(null);
const saved = ref<Section | null>(null);

async function save(section: Section, patch: Partial<Pick<UserPreferences, 'rememberSetup' | 'repeatKeeps' | 'repeatButtonsBy' | 'startDelays' | 'nudgeButtons' | 'quickEntry'>>): Promise<void> {
  saving.value = true;
  error.value = null;
  saved.value = null;
  try {
    await auth.setPreferences(patch);
    saved.value = section;
  } catch (err) {
    error.value = { in: section, text: errorMessage(err) };
  } finally {
    saving.value = false;
  }
}
// The selects stay enabled while saving, so a keyboard user keeps focus; a
// change made mid-save, or a refused one, puts the saved value back.
async function saveDelay(kind: MethodKind, select: HTMLSelectElement): Promise<void> {
  if (!saving.value) await save('timer', { startDelays: { ...prefs.value.startDelays, [kind]: Number(select.value) as 0 | 3 | 5 } });
  select.value = String(startDelayFor(prefs.value, kind));
}
// Kept in the options' order, so the list reads the same however it's ticked.
function toggleRemember(key: RememberKey, on: boolean): Promise<void> {
  return save('remember', { rememberSetup: REMEMBER_OPTIONS.map((o) => o.key).filter((k) => (k === key ? on : remembers.value.has(k))) });
}
function toggleKeep(key: RepeatKeep, on: boolean): Promise<void> {
  return save('repeat', { repeatKeeps: REPEAT_OPTIONS.map((o) => o.key).filter((k) => (k === key ? on : keeps.value.has(k))) });
}
const nudgesOn = computed(() => prefs.value.nudgeButtons ?? DEFAULT_PREFERENCES.nudgeButtons);
const nudgeAll = computed(() => nudgeAllState(nudgesOn.value));
function toggleNudge(key: NudgeKey, on: boolean): Promise<void> {
  return save('nudge', { nudgeButtons: withNudge(nudgesOn.value, key, on) });
}
// The master box: on turns every field on, off turns them all off.
function toggleAllNudges(on: boolean): Promise<void> {
  return save('nudge', { nudgeButtons: on ? NUDGE_OPTIONS.map((o) => o.key) : [] });
}
const sameSet = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();
const rememberDefault = computed(() => sameSet(DEFAULT_PREFERENCES.rememberSetup, prefs.value.rememberSetup));
const repeatDefault = computed(() => sameSet(DEFAULT_PREFERENCES.repeatKeeps, prefs.value.repeatKeeps));
const nudgeDefault = computed(() => sameSet(DEFAULT_PREFERENCES.nudgeButtons, nudgesOn.value));

// Quick entry: which list is being edited ('' = your own, else brewer:<id>
// or recipe:<id>), its keys in order and then the rest to add.
const workspaces = useWorkspaceStore();
const brewers = ref<Brewer[]>([]);
const recipes = ref<Recipe[]>([]);
onMounted(async () => {
  const ws = workspaces.current?.id;
  if (!ws) return;
  const [b, r] = await Promise.all([brewersApi.list(ws).catch(() => ({ brewers: [] })), recipesApi.list(ws).catch(() => ({ recipes: [] }))]);
  brewers.value = b.brewers.filter((x) => !x.archivedAt);
  recipes.value = r.recipes.filter((x) => !x.archivedAt);
});
const quick = computed<QuickEntry>(() => prefs.value.quickEntry ?? DEFAULT_PREFERENCES.quickEntry);
const quickFor = ref('');
const quickTarget = computed(() => {
  const [kind, id] = quickFor.value.split(':') as ['brewer' | 'recipe' | '', string | undefined];
  return kind && id ? { kind, id } : null;
});
// The list for what's chosen, and whether it's its own.
const ownList = computed<QuickKey[] | undefined>(() => {
  const t = quickTarget.value;
  if (!t) return quick.value.fields;
  return t.kind === 'brewer' ? quick.value.brewers[t.id] : quick.value.recipes[t.id];
});
const inheritedList = computed(() => {
  const t = quickTarget.value;
  if (!t || t.kind === 'brewer') return quick.value.fields;
  return quickList(quick.value, { brewerId: recipes.value.find((r) => r.id === t.id)?.brewer.id ?? null, recipeId: null });
});
const quickRows = computed(() => {
  const list = ownList.value ?? [];
  return [...list.map((k) => QUICK_OPTIONS.find((o) => o.key === k)!), ...QUICK_OPTIONS.filter((o) => !list.includes(o.key))];
});
const labelOf = (k: QuickKey) => QUICK_OPTIONS.find((o) => o.key === k)!.label;
function setList(list: QuickKey[] | null): Promise<void> {
  const t = quickTarget.value;
  const next: QuickEntry = { ...quick.value, brewers: { ...quick.value.brewers }, recipes: { ...quick.value.recipes } };
  if (!t) next.fields = list ?? [];
  else {
    const map = t.kind === 'brewer' ? next.brewers : next.recipes;
    if (list) map[t.id] = list;
    else delete map[t.id];
  }
  return save('quick', { quickEntry: next });
}
function toggleQuickNudge(key: NudgeKey, on: boolean): Promise<void> {
  return save('quick', { quickEntry: { ...quick.value, nudges: on ? [...quick.value.nudges, key] : quick.value.nudges.filter((k) => k !== key) } });
}
</script>

<template>
  <SettingsLayout title="Brew setup">
    <p class="muted">How the brew page fills itself in: from your last brew, or from the brew you repeat.</p>
    <section class="card stack" aria-labelledby="timer-start">
      <h2 id="timer-start">Timer start</h2>
      <div v-for="kind in METHOD_ORDER" :key="kind" class="field">
        <label :for="`start-delay-${kind}`">{{ METHOD_KINDS[kind].label }} start delay</label>
        <select :id="`start-delay-${kind}`" :value="startDelayFor(prefs, kind)" @change="saveDelay(kind, $event.target as HTMLSelectElement)">
          <option :value="0">No delay</option>
          <option :value="3">3 seconds</option>
          <option :value="5">5 seconds</option>
        </select>
      </div>
      <p class="muted small">Choose a delay for each brew type. Custom methods use the delay for the type they behave like. Tap Start now to skip the countdown. Long cold brews start immediately.</p>
      <p v-if="error?.in === 'timer'" class="form-error" role="alert">{{ error.text }}</p>
      <p v-else-if="saved === 'timer'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="remember-setup">
      <h2 id="remember-setup">Remember from last time</h2>
      <p class="muted small">A new brew starts with what you chose last time on this device. Archived beans, recipes and the like are skipped.</p>
      <fieldset class="keeps" :disabled="saving">
        <legend class="visually-hidden">What the brew page remembers</legend>
        <label v-for="o in REMEMBER_OPTIONS" :key="o.key" class="checkbox keep">
          <input type="checkbox" :checked="remembers.has(o.key)" @change="toggleRemember(o.key, ($event.target as HTMLInputElement).checked)" />
          <span>
            {{ o.label }}
            <span v-if="o.hint" class="muted small hint">{{ o.hint }}</span>
          </span>
        </label>
      </fieldset>
      <button
        v-if="!rememberDefault"
        class="btn-link small reset"
        type="button"
        :disabled="saving"
        @click="save('remember', { rememberSetup: [...DEFAULT_PREFERENCES.rememberSetup] })"
      >
        Back to the defaults
      </button>
      <p v-if="error?.in === 'remember'" class="form-error" role="alert">{{ error.text }}</p>
      <p v-else-if="saved === 'remember'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="repeat-buttons">
      <h2 id="repeat-buttons">Repeat buttons</h2>
      <p class="muted small">The brew page shows a button for each of your last 3 different brews. Pick what counts as different.</p>
      <fieldset class="keeps" :disabled="saving">
        <legend class="visually-hidden">What the repeat buttons tell apart</legend>
        <label v-for="o in REPEAT_GROUP_OPTIONS" :key="o.key" class="checkbox keep">
          <input
            type="radio"
            name="repeat-buttons-by"
            :value="o.key"
            :checked="prefs.repeatButtonsBy === o.key"
            @change="save('buttons', { repeatButtonsBy: o.key })"
          />
          <span>
            {{ o.label }}
            <span class="muted small hint">{{ o.hint }}</span>
          </span>
        </label>
      </fieldset>
      <p v-if="error?.in === 'buttons'" class="form-error" role="alert">{{ error.text }}</p>
      <p v-else-if="saved === 'buttons'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="repeat-keeps">
      <h2 id="repeat-keeps">Copy when repeating</h2>
      <p class="muted small">
        What a repeat copies from the brew you pick (Brew again in the journal, or the repeat buttons on the brew page). What you're making, the
        brewer and the prep checklist always come along. Anything left out starts as for a new brew.
      </p>
      <fieldset class="keeps" :disabled="saving">
        <legend class="visually-hidden">What a repeat copies</legend>
        <label v-for="o in REPEAT_OPTIONS" :key="o.key" class="checkbox keep">
          <input type="checkbox" :checked="keeps.has(o.key)" @change="toggleKeep(o.key, ($event.target as HTMLInputElement).checked)" />
          <span>
            {{ o.label }}
            <span v-if="o.hint" class="muted small hint">{{ o.hint }}</span>
          </span>
        </label>
      </fieldset>
      <p class="muted small">Results, ratings and notes always start blank for the new brew.</p>
      <button v-if="!repeatDefault" class="btn-link small reset" type="button" :disabled="saving" @click="save('repeat', { repeatKeeps: [...DEFAULT_PREFERENCES.repeatKeeps] })">
        Back to the defaults
      </button>
      <p v-if="error?.in === 'repeat'" class="form-error" role="alert">{{ error.text }}</p>
      <p v-else-if="saved === 'repeat'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="nudge-buttons">
      <h2 id="nudge-buttons">Nudge buttons</h2>
      <p class="muted small">
        −/+ buttons under a field on the log form, to fix a reading without retyping it. On an empty field they show greyed; where there's an expected
        value (the target shot weight, a TDS from your usual extraction, the recipe's time or temperature) the first tap fills it in.
      </p>
      <fieldset class="keeps" :disabled="saving">
        <legend class="visually-hidden">Fields with nudge buttons</legend>
        <label class="checkbox keep">
          <input
            type="checkbox"
            :checked="nudgeAll === 'all'"
            :indeterminate="nudgeAll === 'some'"
            @change="toggleAllNudges(($event.target as HTMLInputElement).checked)"
          />
          <span>All</span>
        </label>
        <label v-for="o in NUDGE_OPTIONS" :key="o.key" class="checkbox keep nudge-field">
          <input type="checkbox" :checked="nudgesOn.includes(o.key)" @change="toggleNudge(o.key, ($event.target as HTMLInputElement).checked)" />
          <span>{{ o.label }}</span>
        </label>
      </fieldset>
      <p class="muted small">A field hidden under Settings → Fields has no buttons.</p>
      <button v-if="!nudgeDefault" class="btn-link small reset" type="button" :disabled="saving" @click="save('nudge', { nudgeButtons: [...DEFAULT_PREFERENCES.nudgeButtons] })">
        Back to the defaults
      </button>
      <p v-if="error?.in === 'nudge'" class="form-error" role="alert">{{ error.text }}</p>
      <p v-else-if="saved === 'nudge'" class="muted small" aria-live="polite">Saved.</p>
    </section>

    <section class="card stack" aria-labelledby="quick-entry">
      <h2 id="quick-entry">Quick entry</h2>
      <p class="muted small">
        After Finish on the timer, a pop-up asks for these one at a time, each with what the brew already has, then Save brew. Full form is always there.
        With no fields ticked it doesn't come up. A brewer can have its own list, and a recipe its own over its brewer's.
      </p>
      <div class="field">
        <label for="quick-for">List for</label>
        <select id="quick-for" v-model="quickFor">
          <option value="">Every brew (your own)</option>
          <optgroup v-if="brewers.length" label="A brewer">
            <option v-for="b in brewers" :key="b.id" :value="`brewer:${b.id}`">{{ b.name }}{{ quick.brewers[b.id] ? ' · own list' : '' }}</option>
          </optgroup>
          <optgroup v-if="recipes.length" label="A recipe">
            <option v-for="r in recipes" :key="r.id" :value="`recipe:${r.id}`">{{ r.name }} ({{ r.brewer.name }}){{ quick.recipes[r.id] ? ' · own list' : '' }}</option>
          </optgroup>
        </select>
      </div>
      <template v-if="ownList">
        <fieldset class="keeps" :disabled="saving">
          <legend class="visually-hidden">Fields asked, in order</legend>
          <div v-for="o in quickRows" :key="o.key" class="quick-row">
            <label class="checkbox keep">
              <input type="checkbox" :checked="ownList.includes(o.key)" @change="setList(toggleQuick(ownList, o.key, ($event.target as HTMLInputElement).checked))" />
              <span>{{ o.label }}</span>
            </label>
            <template v-if="ownList.includes(o.key)">
              <button class="btn-link small" type="button" :disabled="ownList.indexOf(o.key) === 0" :aria-label="`Move ${o.label} up`" @click="setList(moveQuick(ownList, o.key, -1))">↑</button>
              <button class="btn-link small" type="button" :disabled="ownList.indexOf(o.key) === ownList.length - 1" :aria-label="`Move ${o.label} down`" @click="setList(moveQuick(ownList, o.key, 1))">↓</button>
            </template>
          </div>
        </fieldset>
        <button v-if="quickTarget" class="btn-link small reset" type="button" :disabled="saving" @click="setList(null)">Use the {{ quickTarget.kind === 'recipe' ? "brewer's or your own" : 'your own' }} list instead</button>
      </template>
      <template v-else>
        <p class="muted small">Uses {{ inheritedList.length ? inheritedList.map(labelOf).join(', ') : 'no fields (no pop-up)' }}.</p>
        <button class="btn btn-secondary reset" type="button" :disabled="saving" @click="setList([...inheritedList])">Give it its own list</button>
      </template>
      <fieldset class="keeps" :disabled="saving">
        <legend class="small">−/+ buttons in the pop-up</legend>
        <label v-for="o in QUICK_OPTIONS.filter((x) => x.nudge)" :key="o.key" class="checkbox keep">
          <input type="checkbox" :checked="quick.nudges.includes(o.nudge!)" @change="toggleQuickNudge(o.nudge!, ($event.target as HTMLInputElement).checked)" />
          <span>{{ o.label }}</span>
        </label>
      </fieldset>
      <p v-if="error?.in === 'quick'" class="form-error" role="alert">{{ error.text }}</p>
      <p v-else-if="saved === 'quick'" class="muted small" aria-live="polite">Saved.</p>
    </section>
  </SettingsLayout>
</template>

<style scoped>
h2 {
  font-size: 1.15rem;
  margin: 0;
}
p {
  margin: 0;
}
.keeps {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.keep {
  align-items: flex-start;
}
.keep > span {
  display: flex;
  flex-direction: column;
}
.hint {
  font-weight: 400;
}
.nudge-field {
  padding-left: var(--space-4);
}
.reset {
  align-self: flex-start;
}
.quick-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
</style>
