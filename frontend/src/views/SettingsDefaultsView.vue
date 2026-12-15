<script setup lang="ts">
// Settings → Defaults (docs/api/workspaces.md §2 settings): what the whole
// workspace assumes. Owners change them; everyone else sees them.
import { computed, ref, watch } from 'vue';
import { errorMessage } from '../api/client';
import { MAX_REST_DAYS, type DefaultContainerState, type RoastLevel, type RatingStep, type RoastScale, type RoastType, type WorkspaceSettings } from '../api/types';
import { workspacesApi } from '../api/workspaces';
import ContainerPicker from '../components/ContainerPicker.vue';
import { useContainers } from '../composables/useContainers';
import SettingsLayout from '../components/SettingsLayout.vue';
import { usePreferences } from '../composables/usePreferences';
import { ROAST_TYPES } from '../lib/beans';
import { CARRY_LIST, type BeanCarryKey } from '../lib/beanCarry';
import { parseDecimal } from '../lib/format';
import { ROAST_LEVELS } from '../lib/scale';
import { useWorkspaceStore } from '../stores/workspace';

const workspaces = useWorkspaceStore();
const { recipeRoastLevel, ratingStep, roastScale, settings } = usePreferences();
const isOwner = computed(() => workspaces.current?.role === 'owner');
const saving = ref(false);
const error = ref('');
const saved = ref(false);

const SCALES: Array<{ value: RoastScale; label: string; hint: string }> = [
  { value: 'names', label: 'Roast names', hint: 'Cinnamon, City, Full City+ … French. Each implies a level from light to dark.' },
  { value: 'levels', label: 'Light to dark', hint: 'Light, medium-light, medium, medium-dark or dark. Roast names already recorded are kept but not shown.' },
];
const STEPS: Array<{ value: RatingStep; label: string; hint: string }> = [
  { value: 'half', label: 'Half stars', hint: 'From ½ to 5 stars: tap the left half of a star for the half below it.' },
  { value: 'whole', label: 'Whole stars', hint: '1 to 5 stars. Half ratings already recorded still show.' },
];
type Where = 'roast' | 'scale' | 'rating' | 'roasting' | 'beans' | 'zone' | 'year' | 'containers';

// The workspace's time zone (docs/api/workspaces.md §2, timeZone): every
// zone this browser knows, with the one already saved even if it doesn't.
function deviceZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}
const device = deviceZone();
const zones = computed(() => {
  let all: string[] = [];
  try {
    all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    all = [];
  }
  const extra = [settings.value.timeZone, device].filter((z): z is string => !!z && !all.includes(z));
  return [...extra, ...all];
});
const zoneValue = (e: Event) => (e.target as HTMLSelectElement).value || null;
const savedWhere = ref<Where | null>(null);

async function set(changes: Partial<WorkspaceSettings>, where: Where): Promise<boolean> {
  const ws = workspaces.current?.id;
  if (!ws) return false;
  saving.value = true;
  error.value = '';
  saved.value = false;
  savedWhere.value = where;
  try {
    await workspacesApi.setSettings(ws, changes);
    await workspaces.load();
    saved.value = true;
    return true;
  } catch (err) {
    error.value = errorMessage(err);
    return false;
  } finally {
    saving.value = false;
  }
}

// Home roasting (docs/api/workspaces.md §2): the switch saves at once; the
// roaster name and rest days with their Save button.
const { containers, containerError, containersLoading } = useContainers();
const CONTAINER_LABELS: Record<DefaultContainerState, string> = {
  new: 'New beans',
  resting: 'Resting beans',
  homeRoastResting: 'Resting home roasts',
  frozen: 'When frozen',
  thawed: 'When thawed',
  madeActive: 'When made active',
};

