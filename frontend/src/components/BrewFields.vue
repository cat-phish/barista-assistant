<script setup lang="ts">
// Brew detail inputs shared by the brew flow's log form and journal editing.
// Validate with parseBrewDraft (lib/brewDraft.ts); pass its errors in.
import { computed, ref, watch } from 'vue';
import type { BrewProblem, FlavorPick, Grinder, Guest, MethodKind, PrepTool, RecipeStyle, Vessel, WaterProfile } from '../api/types';
import { netYield, setGroundOut, type BrewDraft, type BrewDraftErrors } from '../lib/brewDraft';
import { brixToTds, DEFAULT_EY_ESPRESSO, DEFAULT_EY_FILTER, expectedBrix, expectedTds, extractionHint, usesWater } from '../lib/extraction';
import { DILUTION_WITH, isColdStyle, STEEP_TEMPS } from '../lib/coldBrew';
import { sameDial } from '../lib/dialForm';
import { formatGrams } from '../lib/format';
import { grinderRetentionText } from '../lib/grinderRetention';
import { grinderChoices } from '../lib/grinderStart';
import { problemsFor, toolsFor } from '../lib/prepTools';
import { nudgeSpec } from '../lib/nudge';
import { TEMPERATURE_LABELS, tempText } from '../lib/units';
import { DEFAULT_PREFERENCES, usePreferences } from '../composables/usePreferences';
import { useAiAvailable } from '../composables/useAiAvailable';
import { useFieldVisibility } from '../composables/useFieldVisibility';
import type { ScaleFilled } from '../composables/useScaleFill';
import RatingInput from './RatingInput.vue';
import TasteAttributesInput from './TasteAttributesInput.vue';
import FlavorWheel from './FlavorWheel.vue';
import GrindInput from './GrindInput.vue';
import VesselField from './VesselField.vue';
import NudgeButtons from './NudgeButtons.vue';
import BrewForWho from './BrewForWho.vue';
import TimeInput from './TimeInput.vue';
import UseWeightButton from './UseWeightButton.vue';
import WeighSteps from './WeighSteps.vue';

