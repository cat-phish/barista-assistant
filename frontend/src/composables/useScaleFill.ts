// The scale's final weight, filled in on the log form at Finish & Save
// (docs/specs/features/F-BT-SCALE.md, BT-SCALE-25 to 28).
import { computed, ref } from 'vue';
import type { MethodKind } from '../api/types';
import { type BrewDraft, setVessel } from '../lib/brewDraft';
import { formatGrams } from '../lib/format';

export type ScaleFilled = 'water' | 'yieldGrams';

export function useScaleFill(draft: BrewDraft) {
  // before: what the fill replaced, put back for the next brew.
  const filled = ref<{ field: ScaleFilled; text: string; before: Partial<BrewDraft> } | null>(null);

  function fill(grams: number | null, kind: MethodKind | null): void {
    filled.value = null;
    if (grams === null || (kind !== 'filter' && kind !== 'espresso')) return;
    const text = formatGrams(grams);
    if (kind === 'filter') {
      filled.value = { field: 'water', text, before: { water: draft.water } };
      draft.water = text;
    } else {
      filled.value = { field: 'yieldGrams', text, before: { yieldGrams: draft.yieldGrams, vesselId: draft.vesselId, vesselGrams: draft.vesselGrams } };
      draft.yieldGrams = text;
      setVessel(draft, null); // the cup was tared on the scale
    }
  }
  // The field to mark "From scale", until its value is changed by hand.
  const fromScale = computed(() => (filled.value && draft[filled.value.field] === filled.value.text ? filled.value.field : null));
  // For the next brew, which starts from the plan and not from this one's weight.
  function undo(): void {
    Object.assign(draft, filled.value?.before);
    filled.value = null;
  }
  return { fill, fromScale, undo };
}