const ROAST_TYPE_KEYS = Object.keys(ROAST_TYPES) as RoastType[];
const roasterName = ref('');
const restDays = ref<Record<RoastType, string>>({ filter: '', espresso: '', omni: '' });
const roastedLow = ref(''); // blank = no low roasted stock notice
const savedRoastedLow = computed(() => (settings.value.roastedLowStockGrams === null ? '' : String(settings.value.roastedLowStockGrams)));
function resetRoasting(): void {
  roasterName.value = settings.value.homeRoasterName;
  roastedLow.value = savedRoastedLow.value;
  restDays.value = Object.fromEntries(ROAST_TYPE_KEYS.map((t) => [t, String(settings.value.restDays[t])])) as Record<RoastType, string>;
}
watch(() => [settings.value.homeRoasterName, settings.value.restDays, settings.value.roastedLowStockGrams], resetRoasting, { immediate: true });
const roastingErrors = computed(() => {
  const errors: Partial<Record<RoastType | 'name' | 'low', string>> = {};
  if (!roasterName.value.trim()) errors.name = 'Required';
  if (roastedLow.value.trim()) {
    const low = parseDecimal(roastedLow.value, { scale: 0, min: 1, max: 1_000_000 });
    if (!low.ok) errors.low = low.error;
  }
  for (const t of ROAST_TYPE_KEYS) {
    const days = parseDecimal(restDays.value[t], { scale: 0, min: 0, max: MAX_REST_DAYS });
    if (!days.ok) errors[t] = days.error;
  }
  return errors;
});
const roastingChanged = computed(
  () => roasterName.value.trim() !== settings.value.homeRoasterName || roastedLow.value.trim() !== savedRoastedLow.value || ROAST_TYPE_KEYS.some((t) => restDays.value[t].trim() !== String(settings.value.restDays[t])),
);
// Batch add's carry-over boxes (docs/api/workspaces.md §2, beanCarryOver),
// kept in the shared order.
function setCarry(key: BeanCarryKey, on: boolean): void {
  const next = CARRY_LIST.map((c) => c.key).filter((k) => (k === key ? on : settings.value.beanCarryOver.includes(k)));
  void set({ beanCarryOver: next }, 'beans');
}
async function saveRoasting(): Promise<void> {
  if (Object.keys(roastingErrors.value).length) return;
  const days = Object.fromEntries(ROAST_TYPE_KEYS.map((t) => [t, Number(restDays.value[t])])) as Record<RoastType, number>;
  const low = roastedLow.value.trim() ? Number(roastedLow.value) : null;
  await set({ homeRoasterName: roasterName.value.trim(), restDays: days, roastedLowStockGrams: low }, 'roasting');
}
</script>

