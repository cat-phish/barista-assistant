// The batch being set up (dose, water, ice, ratio, yield, or an espresso's
// shot) and what it fills in on the draft. BrewView owns it, because the
// timer, the save, Repeat and suggestions use it as well as the setup card
// (BrewSetupBatch.vue).
import { computed, type Ref, ref, watch } from 'vue';
import { brewLogsApi } from '../api/brews';
import type { Bean, Brewer, Recipe } from '../api/types';
import { type BrewDraft, setGroundOut } from '../lib/brewDraft';
import { loadBrewerMeasured, toMeasured } from '../lib/brewerRetention';
import { amount, formatGrams, num } from '../lib/format';
import {
  brewerRetention,
  brewRetention,
  estimateYield,
  linkRatio,
  type MeasuredBrew,
  ratioText as formatRatio,
  ratioWater,
  type ScaleField,
  scaleBatch,
  scaleShot,
  waterShare,
  yieldMismatch,
} from '../lib/scale';
import { heldForRatio } from '../lib/suggest';
import { useWorkspaceStore } from '../stores/workspace';
import { usePreferences } from './usePreferences';

export function useBrewBatch({ recipe, bean, brewers, espresso, draft }: {
  recipe: Readonly<Ref<Recipe | null>>;
  bean: Readonly<Ref<Bean | null>>;
  brewers: Readonly<Ref<Brewer[]>>;
  espresso: Readonly<Ref<boolean>>;
  draft: BrewDraft;
}) {
  const workspaces = useWorkspaceStore();
  const { recipeRoastLevel } = usePreferences();
  // The recipe as a filter recipe (it has water), for batch scaling.
  const filterRecipe = computed(() => {
    const r = recipe.value;
    return r && r.targetWaterGrams !== null
      ? { targetDoseGrams: r.targetDoseGrams, targetWaterGrams: r.targetWaterGrams, targetIceGrams: r.targetIceGrams, expectedYieldGrams: r.expectedYieldGrams }
      : null;
  });
  // ...or as an espresso recipe (it has a target shot weight).
  const shotRecipe = computed(() => {
    const r = recipe.value;
    return r && espresso.value && r.expectedYieldGrams !== null
      ? { targetDoseGrams: r.targetDoseGrams, expectedYieldGrams: r.expectedYieldGrams }
      : null;
  });

  // Batch size (docs/features.md): the ratio defaults to the recipe's.
  // - Filter: typing the dose or the water keeps the other and changes the
  //   ratio; typing the ratio changes the water (the dose stays); a yield
  //   (g or fl oz) sets both at the ratio.
  // - Espresso: the dose moves the shot weight at the ratio; the shot weight
  //   changes the ratio (the dose stays); the ratio moves the shot weight.
  // Whatever was typed last is held. Pour targets scale with the water.
  // - Flash chilled (docs/api/recipes.md §5): the ratio counts the ice, which
  //   keeps its share of the water + ice as the batch scales.
  const lead = ref<{ field: ScaleField; text: string }>({ field: 'dose', text: '' });
  // null = the recipe's ratio. value is exact; text is what the box shows.
  const ratio = ref<{ text: string; value: number } | null>(null);
  // The hot water's share of water + ice (lib/scale.ts waterShare); null = the recipe's.
  const share = ref<number | null>(null);
  function resetBatch(): void {
    lead.value = { field: 'dose', text: recipe.value ? formatGrams(recipe.value.targetDoseGrams) : '' };
    ratio.value = null;
    share.value = null;
  }
  const shareNow = computed(() => share.value ?? (filterRecipe.value ? waterShare(filterRecipe.value.targetWaterGrams, filterRecipe.value.targetIceGrams) : 1));
  // Water or ice typed in the log form below (not by the batch): the batch
  // keeps that split from then on, so the typed ice isn't thrown away. Ice
  // emptied there means none this time.
  function adoptTypedSplit(): void {
    const b = batch.value;
    const water = num(draft.water);
    const ice = num(draft.ice);
    if (!b || water === null || !(water > 0)) return;
    if (water !== b.water || ice !== b.ice) share.value = waterShare(water, ice);
  }
  function setLeadText(field: ScaleField, text: string): void {
    // The amount held is the last valid one (draft follows the batch/shot).
    // Filter ratios are water + ice per gram: the ice follows the water.
    if (!espresso.value) adoptTypedSplit();
    const water = num(draft.water);
    const linked =
      !espresso.value && field === 'dose'
        ? linkRatio('dose', amount(text), water === null ? null : ratioWater(water, num(draft.ice)))
        : !espresso.value && field === 'water'
          ? linkRatio('water', amount(text) / shareNow.value, num(draft.dose))
          : espresso.value && field === 'yield'
          ? linkRatio('yield', amount(text), num(draft.dose))
          : null;
    if (linked !== null) ratio.value = { text: formatRatio(linked), value: linked };
    lead.value = { field, text };
  }
  // Weighed on setup or in a prep step: the grounds out fill in the batch's dose (as a
  // typed dose: the water stays and the ratio changes). Without a recipe
  // there's no batch, so the dose is set directly.
  function setupGroundOut(text: string): void {
    setGroundOut(draft, text, filterRecipe.value || shotRecipe.value ? (dose) => setLeadText('dose', dose) : undefined);
  }

  // Your measured yields for this bean + recipe give the best retention figure.
  const measured = ref<MeasuredBrew[]>([]);
  let measuredRequest = 0;
  async function loadMeasured(): Promise<void> {
    const ws = workspaces.current?.id;
    const beanId = bean.value?.id;
    const recipeId = recipe.value?.id;
    const request = ++measuredRequest; // ignore answers to superseded choices
    let list: MeasuredBrew[] = [];
    if (ws && beanId && recipeId) {
      try {
        const { brewLogs } = await brewLogsApi.list(ws, { beanId, limit: 50 });
        list = toMeasured(brewLogs.filter((l) => l.recipe?.id === recipeId)).slice(0, 10);
      } catch {
        list = []; // the estimate falls back to roast level
      }
    }
    if (request === measuredRequest) measured.value = list;
  }
  watch([() => bean.value?.id, () => recipe.value?.id], () => void loadMeasured());

  // Then the brewer's own figure (docs/api/brewers.md §3): typed, or learned
  // from its measured brews with any bean or recipe.
  const retentionBrewer = computed(() => (filterRecipe.value ? (brewers.value.find((b) => b.id === recipe.value?.brewer.id) ?? null) : null));
  const brewerMeasured = ref<MeasuredBrew[]>([]);
  let brewerRequest = 0;
  watch(
    () => retentionBrewer.value?.id ?? null,
    async (id) => {
      const ws = workspaces.current?.id;
      const request = ++brewerRequest;
      const list = ws && id ? await loadBrewerMeasured(ws, id) : [];
      if (request === brewerRequest) brewerMeasured.value = list;
    },
    { immediate: true },
  );
  const brewerInput = computed(() => (retentionBrewer.value ? { typed: retentionBrewer.value.groundsRetention, measured: brewerMeasured.value } : null));

  // The recipe's yield is the estimate, but the brewer's brews point well away
  // from it (a pressed OXO keeps far less than the roast default the recipe was
  // estimated with): suggest updating the recipe, with its numbers as written.
  const recipeYieldHint = computed(() => {
    const r = filterRecipe.value;
    const id = recipe.value?.id;
    const b = brewerRetention(brewerInput.value);
    if (retention.value.source.kind !== 'recipe' || !r || !id || r.expectedYieldGrams === null || !b) return null;
    const brewerYield = estimateYield(r.targetDoseGrams, ratioWater(r.targetWaterGrams, r.targetIceGrams), b.retention);
    if (!yieldMismatch(r.expectedYieldGrams, brewerYield)) return null;
    return { more: brewerYield > r.expectedYieldGrams, brewerYield, recipeYield: r.expectedYieldGrams, recipeId: id };
  });

  const retention = computed(() =>
    brewRetention({ roastLevel: bean.value?.roastLevel ?? null, recipeRoastLevel: recipeRoastLevel.value, recipe: filterRecipe.value, measured: measured.value, brewer: brewerInput.value }),
  );
  const customRatio = computed(() => ratio.value?.value);
  const batch = computed(() => {
    if (!filterRecipe.value) return null;
    return scaleBatch(filterRecipe.value, { field: lead.value.field, value: amount(lead.value.text) }, retention.value.retention, customRatio.value, share.value ?? undefined);
  });
  const shot = computed(() => {
    const field = lead.value.field;
    if (!shotRecipe.value || (field !== 'dose' && field !== 'yield')) return null;
    return scaleShot(shotRecipe.value, { field, value: amount(lead.value.text) }, customRatio.value);
  });
  // Only when the amounts change: a new yield estimate (the measured retention
  // loading) mustn't put back water or ice typed over in the log form.
  watch(
    () => (batch.value ? `${batch.value.dose}|${batch.value.water}|${batch.value.ice}` : null),
    () => {
      const b = batch.value;
      if (!b) return;
      draft.dose = formatGrams(b.dose);
      draft.water = formatGrams(b.water);
      draft.ice = b.ice === null ? '' : formatGrams(b.ice);
    },
  );
  watch(shot, (s) => {
    if (s) draft.dose = formatGrams(s.dose);
  });
  const scaled = computed(() => {
    const r = recipe.value;
    if (!r) return false;
    if (espresso.value) {
      const s = shot.value;
      return !!s && (Math.abs(s.dose - r.targetDoseGrams) > 1e-9 || Math.abs(s.yield - (r.expectedYieldGrams ?? 0)) > 1e-9);
    }
    const b = batch.value;
    return !!b && (Math.abs(b.factor - 1) > 1e-9 || Math.abs(b.dose - r.targetDoseGrams) > 1e-9);
  });

  // A suggested ratio moves the batch around what's held (heldForRatio).
  function applyRatio(r: number): string {
    if (shotRecipe.value || filterRecipe.value) {
      const held = heldForRatio({ espresso: !!shotRecipe.value, scaled: scaled.value, lead: lead.value.field });
      // The amount held now, from the batch as it stands (only dose or water switch).
      const now = held === 'dose' ? (shot.value ?? batch.value)?.dose : held === 'water' ? batch.value?.water : undefined;
      if (held !== lead.value.field && now !== undefined) lead.value = { field: held, text: formatGrams(now) };
    } else {
      // No recipe, so no batch: the water stays if there is one, else the dose.
      const water = num(draft.water);
      const dose = num(draft.dose);
      const ice = num(draft.ice) ?? 0;
      if (water !== null && water > 0) {
        draft.dose = formatGrams(Math.round(((water + ice) / r) * 10) / 10);
        return `${formatGrams(water)} g of water`;
      }
      if (dose !== null && dose > 0) {
        draft.water = formatGrams(Math.max(Math.round(dose * r - ice), 0));
        return `${formatGrams(dose)} g dose`;
      }
      return '';
    }
    ratio.value = { text: formatRatio(r), value: r };
    return heldText();
  }
  function heldText(): string {
    const { field, text } = lead.value;
    if (field === 'dose') return `${text} g dose`;
    if (field === 'water') return `${text} g of water`;
    if (field === 'yield') return `${text} g cup`;
    return field === 'yieldOz' ? `${text} fl oz cup` : `${text} ml cup`;
  }

  return {
    lead, ratio, share, filterRecipe, shotRecipe, batch, shot, scaled, retention, retentionBrewer, recipeYieldHint,
    resetBatch, adoptTypedSplit, setLeadText, applyRatio, setupGroundOut,
  };
}
