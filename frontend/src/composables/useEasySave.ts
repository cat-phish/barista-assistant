// Easy mode's save (docs/specs/features/F-EASY-MODE.md, EASY-MODE-17 to 22, 47
// and 53): Finish saves the brew by itself, without the timer Done does, and Try
// again never saves it twice.
import { ref } from 'vue';
import { type BrewLogInput, brewLogsApi, type Reminder } from '../api/brews';
import { ApiError, errorMessage } from '../api/client';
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

// What PATCH doesn't take (docs/api/brew-logs.md §6, "The brew's window").
const POST_ONLY: readonly (keyof BrewLogInput)[] = ['steepMinHours', 'steepMaxHours', 'expectedFinishMinSec', 'expectedFinishMaxSec'];

// The brew being saved. A repeated save keeps the first values it was sent
// with (docs/api/brew-logs.md §6, "Saving once"), so a retry sends those
// again, then what has changed since.
interface Pending {
  ws: string;
  first: BrewLogInput;
  now: BrewLogInput;
  patched: Set<keyof BrewLogInput>; // sent in a PATCH that may have arrived
  editable: boolean; // the page it's saved from can change it between tries
}
function changedKeys({ first, now, patched }: Pending): (keyof BrewLogInput)[] {
  const all = Object.keys({ ...first, ...now }) as (keyof BrewLogInput)[];
  const keys = new Set(all.filter((k) => patched.has(k) || JSON.stringify(first[k] ?? null) !== JSON.stringify(now[k] ?? null)));
  if (keys.has('suggestionId') || keys.has('suggestionRoute')) keys.add('suggestionId').add('suggestionRoute'); // the API wants both
  return [...keys];
}

// reminder: what became of the one asked for with remindToRate.
export function useEasySave(onSaved: (log: BrewLog, input: BrewLogInput, reminder?: Reminder) => void) {
  let pending: Pending | null = null;
  let attempt = 0;
  const saving = ref(false);
  const error = ref('');

  // editable: calling it again after a failure sends the brew as it is now.
  function start(ws: string, input: BrewLogInput, editable = false): void {
    if (saving.value || (pending && !editable)) return;
    if (pending) pending.now = { ...input, id: pending.first.id, timestamp: pending.first.timestamp };
    else {
      const first = { ...input, id: newUuid(), timestamp: new Date().toISOString() };
      pending = { ws, first, now: first, patched: new Set(), editable };
    }
    void send();
  }
  // Stops, with null, once it no longer counts (live).
  async function deliver(brew: Pending, live: () => boolean): Promise<{ brewLog: BrewLog; reminder?: Reminder } | null> {
    const { ws, now } = brew;
    const created = await brewLogsApi.create(ws, brew.first);
    const { brewLog } = created;
    if (!live()) return null;
    const keys = changedKeys(brew);
    if (!keys.length) return created;
    if (keys.some((k) => POST_ONLY.includes(k))) {
      await brewLogsApi.remove(ws, brewLog.id).catch((err: unknown) => {
        if (!(err instanceof ApiError && err.status === 404)) throw err; // 404: gone already
      });
      if (!live()) return null;
      brew.first = now;
      brew.patched.clear();
      return brewLogsApi.create(ws, now);
    }
    for (const k of keys) brew.patched.add(k);
    return brewLogsApi.update(ws, brewLog.id, Object.fromEntries(keys.map((k) => [k, now[k] ?? null])));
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
    // Not abandoned, and no other try's answer came first. A late answer still
    // counts, unless the brew may have been changed since.
    const live = (): boolean => pending === brew && (!brew.editable || (mine === attempt && saving.value));
    saving.value = true;
    error.value = '';
    const timeout = setTimeout(() => failed("The server didn't answer. Check your connection and try again."), NO_ANSWER_MS);
    try {
      const done = await deliver(brew, live);
      if (!done || !live()) return;
      reset();
      onSaved(done.brewLog, brew.now, done.reminder);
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