<template>
  <SettingsLayout title="Defaults">
    <p class="muted">For everyone in {{ workspaces.current?.name }}.</p>

    <section class="card stack" aria-labelledby="def-roast">
      <h2 id="def-roast">Roast for recipes</h2>
      <div class="field">
        <label for="recipe-roast">Recipes are written for a</label>
        <select v-if="isOwner" id="recipe-roast" :value="recipeRoastLevel" :disabled="saving" @change="set({ recipeRoastLevel: ($event.target as HTMLSelectElement).value as RoastLevel }, 'roast')">
          <option v-for="(r, key) in ROAST_LEVELS" :key="key" :value="key">{{ r.label.toLowerCase() }} roast</option>
        </select>
        <p v-else id="recipe-roast" class="value">{{ ROAST_LEVELS[recipeRoastLevel].label.toLowerCase() }} roast</p>
      </div>
      <p class="muted small">
        A recipe's expected yield is estimated for this roast, and adjusted when you brew a lighter or darker bean (darker grounds hold more
        water). Beans without a roast level are treated as this roast too. Your own measured brews replace the estimate once you have some.
      </p>
      <p v-if="error && savedWhere === 'roast'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && savedWhere === 'roast'" class="muted small" aria-live="polite">Saved.</p>
    </section>

    <section class="card stack" aria-labelledby="def-scale">
      <h2 id="def-scale">How beans record their roast</h2>
      <fieldset class="choices" :disabled="!isOwner || saving">
        <legend class="visually-hidden">How beans record their roast</legend>
        <label v-for="s in SCALES" :key="s.value" class="choice">
          <input type="radio" name="roast-scale" :value="s.value" :checked="roastScale === s.value" @change="set({ roastScale: s.value }, 'scale')" />
          <span>
            <strong>{{ s.label }}</strong>
            <span class="muted small">{{ s.hint }}</span>
          </span>
        </label>
      </fieldset>
      <p class="muted small">The bean form, the bean list and the guest menu follow this.</p>
      <p v-if="error && savedWhere === 'scale'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && savedWhere === 'scale'" class="muted small" aria-live="polite">Saved.</p>
    </section>

    <section class="card stack" aria-labelledby="def-rating">
      <h2 id="def-rating">Ratings</h2>
      <fieldset class="choices" :disabled="!isOwner || saving">
        <legend class="visually-hidden">Ratings</legend>
        <label v-for="s in STEPS" :key="s.value" class="choice">
          <input type="radio" name="rating-step" :value="s.value" :checked="ratingStep === s.value" @change="set({ ratingStep: s.value }, 'rating')" />
          <span>
            <strong>{{ s.label }}</strong>
            <span class="muted small">{{ s.hint }}</span>
          </span>
        </label>
      </fieldset>
      <p class="muted small">How brews and beans are rated.</p>
      <p v-if="error && savedWhere === 'rating'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && savedWhere === 'rating'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="def-roasting">
      <h2 id="def-roasting">Home roasting</h2>
      <label class="checkbox">
        <input type="checkbox" :checked="settings.homeRoasting" :disabled="!isOwner || saving" @change="set({ homeRoasting: ($event.target as HTMLInputElement).checked }, 'roasting')" />
        <span>
          Roast your own coffee here
          <span class="muted small hint">Adds a Brew | Roast switch to the header. Roast mode has its own tabs for green stock and roasters. Turning it off hides them; nothing is deleted.</span>
        </span>
      </label>
      <form v-if="settings.homeRoasting" class="stack" novalidate @submit.prevent="saveRoasting">
        <div class="field">
          <label for="roaster-name">Roaster name on your roasts</label>
          <input id="roaster-name" v-model="roasterName" maxlength="255" :disabled="!isOwner || saving" :aria-invalid="!!roastingErrors.name" />
          <span v-if="roastingErrors.name" class="field-error">{{ roastingErrors.name }}</span>
        </div>
        <fieldset class="rest" :disabled="!isOwner || saving">
          <legend>Days a roast rests before it's ready</legend>
          <div class="rest-days">
            <div v-for="t in ROAST_TYPE_KEYS" :key="t" class="field">
              <label :for="`rest-${t}`">{{ ROAST_TYPES[t].label }}</label>
              <input :id="`rest-${t}`" v-model="restDays[t]" inputmode="numeric" :aria-invalid="!!roastingErrors[t]" />
              <span v-if="roastingErrors[t]" class="field-error">{{ roastingErrors[t] }}</span>
            </div>
          </div>
          <p class="muted small">Each roast starts from its type's days, and can change its own.</p>
        </fieldset>
        <div class="field">
          <label for="roasted-low">Roasted coffee low at (g)</label>
          <input id="roasted-low" v-model="roastedLow" inputmode="numeric" placeholder="e.g. 250" :disabled="!isOwner || saving" aria-describedby="roasted-low-hint" :aria-invalid="!!roastingErrors.low" />
          <span v-if="roastingErrors.low" class="field-error">{{ roastingErrors.low }}</span>
          <span id="roasted-low-hint" class="muted small">Brews use up a bean's stock. When one takes your home roasts (frozen ones too) below this, whoever logged it is told it's time to roast. Blank turns it off.</span>
        </div>
        <div v-if="isOwner && roastingChanged" class="buttons">
          <button class="btn btn-secondary" type="button" :disabled="saving" @click="resetRoasting">Undo</button>
          <button class="btn btn-primary" type="submit" :disabled="saving || Object.keys(roastingErrors).length > 0">Save</button>
        </div>
      </form>
      <p v-if="error && savedWhere === 'roasting'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && savedWhere === 'roasting'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="def-containers">
      <h2 id="def-containers">Default containers</h2>
      <ContainerPicker v-for="(label, state) in CONTAINER_LABELS" :key="state" :id="`default-container-${state}`"
        :label="label" :containers="containers" :model-value="settings.defaultContainers[state] ?? null"
        :existing-id="settings.defaultContainers[state]" :disabled="!isOwner || saving || containersLoading || !!containerError"
        @update:model-value="set({ defaultContainers: { [state]: $event } }, 'containers')" />
      <p v-if="containerError" class="form-error" role="alert">Could not load containers. {{ containerError }}</p>
      <p v-if="error && savedWhere === 'containers'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && savedWhere === 'containers'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="def-beans">
      <h2 id="def-beans">Beans</h2>
      <label class="checkbox">
        <input type="checkbox" :checked="settings.batchAddBeans" :disabled="!isOwner || saving" @change="set({ batchAddBeans: ($event.target as HTMLInputElement).checked }, 'beans')" />
        <span>
          Add several batches at once
          <span class="muted small hint">The Add bean page gets an Add several batches button. Each field gets a Carry over box, and Next batch saves the bean and starts the next one with what's ticked. Handy for home roasts.</span>
        </span>
      </label>
      <fieldset v-if="settings.batchAddBeans" class="carry" :disabled="!isOwner || saving">
        <legend>Carried over to the next batch</legend>
        <p class="muted small">What starts ticked; each batch can change it. The batch number always moves on to the next.</p>
        <div class="carry-list">
          <label v-for="c in CARRY_LIST" :key="c.key" class="checkbox">
            <input type="checkbox" :checked="settings.beanCarryOver.includes(c.key)" @change="setCarry(c.key, ($event.target as HTMLInputElement).checked)" />
            {{ c.label }}
          </label>
        </div>
      </fieldset>
      <p v-if="error && savedWhere === 'beans'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && savedWhere === 'beans'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="def-year">
      <h2 id="def-year">Your Year in Coffee</h2>
      <label class="checkbox">
        <input type="checkbox" :checked="settings.yearInCoffeeForViewers" :disabled="!isOwner || saving" @change="set({ yearInCoffeeForViewers: ($event.target as HTMLInputElement).checked }, 'year')" />
        <span>
          Viewers see the bar's year
          <span class="muted small hint">Viewers don't brew, so their Year in Coffee opens as the whole workspace's: everyone's brews, with members by name. Off, they don't get it.</span>
        </span>
      </label>
      <p v-if="error && savedWhere === 'year'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && savedWhere === 'year'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <section class="card stack" aria-labelledby="def-zone">
      <h2 id="def-zone">Time zone</h2>
      <div class="field">
        <label for="ws-zone">The workspace's time zone</label>
        <select v-if="isOwner" id="ws-zone" :value="settings.timeZone ?? ''" :disabled="saving" @change="set({ timeZone: zoneValue($event) }, 'zone')">
          <option value="">The server's default</option>
          <option v-for="z in zones" :key="z" :value="z">{{ z.replace(/_/g, ' ') }}</option>
        </select>
        <p v-else id="ws-zone" class="value">{{ settings.timeZone?.replace(/_/g, ' ') ?? "The server's default" }}</p>
      </div>
      <div v-if="isOwner && device && settings.timeZone !== device">
        <button class="btn btn-secondary" type="button" :disabled="saving" @click="set({ timeZone: device }, 'zone')">Use this device's ({{ device.replace(/_/g, ' ') }})</button>
      </div>
      <p class="muted small">
        For brews logged without their device's time (older ones): their roast age for the AI and the time in reminders. Also when recap
        notifications come for anyone who hasn't set their own. The server's default is BREW_TIMEZONE in its settings, else UTC.
      </p>
      <p v-if="error && savedWhere === 'zone'" class="form-error" role="alert">{{ error }}</p>
      <p v-if="saved && savedWhere === 'zone'" class="muted small" aria-live="polite">Saved.</p>
    </section>
    <p v-if="!isOwner" class="muted small">Only owners can change these.</p>
  </SettingsLayout>
</template>

<style scoped>
h2 {
  font-size: 1.15rem;
}
p {
  margin: 0;
}
.field select {
  max-width: 16rem;
}
.value {
  font-weight: 600;
}
.choices {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.choice {
  display: flex;
  gap: var(--space-2);
  align-items: flex-start;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  cursor: pointer;
}
.choice:has(input:checked) {
  border-color: var(--brand);
  background: var(--brand-tint);
}
.choice input {
  margin-top: 0.3rem;
  accent-color: var(--brand);
}
.choice > span {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.hint {
  display: block;
}
.rest,
.carry {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.carry-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
  gap: var(--space-1) var(--space-3);
}
.rest legend,
.carry legend {
  padding: 0;
  margin-bottom: var(--space-1);
  font-weight: 600;
  font-size: 0.9rem;
}
.rest-days {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 7rem));
  gap: var(--space-3);
}
.buttons {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