// Its fields are changed in place and it's never replaced, so views pass :model-value alone.
const draft = defineModel<BrewDraft>({ required: true });
// Hidden fields (Settings → Fields) that this brew already records stay shown.
const aiAvailable = useAiAvailable();
const { show, reveal } = useFieldVisibility();
const showAttributes = computed(() => props.experiment || show('brew.attributes'));
reveal({
  'brew.yield': draft.value.yieldGrams,
  'brew.jarWater': draft.value.jarWater,
  'brew.tds': draft.value.tds,
  'brew.temp': draft.value.temp,
  'brew.grinder': draft.value.grinderId,
  'brew.grind': draft.value.grind,
  'brew.rpm': draft.value.rpm,
  'brew.grinderWeights': draft.value.beanIn || draft.value.groundOut,
  'brew.waterProfile': draft.value.waterProfileId,
  'brew.prepTools': draft.value.toolIds,
  'brew.problems': draft.value.problemIds,
  'brew.forWho': draft.value.forGuests,
  'brew.attributes': Object.values(draft.value.attributes).some((v) => v !== null),
  'brew.flavors': draft.value.flavors,
  'brew.firstDrop': draft.value.firstDrop,
  'brew.steepTemp': draft.value.steepTemp,
});
// Cold styles (lib/coldBrew.ts): fridge or room, and how it was served.
const coldStyle = computed(() => isColdStyle(props.recipeStyle));
// A concentrate (docs/api/recipes.md §5) is any other filter brew served
// diluted, e.g. poured over ice: its dilution shows for a recipe with one, and
// from the moment the brew has one (as hadIce below); its TDS is the
// concentrate's, before diluting.
const hadDilution = ref(false);
watch(
  () => draft.value.dilution,
  (dilution) => {
    if (!dilution.trim()) return;
    hadDilution.value = true;
    reveal({ 'brew.dilution': dilution });
  },
  { immediate: true },
);
const dilutionShown = computed(() => !props.espresso && (coldStyle.value || props.concentrate || hadDilution.value) && show('brew.dilution'));
const concentrateNow = computed(() => !coldStyle.value && dilutionShown.value && draft.value.dilution.trim() !== '');
const { prefs, temperatureUnit } = usePreferences();
const props = defineProps<{
  errors: BrewDraftErrors;
  showErrors: boolean;
  grinders: Grinder[];
  waterProfiles?: WaterProfile[]; // the workspace's (docs/api/water-profiles.md §3c)
  vessels?: Vessel[]; // the workspace's (docs/api/vessels.md §3g)
  prepTools?: PrepTool[]; // the workspace's, in order (docs/api/prep-tools.md §3d)
  problems?: BrewProblem[]; // the workspace's, in order (docs/api/brew-problems.md §6b)
  guests?: Guest[]; // the workspace's (docs/api/guests.md §2d); missing = who it's for isn't asked
  methodKind?: MethodKind | null; // the recipe's; null = no recipe (every tool shows)
  brewerId?: string | null; // the recipe's brewer, for the prep tools and problems offered for it
  expectedYieldGrams?: number | null; // the recipe's estimate (espresso: target), shown for comparison
  espresso?: boolean; // shot weight instead of water (docs/api/brew-logs.md §6)
  drinkTasting?: boolean; // the drink has ingredients: rate the brew and the drink apart
  recipeStyle?: RecipeStyle | null; // decides how extraction yield is worked out
  iced?: boolean; // the recipe is flash chilled (has ice), so the ice is asked for
  concentrate?: boolean; // the recipe is served diluted, so the dilution is asked for
  savedFlavors?: readonly FlavorPick[]; // editing: the brew's picks as stored (labels of ones the wheel no longer has)
  // A long cold brew batch (cold brew, Kyoto drip): its yield is the
  // concentrate made, which its servings and stock are worked out from
  // (BACKLOG.md item 14), so it's always asked for.
  batch?: boolean;
  batchEstimateGrams?: number | null; // the estimate when it isn't weighed
  // What the nudge buttons fill in on an empty box (lib/nudge.ts):
  expectedEy?: number | null; // extraction % to expect TDS and Brix from; missing = the default
  expectedTimeSec?: number | null; // the recipe's target, else your last brew of it
  expectedTempC?: number | null;
  fromScale?: ScaleFilled | null; // the field the timer filled in from the scale
  weigh?: boolean; // offer Weigh on the yield: a filter brew's log form, while it isn't saving
  experiment?: boolean; // an experiment's cup: its taste attributes are always asked for (docs/api/experiments.md §6d)
}>();

// Measured yield vs the recipe's estimate, e.g. "+6 g vs expected 220 g".
const expectedWord = computed(() => (props.espresso ? 'target' : 'expected'));
const yieldComparison = computed(() => {
  const expected = props.expectedYieldGrams;
  const measured = netYield(draft.value);
  if (expected == null || measured === null) return '';
  const diff = Math.round((measured - expected) * 10) / 10;
  return `${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${Math.abs(diff)} g vs ${expectedWord.value} ${formatGrams(expected)} g`;
});

