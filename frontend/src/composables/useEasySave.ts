// Easy mode's save (docs/specs/features/F-EASY-MODE.md, EASY-MODE-17 to 22 and
// 53): Finish saves the brew by itself, and Try again never saves it twice.
import { ref } from 'vue';
import { type BrewLogInput, brewLogsApi } from '../api/brews';
import { errorMessage } from '../api/client';
import type { BrewLog, MethodKind, TemperatureUnit } from '../api/types';
import { type BrewDraft, type DraftGrinder, forWhoError, noAttributes, parseBrewDraft } from '../lib/brewDraft';
import { formatGrams } from '../lib/format';
import { newUuid } from '../lib/insightCharts';

export const NO_ANSWER_MS = 15_000;

// The values a brew is saved without when they're mistyped, as setup names them.
const DROPPABLE = { temp: 'Water temp', grind: 'Grind setting', rpm: 'Speed (RPM)', beanIn: 'Beans in', groundOut: 'Grounds out' } as const;
export interface UnsavedValue {
  label: string;
  typed: string;
  error: string;
}

// The brew as setup and the timer know it. The draft can still hold what an
// earlier brew's log form was told; none of that is this brew's.
export function parseEasyBrew(
  draft: BrewDraft,
  o: {
    kind: MethodKind | null;
    shotGrams: number | null; // the planned shot
    fromScale: boolean; // draft.yieldGrams is the shot as the scale weighed it
    repeated: boolean; // who it's for comes from the brew repeated
    waterProfileId: string;
    tempUnit: TemperatureUnit;
    grinder: DraftGrinder;
  },
) {
  const target = o.kind === 'espresso' && o.shotGrams !== null ? formatGrams(o.shotGrams) : '';
  const d: BrewDraft = {
    ...draft,
    yieldGrams: o.fromScale ? draft.yieldGrams : target,
    vesselId: '',
    vesselGrams: null,
    waterProfileId: o.waterProfileId,
    tds: '',
    jarWater: '',
    problemIds: [],
    flavors: [],
    attributes: noAttributes(),
    rating: null,
    notes: '',
    drinkRating: null,
    drinkNotes: '',
    forGuests: o.repeated && draft.forGuests,
  };
  if (forWhoError(d)) d.forMe = true; // the guests it was for are archived
  const parse = () => parseBrewDraft(d, o.kind, false, o.tempUnit, o.grinder);
  const { errors } = parse();
  const unsaved: UnsavedValue[] = [];
  for (const key of Object.keys(DROPPABLE) as (keyof typeof DROPPABLE)[]) {
    const error = errors[key];
    if (!error) continue;
    unsaved.push({ label: DROPPABLE[key], typed: d[key].trim(), error });
    d[key] = '';
  }
  const { values, firstDropSec } = parse();
  return { values, firstDropSec, unsaved };
}

export function useEasySave(onSaved: (log: BrewLog, input: BrewLogInput) => void) {
  // The brew being saved, as first sent: a retry sends the same, so the server
  // knows it by its id (docs/api/brew-logs.md §6, "Saving once").
  let pending: { ws: string; input: BrewLogInput } | null = null;
  let attempt = 0;
  const saving = ref(false);
  const error = ref('');

  function start(ws: string, input: BrewLogInput): void {
    if (pending) return;
    pending = { ws, input: { ...input, id: newUuid(), timestamp: new Date().toISOString() } };
    void send();
  }
  async function send(): Promise<void> {
    const brew = pending;
    if (!brew) return;
    const mine = ++attempt;
    const failed = (message: string): void => {
      if (mine !== attempt) return;
      saving.value = false;
      error.value = message;
    };
    saving.value = true;
    error.value = '';
    const timeout = setTimeout(() => failed("The server didn't answer. Check your connection and try again."), NO_ANSWER_MS);
    try {
      const { brewLog } = await brewLogsApi.create(brew.ws, brew.input);
      if (pending !== brew) return; // abandoned, or another try's answer came first
      reset();
      onSaved(brewLog, brew.input);
    } catch (err) {
      failed(errorMessage(err));
    } finally {
      clearTimeout(timeout);
    }
  }
  function reset(): void {
    pending = null;
    attempt++; // what's still on its way no longer counts
    saving.value = false;
    error.value = '';
  }
  return { saving, error, start, retry: () => void send(), reset };
}
