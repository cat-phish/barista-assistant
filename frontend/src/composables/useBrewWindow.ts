// The steep window or target finish of the brew being set up. BrewView owns
// it, because the timer, the save and Repeat use it as well as the setup card
// (BrewSetupBatch.vue).
import { computed, reactive, type Ref, ref, watch } from 'vue';
import type { BrewLogInput } from '../api/brews';
import type { Recipe } from '../api/types';
import { hoursText, isLongStyle, parseSteepWindow, steepWindowText } from '../lib/coldBrew';
import { formatTime } from '../lib/format';
import { shiftWindow } from '../lib/scale';
import { finishSpread, formatFinishWindow, parseFinishWindow } from '../lib/steps';

// shiftSec: what the batch's scaled step times gain or lose (docs/api/recipes.md §5).
export function useBrewWindow(recipe: Readonly<Ref<Recipe | null>>, shiftSec: Readonly<Ref<number>>) {
  // Long cold styles steep for hours and have no timer (lib/coldBrew.ts).
  const longStyle = computed(() => isLongStyle(recipe.value?.style?.brewsLike));

  // The window this brew aims for (docs/api/brew-logs.md §6): the recipe's,
  // which can be changed before it starts, and is saved with the brew. Long
  // styles steep for hours (the ready reminder comes at its start); every other
  // brew times against a target finish (espresso: the shot time). Both are set
  // on setup.
  const windowText = reactive({ steepFrom: '', steepTo: '', finishFrom: '', finishTo: '' });
  // The recipe's finish window for this batch: with stepTimeScaling it moves by
  // what the steps gain or lose. Followed until it's changed for this brew.
  const recipeFinish = computed(() => shiftWindow(recipe.value?.expectedFinishMinSec ?? null, recipe.value?.expectedFinishMaxSec ?? null, shiftSec.value));
  const finishEdited = ref(false);
  function setFinishText(min: number | null, max: number | null): void {
    windowText.finishFrom = min !== null ? formatTime(min) : '';
    windowText.finishTo = max !== null ? formatTime(max) : '';
  }
  watch(recipeFinish, (w) => {
    if (!finishEdited.value) setFinishText(w.min, w.max);
  });
  function resetWindow(r: Recipe | null = recipe.value): void {
    windowText.steepFrom = hoursText(r?.steepMinHours ?? null);
    windowText.steepTo = hoursText(r?.steepMaxHours ?? null);
    finishEdited.value = false;
    setFinishText(recipeFinish.value.min, recipeFinish.value.max);
  }
  const steepParsed = computed(() => parseSteepWindow(windowText.steepFrom, windowText.steepTo));
  const finishParsed = computed(() => parseFinishWindow(windowText.finishFrom, windowText.finishTo, finishSpread(recipe.value?.brewer.kind)));
  const windowError = computed(() => ({ steep: steepParsed.value.ok ? '' : steepParsed.value.error, finish: finishParsed.value.ok ? '' : finishParsed.value.error }));
  const steepRange = computed(() => (steepParsed.value.ok ? steepParsed.value.value : null));
  const finishRange = computed(() => (finishParsed.value.ok ? finishParsed.value.value : null));
  const steepWindow = computed(() => steepWindowText(steepRange.value?.min ?? null, steepRange.value?.max ?? null));
  // "The recipe's: 12–18 h", while it's been changed.
  const recipeSteepNote = computed(() => {
    const r = recipe.value;
    const changed = (steepRange.value?.min ?? null) !== (r?.steepMinHours ?? null) || (steepRange.value?.max ?? null) !== (r?.steepMaxHours ?? null);
    return changed ? steepWindowText(r?.steepMinHours ?? null, r?.steepMaxHours ?? null) || 'none' : '';
  });
  // "The recipe's: 3:00–3:30", while it's been changed ("for this batch" when scaled).
  const recipeFinishNote = computed(() => {
    const r = recipeFinish.value;
    const changed = (finishRange.value?.min ?? null) !== r.min || (finishRange.value?.max ?? null) !== r.max;
    return changed ? (formatFinishWindow(r.min, r.max) ?? 'none') : '';
  });
  // The timer's target: this brew's (the recipe's for the batch unless changed).
  const timerFinish = computed(() => finishRange.value ?? { min: null, max: null });
  // What's saved with the brew: the steep window for a long style, else the
  // finish window the timer used.
  function windowValues(): Pick<BrewLogInput, 'steepMinHours' | 'steepMaxHours' | 'expectedFinishMinSec' | 'expectedFinishMaxSec'> {
    if (longStyle.value) return { steepMinHours: steepRange.value?.min ?? null, steepMaxHours: steepRange.value?.max ?? null };
    return { expectedFinishMinSec: timerFinish.value.min, expectedFinishMaxSec: timerFinish.value.max };
  }

  return {
    shiftSec, longStyle, windowText, finishEdited, windowError, steepWindow, recipeSteepNote, recipeFinishNote, timerFinish,
    setFinishText, resetWindow, windowValues,
  };
}