const yieldLabel = computed(() => (draft.value.vesselId ? 'Total weight (g)' : props.espresso ? 'Shot weight (g)' : props.batch ? 'Concentrate made (g)' : 'Yield (g)'));
// In a vessel the box holds the total, so the hint says what that makes.
const yieldHint = computed(() => {
  const net = draft.value.vesselId ? netYield(draft.value) : null;
  const made = net === null ? '' : `Yield ${formatGrams(net)} g`;
  return [made, yieldComparison.value].filter(Boolean).join(' · ');
});
// A batch shows its yield even when it's hidden under Settings → Fields.
watch(
  () => props.batch,
  (batch) => {
    if (batch) reveal({ 'brew.yield': 'batch' });
  },
  { immediate: true },
);
const batchHint = computed(() =>
  props.batch && !draft.value.yieldGrams.trim()
    ? `Servings and what's left are worked out from it${props.batchEstimateGrams != null ? `; without it, ≈ ${formatGrams(props.batchEstimateGrams)} g is assumed` : ''}`
    : '',
);
// The vessel picker shows while the brew has one, even if hidden under
// Settings → Fields: its weight is being subtracted.
watch(
  () => draft.value.vesselId,
  (vesselId) => reveal({ 'brew.vessel': vesselId }),
  { immediate: true },
);

const num = (s: string): number | null => {
  const n = Number(s.replace(',', '.'));
  return s.trim() && Number.isFinite(n) && n > 0 ? n : null;
};
const eyHint = computed(() => extractionHint(draft.value, props.espresso ?? false, props.recipeStyle ?? null));

// A Brix reading fills in TDS as it's typed. Only TDS is saved, so Brix starts
// empty; typing a TDS that no longer matches it clears it.
const brix = ref('');
const brixAsTds = (s: string): string | null => {
  const n = num(s);
  return n === null ? null : String(brixToTds(n));
};
watch(brix, (b) => {
  const tds = brixAsTds(b);
  if (tds !== null) draft.value.tds = tds;
});
watch(
  () => draft.value.tds,
  (tds) => {
    if (brix.value && brixAsTds(brix.value) !== tds) brix.value = '';
  },
);

// Nudge buttons (Settings → Brew setup, docs/api/auth.md §1 nudgeButtons):
// which fields have them, and what an empty box's first tap fills in.
const nudges = computed(() => new Set(prefs.value.nudgeButtons ?? DEFAULT_PREFERENCES.nudgeButtons));
const specs = computed(() => ({
  dose: nudgeSpec('dose'),
  water: nudgeSpec('water'),
  yield: nudgeSpec('yield'),
  brix: nudgeSpec('brix'),
  tds: nudgeSpec('tds'),
  time: nudgeSpec('time'),
  temp: nudgeSpec('temp', TEMPERATURE_LABELS[temperatureUnit.value]),
}));
// In a vessel the box holds the total, so there's no estimate for it.
const expectedYieldBox = computed(() => (draft.value.vesselId ? null : props.batch ? (props.batchEstimateGrams ?? null) : (props.expectedYieldGrams ?? null)));
const expectedTdsBox = computed(() => {
  const beverage = usesWater(props.recipeStyle ?? null) ? num(draft.value.water) : (netYield(draft.value) ?? expectedYieldBox.value);
  const ey = props.expectedEy ?? (props.espresso ? DEFAULT_EY_ESPRESSO : DEFAULT_EY_FILTER);
  return expectedTds(num(draft.value.dose), beverage, ey);
});
// From the TDS as typed, else the expected one.
const expectedBrixBox = computed(() => expectedBrix(num(draft.value.tds) ?? expectedTdsBox.value));
const expectedTempBox = computed(() => {
  const t = tempText(props.expectedTempC, temperatureUnit.value);
  return t ? Number(t) : null;
});

// Flash chilled (docs/api/brew-logs.md §6): brewed onto ice, weighed with it,
// and no TDS reading, so TDS and Brix are greyed out (and TDS isn't sent;
// clearing the ice brings a typed one back).
const onIce = computed(() => !props.espresso && num(draft.value.ice) !== null);
const yieldNote = computed(() => {
  if (props.batch) return draft.value.vesselId ? 'vessel and concentrate, after straining' : 'weigh it after straining';
  if (draft.value.vesselId) return onIce.value ? 'vessel, coffee and ice' : 'vessel and coffee';
  return '';
});
// The Ice field shows for a recipe with ice, and from the moment the brew has
// some (a repeat, the recipe loading, an old log): it then stays, even if the
// field is hidden under Settings → Fields or emptied to retype it.
const hadIce = ref(false);
watch(
  () => draft.value.ice,
  (ice) => {
    if (!ice.trim()) return;
    hadIce.value = true;
    reveal({ 'brew.ice': ice });
  },
  { immediate: true },
);

