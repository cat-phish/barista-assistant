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
//   own list and its −/+ buttons (a brewer's or recipe's own is on its form).
// - Bluetooth scale (docs/specs/features/F-BT-SCALE.md): on or off, its
//   colours on the timer and start on first pour, saved on this device only.
// The rest is yours only; saved as soon as a box changes.
import { computed, ref } from 'vue';
import { errorMessage } from '../api/client';
import type { MethodKind, NudgeKey, QuickEntry, QuickKey, RememberKey, RepeatKeep, UserPreferences } from '../api/types';
import { QUICK_OPTIONS } from '../lib/quickEntry';
import QuickListEditor from '../components/QuickListEditor.vue';
import SettingsLayout from '../components/SettingsLayout.vue';
import { DEFAULT_PREFERENCES, usePreferences } from '../composables/usePreferences';
import { NUDGE_OPTIONS, nudgeAllState, withNudge } from '../lib/nudge';
import { REMEMBER_OPTIONS } from '../lib/rememberSetup';
import { REPEAT_GROUP_OPTIONS, REPEAT_OPTIONS } from '../lib/repeatBrew';
import { METHOD_KINDS, METHOD_ORDER } from '../lib/equipment';
import { startDelayFor } from '../lib/startDelay';
import { useAuthStore } from '../stores/auth';
import { useScaleStore } from '../stores/scale';

type Section = 'remember' | 'repeat' | 'buttons' | 'timer' | 'nudge' | 'quick';
const auth = useAuthStore();
const scale = useScaleStore();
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

// Quick entry: your own list; a brewer's or recipe's is set on its form.
const quick = computed<QuickEntry>(() => prefs.value.quickEntry ?? DEFAULT_PREFERENCES.quickEntry);
function setQuickFields(fields: QuickKey[]): Promise<void> {
  return save('quick', { quickEntry: { ...quick.value, fields } });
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
    <section class="card stack" aria-labelledby="bt-scale">
      <h2 id="bt-scale">Bluetooth scale</h2>
      <label class="checkbox" :class="{ muted: !scale.supported }">
        <input
          type="checkbox"
          :checked="scale.enabled"
          :disabled="!scale.supported"
          aria-describedby="bt-scale-note"
          @change="scale.setSwitch(($event.target as HTMLInputElement).checked)"
        />
        Use a Bluetooth scale on this device
      </label>
      <p id="bt-scale-note" class="muted small">
        <template v-if="scale.supported">Shows the live weight on the brew page. Works with the Bookoo Themis Ultra, and the Themis Mini (untested).</template>
        <template v-else>Not available on this device</template>
      </p>
      <label v-if="scale.enabled" class="checkbox keep">
        <input type="checkbox" :checked="scale.colour" @change="scale.setColour(($event.target as HTMLInputElement).checked)" />
        <span>
          Colour the weight and pour rate
          <span class="muted small hint">On the timer: the weight has one colour close to the step's target and another once it's over. A filter pour's rate is green near its target rate, yellow further off and red far off.</span>
        </span>
      </label>
      <label v-if="scale.enabled" class="checkbox keep">
        <input type="checkbox" :checked="scale.firstPour" @change="scale.setFirstPour(($event.target as HTMLInputElement).checked)" />
        <span>
          Start on first pour
          <span class="muted small hint">Filter brews: the timer's button becomes Tare & wait for first pour, and the clock starts when you pour. Tap it with everything on the scale, since anything added after it starts the clock too. This is the default for brewers and recipes without a start trigger of their own; it doesn't turn their choices on or off.</span>
        </span>
      </label>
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
        With no fields ticked it doesn't come up. A brewer or recipe can have its own list: Quick entry on its edit page.
      </p>
      <QuickListEditor :list="quick.fields" :disabled="saving" @change="setQuickFields" />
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

</style>
