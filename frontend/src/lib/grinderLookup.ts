// What a grinder lookup found, as the form takes it (docs/api/grinders.md §3b,
// "lookup"): a result for each blank box, and what its Use button fills in.
import type { GrinderLookup, WebRange } from '../api/grinders';
import { DIAL_STYLE_LABELS, dialForm, parseDial } from './dialForm';
import { BURR_TYPES, type GrinderForm } from './equipment';
import { formatGrams, formatGrind } from './format';
import { type Dial, hasTurns, type PublishedSetting, publishedToSetting } from './grindDial';
import { startKey, startTarget } from './grinderStart';

export interface LookupOffer {
  key: string; // the box: a spec's name, or a typical setting's method and style
  label: string;
  text: string;
  url: string;
  missing: string | null; // why a range has no Use yet
  fill: Partial<GrinderForm> | null; // null for a range, which fills in `published`
  published: WebRange['published'] | null;
}
interface Ends {
  from: string;
  to: string;
}
// The ranges that were used, by box, with what was written in it.
export type UsedRanges = Map<string, Ends & { published: WebRange['published'] }>;

const RANGE = 'range';
const BLANK: Ends = { from: '', to: '' };
const isBlank = ({ from, to }: Ends) => !from.trim() && !to.trim();

// null: a typical setting without a row.
function readEnds(form: GrinderForm, key: string): Ends | null {
  if (key === RANGE) return { from: form.settingMin, to: form.settingMax };
  return form.typicalRows.find((r) => r.target === key) ?? null;
}
function writeEnds(form: GrinderForm, key: string, { from, to }: Ends): void {
  if (key === RANGE) Object.assign(form, { settingMin: from, settingMax: to });
  else Object.assign(form.typicalRows.find((r) => r.target === key) ?? {}, { from, to });
}

// A published range the way the form's dial writes it, or null when it can't.
function onDial(dial: Dial | null, published: WebRange['published']): Ends | null {
  if (!dial) return null;
  const from = publishedToSetting(dial, published.from);
  const to = publishedToSetting(dial, published.to);
  return from !== null && to !== null && from < to ? { from: formatGrind(from, dial), to: formatGrind(to, dial) } : null;
}

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
function publishedText({ turns, numbers, clicks, number }: PublishedSetting): string {
  return [turns !== null && count(turns, 'turn'), numbers !== null && `number ${numbers}`, clicks !== null && count(clicks, 'click'), number !== null && String(number)].filter(Boolean).join(', ');
}

function whatIsMissing(form: GrinderForm, dial: Dial | null, { from, to }: WebRange['published']): string {
  const has = (part: keyof PublishedSetting) => from[part] !== null || to[part] !== null;
  if (has('numbers') || form.dialStyle === 'numbers') {
    if (!dial || form.dialStyle !== 'numbers') return 'Set the numbers per turn and clicks per number first.';
  } else if (!dial || (has('turns') && !hasTurns(dial))) return 'Set the clicks per turn first.';
  return "Doesn't fit the dial on this page.";
}

// Only for blank boxes (GRINDER-DATA-5). The form's dial does the sums, not
// the saved one, so a range can be used as soon as the dial is filled in.
export function lookupOffers(form: GrinderForm, { specs, typical }: GrinderLookup): LookupOffer[] {
  const offers: LookupOffer[] = [];
  const { dial } = parseDial(form);
  const spec = (key: string, label: string, text: string, url: string, fill: Partial<GrinderForm>) => offers.push({ key, label, text, url, fill, missing: null, published: null });
  const range = (key: string, label: string, { published, url }: WebRange) => {
    if (!isBlank(readEnds(form, key) ?? BLANK)) return;
    const ends = onDial(dial, published);
    const text = ends ? `${ends.from}–${ends.to}` : `${publishedText(published.from)} – ${publishedText(published.to)}`;
    offers.push({ key, label, text, url, published, fill: null, missing: ends ? null : whatIsMissing(form, dial, published) });
  };

  if (specs.dial) {
    const { value, url } = specs.dial;
    // Plain number is the default, so it counts as blank; so does the found style with empty boxes.
    const boxes = value.dialStyle === 'numbers' ? form.numbersPerTurn + form.clicksPerNumber : form.clicksPerTurn;
    if (form.dialStyle === 'plain' || (form.dialStyle === value.dialStyle && !boxes.trim())) {
      const parts =
        value.dialStyle === 'numbers'
          ? `${value.numbersPerTurn} numbers per turn, ${count(value.clicksPerNumber ?? 0, 'click')} per number${value.numbersBackwards ? ', numbers run backwards' : ''}`
          : `${value.clicksPerTurn} clicks per turn`;
      spec('dial', 'Dial style', `${DIAL_STYLE_LABELS[value.dialStyle]}: ${parts}`, url, dialForm(value));
    }
  }
  if (specs.range) range(RANGE, 'Setting range', specs.range);
  if (specs.stepSize && form.dialStyle === 'plain' && !form.stepSize.trim()) {
    const text = formatGrams(specs.stepSize.value);
    spec('stepSize', 'Per step', text, specs.stepSize.url, { stepSize: text });
  }
  if (specs.burrType && !form.burrType) spec('burrType', 'Burrs', BURR_TYPES[specs.burrType.value], specs.burrType.url, { burrType: specs.burrType.value });
  if (specs.burrSizeMm && !form.burrSizeMm.trim()) {
    spec('burrSizeMm', 'Burr size', `${specs.burrSizeMm.value} mm`, specs.burrSizeMm.url, { burrSizeMm: String(specs.burrSizeMm.value) });
  }
  for (const t of typical) {
    const key = startKey(t.method, t.style);
    range(key, startTarget(key)?.label ?? key, t);
  }
  return offers;
}

export function useOffer(form: GrinderForm, { key, url, fill, published }: LookupOffer, used: UsedRanges): void {
  if (fill) Object.assign(form, fill);
  const ends = published && onDial(parseDial(form).dial, published);
  if (!ends) return;
  if (key !== RANGE) {
    const row = form.typicalRows.find((r) => r.target === key);
    if (row) row.url = url;
    else form.typicalRows.push({ target: key, ...BLANK, url });
  }
  writeEnds(form, key, ends);
  used.set(key, { ...ends, published });
}

// After the form's dial changed: a used range nobody touched since is written
// the new dial's way, or emptied (or removed, for a typical setting) while that
// can't be done. Else 22 clicks would be read as 22 turns.
export function followDial(form: GrinderForm, used: UsedRanges): void {
  const { dial } = parseDial(form);
  if (!dial) return;
  for (const [key, was] of used) {
    const now = readEnds(form, key);
    if (!now || now.from !== was.from || now.to !== was.to) continue;
    const ends = onDial(dial, was.published);
    if (!ends && key !== RANGE) {
      form.typicalRows = form.typicalRows.filter((r) => r.target !== key);
      used.delete(key);
      continue;
    }
    const next = ends ?? BLANK;
    writeEnds(form, key, next);
    used.set(key, { ...next, published: was.published });
  }
}