// Active grinders that can grind for the recipe's method, plus the brew's own
// even if it's since been archived or marked as not for it.
const grinderOptions = computed(() => grinderChoices(props.grinders, props.methodKind, draft.value.grinderId));
const grinderById = (id: string) => props.grinders.find((g) => g.id === id) ?? null;
const grinder = computed(() => grinderById(draft.value.grinderId));
// A setting typed for one dial would be read as another on a different one, so
// it's put aside with its grinder, and comes back if that is picked again.
// Sync: before anything else reads or fills in the box.
const putAside = new Map<string, string>();
watch(
  () => draft.value.grinderId,
  (now, was) => {
    if (sameDial(grinderById(now), grinderById(was))) return;
    putAside.set(was, draft.value.grind);
    draft.value.grind = putAside.get(now) ?? '';
  },
  { flush: 'sync' },
);
// Weighing the beans before and after grinding shows what the grinder kept.
const retentionHint = computed(() => grinderRetentionText(num(draft.value.beanIn), num(draft.value.groundOut)));
// The speed is asked for only on a variable-speed grinder (docs/api/grinders.md §3b).
const speedGrinder = computed(() => (grinder.value?.variableSpeed ? grinder.value : null));
const rpmPlaceholder = computed(() => {
  const g = speedGrinder.value;
  return g?.rpmMin != null && g.rpmMax != null ? `${g.rpmMin}–${g.rpmMax}` : 'e.g. 900';
});
// The prep checklist: the tools offered for this method or brewer (lib/prepTools.ts).
const toolOptions = computed(() => toolsFor(props.prepTools ?? [], { kind: props.methodKind ?? null, brewerId: props.brewerId ?? null }, draft.value.toolIds));
// What went wrong: the problems offered for this method or brewer (Bar setup → Problems).
const problemOptions = computed(() => problemsFor(props.problems ?? [], { kind: props.methodKind ?? null, brewerId: props.brewerId ?? null }, draft.value.problemIds));
// Likewise for water; with none set up, the only choice says so.
const waterOptions = computed(() => (props.waterProfiles ?? []).filter((w) => !w.archivedAt || w.id === draft.value.waterProfileId));
</script>

<template>
  <div class="stack">
    <div class="form-row">
      <div class="field">
        <label for="brew-dose">Dose (g)<span class="req" aria-hidden="true">*</span></label>
        <input id="brew-dose" aria-required="true" v-model="draft.dose" inputmode="decimal" :aria-invalid="showErrors && !!errors.dose" />
        <!-- Not beside Grounds out, which sets the dose. -->
        <UseWeightButton v-if="!show('brew.grinderWeights')" field="Dose" :value="draft.dose" :round-to="0.1" @use="draft.dose = $event" />
        <NudgeButtons v-if="nudges.has('dose')" v-model="draft.dose" :spec="specs.dose" label="Adjust the dose" />
        <span v-if="showErrors && errors.dose" class="field-error">{{ errors.dose }}</span>
      </div>
      <div v-if="espresso" class="field">
        <label for="brew-yield">{{ yieldLabel }}<span class="req" aria-hidden="true">*</span></label>
        <input
          id="brew-yield" aria-required="true"
          v-model="draft.yieldGrams"
          inputmode="decimal"
          :placeholder="expectedYieldGrams != null && !draft.vesselId ? `Target ${formatGrams(expectedYieldGrams)}` : ''"
          :aria-invalid="showErrors && !!errors.yieldGrams"
        />
        <UseWeightButton :field="yieldLabel" :value="draft.yieldGrams" :round-to="0.1" :vessel-grams="draft.vesselGrams" @use="draft.yieldGrams = $event" />
        <NudgeButtons v-if="nudges.has('yield')" v-model="draft.yieldGrams" :spec="specs.yield" :expected="expectedYieldBox" label="Adjust the shot weight" />
        <span v-if="fromScale === 'yieldGrams'" class="hint">From scale</span>
        <span v-if="showErrors && errors.yieldGrams" class="field-error">{{ errors.yieldGrams }}</span>
        <span v-else-if="yieldHint" class="hint">{{ yieldHint }}</span>
      </div>
      <VesselField v-if="espresso && show('brew.vessel')" v-model="draft" :vessels="vessels ?? []" />
      <div v-if="!espresso" class="field">
        <label for="brew-water">{{ onIce ? 'Hot water (g)' : 'Water (g)' }}<span class="req" aria-hidden="true">*</span></label>
        <input id="brew-water" aria-required="true" v-model="draft.water" inputmode="decimal" :aria-invalid="showErrors && !!errors.water" />
        <UseWeightButton field="Water" :value="draft.water" :round-to="1" @use="draft.water = $event" />
        <NudgeButtons v-if="nudges.has('water')" v-model="draft.water" :spec="specs.water" label="Adjust the water" />
        <span v-if="fromScale === 'water'" class="hint">From scale</span>
        <span v-if="showErrors && errors.water" class="field-error">{{ errors.water }}</span>
      </div>
      <div v-if="!espresso && show('brew.ice') && (iced || hadIce)" class="field">
        <label for="brew-ice">Ice (g)</label>
        <input id="brew-ice" v-model="draft.ice" inputmode="decimal" placeholder="none" :aria-invalid="showErrors && !!errors.ice" />
        <span v-if="showErrors && errors.ice" class="field-error">{{ errors.ice }}</span>
        <span v-else class="hint">Brewed onto it. Poured over ice afterwards? Leave empty: that’s a concentrate, set by the recipe’s dilution</span>
      </div>
    </div>
    <div v-if="!espresso && show('brew.yield')" class="form-row">
      <div class="field">
        <label for="brew-yield">{{ yieldLabel }}<span v-if="yieldNote" class="muted"> ({{ yieldNote }})</span></label>
        <input
          id="brew-yield"
          v-model="draft.yieldGrams"
          inputmode="decimal"
          :placeholder="draft.vesselId ? '' : batch && batchEstimateGrams != null ? `≈ ${formatGrams(batchEstimateGrams)}` : expectedYieldGrams != null ? `Expected ~${formatGrams(expectedYieldGrams)}` : ''"
          :aria-invalid="showErrors && !!errors.yieldGrams"
        />
        <UseWeightButton :field="yieldLabel" :value="draft.yieldGrams" :round-to="1" :vessel-grams="draft.vesselGrams" @use="draft.yieldGrams = $event" />
        <WeighSteps v-if="weigh" v-model="draft" :vessels="vessels ?? []" done />
        <NudgeButtons v-if="nudges.has('yield')" v-model="draft.yieldGrams" :spec="specs.yield" :expected="expectedYieldBox" label="Adjust the yield" />
        <span v-if="fromScale === 'yieldGrams'" class="hint">From scale</span>
        <span v-if="showErrors && errors.yieldGrams" class="field-error">{{ errors.yieldGrams }}</span>
        <span v-else-if="yieldHint" class="hint">{{ yieldHint }}</span>
        <span v-else-if="batchHint" class="hint">{{ batchHint }}</span>
      </div>
      <VesselField v-if="show('brew.vessel')" v-model="draft" :vessels="vessels ?? []" />
    </div>
    <div v-if="batch && show('brew.jarWater')" class="form-row">
      <div class="field">
        <label for="brew-jar-water">Water added to the jar (g)</label>
        <input id="brew-jar-water" v-model="draft.jarWater" inputmode="decimal" placeholder="none" :aria-invalid="showErrors && !!errors.jarWater" />
        <span v-if="showErrors && errors.jarWater" class="field-error">{{ errors.jarWater }}</span>
        <span v-else class="hint">Only if you diluted the whole batch. Usually each glass is diluted when it's poured</span>
      </div>
    </div>
    <div v-if="show('brew.tds')" class="form-row">
      <div class="field">
        <label for="brew-brix">Brix (°Bx)</label>
        <input id="brew-brix" v-model="brix" inputmode="decimal" :placeholder="espresso ? 'e.g. 11' : 'e.g. 1.6'" :disabled="onIce" />
        <NudgeButtons v-if="nudges.has('brix') && !onIce" v-model="brix" :spec="specs.brix" :expected="expectedBrixBox" label="Adjust the Brix" />
        <span class="hint">{{ onIce ? 'Not taken when brewed onto ice' : 'Fills in TDS' }}</span>
      </div>
      <div class="field">
        <label for="brew-tds">{{ concentrateNow ? 'Concentrate TDS (%)' : 'TDS (%)' }}</label>
        <input id="brew-tds" v-model="draft.tds" inputmode="decimal" :placeholder="espresso ? 'e.g. 9.5' : 'e.g. 1.38'" :disabled="onIce" :aria-invalid="showErrors && !!errors.tds" />
        <NudgeButtons v-if="nudges.has('tds') && !onIce" v-model="draft.tds" :spec="specs.tds" :expected="expectedTdsBox" label="Adjust the TDS" />
        <span v-if="onIce && draft.tds.trim()" class="hint">Not saved while there's ice</span>
        <span v-else-if="showErrors && errors.tds" class="field-error">{{ errors.tds }}</span>
        <span v-else-if="eyHint" class="hint">{{ eyHint }}</span>
      </div>
    </div>
    <div class="form-row">
      <div class="field">
        <label for="brew-time">{{ espresso ? 'Shot time' : 'Total time' }}<span class="req" aria-hidden="true">*</span></label>
        <TimeInput id="brew-time" aria-required="true" v-model="draft.time" placeholder="m:ss" :aria-invalid="showErrors && !!errors.time" />
        <NudgeButtons v-if="nudges.has('time')" v-model="draft.time" :spec="specs.time" :expected="expectedTimeSec ?? null" label="Adjust the time" />
        <span v-if="showErrors && errors.time" class="field-error">{{ errors.time }}</span>
        <!-- The brew page's finish offset note, with its Undo. -->
        <slot name="time-note" />
      </div>
      <div v-if="espresso && show('brew.firstDrop')" class="field">
        <label for="brew-first-drop">First drop (s)</label>
        <input id="brew-first-drop" v-model="draft.firstDrop" inputmode="decimal" placeholder="e.g. 7.4" :aria-invalid="showErrors && !!errors.firstDrop" />
        <span v-if="showErrors && errors.firstDrop" class="field-error">{{ errors.firstDrop }}</span>
      </div>
      <div v-if="show('brew.temp')" class="field">
        <label for="brew-temp">Water temp ({{ TEMPERATURE_LABELS[temperatureUnit] }})</label>
        <input id="brew-temp" v-model="draft.temp" inputmode="decimal" :aria-invalid="showErrors && !!errors.temp" />
        <NudgeButtons v-if="nudges.has('temp')" v-model="draft.temp" :spec="specs.temp" :expected="expectedTempBox" label="Adjust the water temp" />
        <span v-if="showErrors && errors.temp" class="field-error">{{ errors.temp }}</span>
      </div>
    </div>
    <div v-if="show('brew.grinder') || show('brew.grind') || (speedGrinder && show('brew.rpm'))" class="form-row">
      <div v-if="show('brew.grinder')" class="field">
        <label for="brew-grinder">Grinder</label>
        <select id="brew-grinder" v-model="draft.grinderId">
          <option value="">None recorded</option>
          <option v-for="g in grinderOptions" :key="g.id" :value="g.id">{{ g.name }}{{ g.archivedAt ? ' (archived)' : '' }}</option>
        </select>
      </div>
      <div v-if="show('brew.grind')" class="field">
        <label for="brew-grind">Grind setting</label>
        <GrindInput id="brew-grind" v-model="draft.grind" :dial="grinder" :error="showErrors ? errors.grind : ''" :nudge="nudges.has('grind')" />
      </div>
      <div v-if="speedGrinder && show('brew.rpm')" class="field">
        <label for="brew-rpm">Speed (RPM)</label>
        <input id="brew-rpm" v-model="draft.rpm" inputmode="numeric" :placeholder="rpmPlaceholder" :aria-invalid="showErrors && !!errors.rpm" />
        <span v-if="showErrors && errors.rpm" class="field-error">{{ errors.rpm }}</span>
      </div>
    </div>
    <div v-if="show('brew.grinderWeights')" class="form-row">
      <div class="field">
        <label for="brew-bean-in">Beans in (g)</label>
        <input id="brew-bean-in" v-model="draft.beanIn" inputmode="decimal" placeholder="Before grinding" :aria-invalid="showErrors && !!errors.beanIn" />
        <UseWeightButton field="Beans in" :value="draft.beanIn" :round-to="0.1" @use="draft.beanIn = $event" />
        <span v-if="showErrors && errors.beanIn" class="field-error">{{ errors.beanIn }}</span>
      </div>
      <div class="field">
        <label for="brew-ground-out">Grounds out (g)</label>
        <input id="brew-ground-out" :value="draft.groundOut" inputmode="decimal" placeholder="Sets the dose" @input="setGroundOut(draft, ($event.target as HTMLInputElement).value)" :aria-invalid="showErrors && !!errors.groundOut" />
        <UseWeightButton field="Grounds out" :value="draft.groundOut" :round-to="0.1" @use="setGroundOut(draft, $event)" />
        <span v-if="showErrors && errors.groundOut" class="field-error">{{ errors.groundOut }}</span>
        <span v-else-if="retentionHint" class="hint">{{ retentionHint }}</span>
      </div>
    </div>
    <div v-if="(coldStyle && show('brew.steepTemp')) || dilutionShown" class="form-row">
      <div v-if="coldStyle && show('brew.steepTemp')" class="field">
        <label for="brew-steep-temp">Steeped in</label>
        <select id="brew-steep-temp" v-model="draft.steepTemp">
          <option value="">Not recorded</option>
          <option v-for="(label, key) in STEEP_TEMPS" :key="key" :value="key">{{ label }}</option>
        </select>
      </div>
      <div v-if="dilutionShown" class="field">
        <label for="brew-dilution">Served diluted 1 :</label>
        <div class="dilution">
          <input id="brew-dilution" v-model="draft.dilution" inputmode="decimal" placeholder="neat" :aria-invalid="showErrors && !!errors.dilution" />
          <select v-model="draft.dilutedWith" aria-label="Diluted with">
            <option value="">with…</option>
            <option v-for="(label, key) in DILUTION_WITH" :key="key" :value="key">{{ label }}</option>
          </select>
        </div>
        <span v-if="showErrors && errors.dilution" class="field-error">{{ errors.dilution }}</span>
        <span v-else-if="!coldStyle" class="hint">Brewed as a concentrate: parts added per part of it</span>
      </div>
    </div>
    <div v-if="show('brew.waterProfile')" class="field">
      <label for="brew-water-profile">Water profile</label>
      <select id="brew-water-profile" v-model="draft.waterProfileId">
        <option value="">{{ waterOptions.length ? 'None recorded' : 'None (no water profiles set up)' }}</option>
        <option v-for="w in waterOptions" :key="w.id" :value="w.id">{{ w.name }}{{ w.archivedAt ? ' (archived)' : '' }}</option>
      </select>
    </div>
    <fieldset v-if="toolOptions.length && show('brew.prepTools')" class="prep">
      <legend>Prep</legend>
      <div class="prep-list">
        <label v-for="t in toolOptions" :key="t.id" class="checkbox">
          <input v-model="draft.toolIds" type="checkbox" :value="t.id" />
          {{ t.name }}{{ t.archivedAt ? ' (archived)' : '' }}
        </label>
      </div>
    </fieldset>
    <fieldset v-if="problemOptions.length && show('brew.problems')" class="prep">
      <legend>Problems <span class="muted">(anything that went wrong)</span></legend>
      <div class="prep-list">
        <label v-for="p in problemOptions" :key="p.id" class="checkbox">
          <input v-model="draft.problemIds" type="checkbox" :value="p.id" />
          {{ p.name }}{{ p.archivedAt ? ' (archived)' : '' }}
        </label>
      </div>
    </fieldset>
    <BrewForWho v-if="guests && show('brew.forWho')" v-model="draft" :guests="guests" :error="showErrors ? errors.forWho : undefined" />
    <!-- A drink with ingredients is tasted twice: the brew on its own (if you
         tried it) and the finished drink, which milk and syrup change. -->
    <fieldset v-if="drinkTasting" class="tasting">
      <legend>The brew <span class="muted">(if you tasted it on its own)</span></legend>
      <RatingInput v-model="draft.rating" name="brew-rating" label="Brew rating" />
      <FlavorWheel v-if="show('brew.flavors')" v-model="draft.flavors" :saved="savedFlavors" label="Brew flavors" />
      <TasteAttributesInput v-if="showAttributes" v-model="draft.attributes" name="brew-taste" />
      <div class="field">
        <label for="brew-notes">Brew notes</label>
        <textarea id="brew-notes" v-model="draft.notes" rows="2" maxlength="5000" placeholder="e.g. Bright, a bit sharp" />
      </div>
    </fieldset>
    <fieldset v-if="drinkTasting" class="tasting">
      <legend>The drink</legend>
      <RatingInput v-model="draft.drinkRating" name="drink-rating" label="Drink rating" />
      <div class="field">
        <label for="brew-drink-notes">Drink notes</label>
        <textarea id="brew-drink-notes" v-model="draft.drinkNotes" rows="3" maxlength="5000" placeholder="e.g. Sweet, caramel, good balance with the milk" />
        <span v-if="aiAvailable" class="hint">The AI reads the brew's own notes as the clearest sign of extraction; drink notes help, knowing milk softens sourness and bitterness.</span>
      </div>
    </fieldset>
    <template v-else>
      <RatingInput v-model="draft.rating" />
      <FlavorWheel v-if="show('brew.flavors')" v-model="draft.flavors" :saved="savedFlavors" />
      <TasteAttributesInput v-if="showAttributes" v-model="draft.attributes" name="brew-taste" />
      <div class="field">
        <label for="brew-notes">Tasting notes</label>
        <textarea id="brew-notes" v-model="draft.notes" rows="3" maxlength="5000" placeholder="e.g. Sour, thin, drained fast" />
        <span v-if="aiAvailable" class="hint">The AI suggestion uses these, so describe what you taste.</span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.dilution {
  display: flex;
  gap: var(--space-2);
}
.dilution input {
  width: 5rem;
  min-width: 0;
}
.tasting {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.tasting > legend {
  font-weight: 600;
  padding: 0 var(--space-1);
}
textarea {
  width: 100%;
  min-width: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  font: inherit;
  font-size: max(1rem, 16px);
  resize: vertical;
}
.prep {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
.prep legend {
  font-weight: 600;
  padding: 0;
  margin-bottom: var(--space-1);
}
.prep-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
}
</style>
