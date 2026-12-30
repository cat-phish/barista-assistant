// The Dial style part of the grinder form (docs/api/grinders.md §3b, "Dial
// style"), and what a typed setting means on a dial with turns.
import type { Grinder } from '../api/types';
import { type Parsed, parseDecimal } from './format';
import { type Dial, type DialStyle, hasTurns, PLAIN_DIAL, readDial, type TurnsDial, writeDial } from './grindDial';

export const DIAL_STYLE_LABELS: Record<DialStyle, string> = { plain: 'Plain number', turns: 'Turns and clicks', numbers: 'Turns, numbers and clicks' };

export interface DialForm {
  dialStyle: DialStyle;
  clicksPerTurn: string;
  numbersPerTurn: string;
  clicksPerNumber: string;
  numbersBackwards: boolean;
}
export type DialFormErrors = Partial<Record<'clicksPerTurn' | 'numbersPerTurn' | 'clicksPerNumber', string>>;

export function dialForm(dial: Dial = PLAIN_DIAL): DialForm {
  const text = (n: number | null) => (n === null ? '' : String(n));
  return {
    dialStyle: dial.dialStyle,
    clicksPerTurn: text(dial.clicksPerTurn),
    numbersPerTurn: text(dial.numbersPerTurn),
    clicksPerNumber: text(dial.clicksPerNumber),
    numbersBackwards: dial.numbersBackwards,
  };
}

// The dial as typed, or null with what's wrong. Boxes the style doesn't show don't count.
export function parseDial(f: DialForm): { dial: Dial | null; errors: DialFormErrors } {
  const errors: DialFormErrors = {};
  const whole = (key: keyof DialFormErrors, min: number, max: number) => {
    const n = parseDecimal(f[key], { scale: 0, min, max });
    if (n.ok) return n.value;
    errors[key] = n.error;
    return null;
  };
  if (f.dialStyle === 'plain') return { dial: PLAIN_DIAL, errors };
  if (f.dialStyle === 'turns') {
    const clicksPerTurn = whole('clicksPerTurn', 2, 1000);
    return { dial: clicksPerTurn === null ? null : { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn }, errors };
  }
  const numbersPerTurn = whole('numbersPerTurn', 2, 100);
  const clicksPerNumber = whole('clicksPerNumber', 1, 100);
  if (numbersPerTurn === null || clicksPerNumber === null) return { dial: null, errors };
  return { dial: { dialStyle: 'numbers', clicksPerTurn: numbersPerTurn * clicksPerNumber, numbersPerTurn, clicksPerNumber, numbersBackwards: f.numbersBackwards }, errors };
}

// Whether a typed setting means the same on both. No grinder is a plain number.
export const sameDial = (a: Dial | null, b: Dial | null): boolean =>
  (Object.keys(PLAIN_DIAL) as Array<keyof Dial>).every((key) => (a ?? PLAIN_DIAL)[key] === (b ?? PLAIN_DIAL)[key]);

// A recipe form's starting point: the setting as the grinder's dial writes it.
export interface GrindRow {
  grinderId: string;
  grind: string;
}

// The text for a grind box when its grinder changes. A setting typed for one
// dial would be read as another on a different one, so it's put aside with its
// grinder, and comes back if that is picked again.
export function grindKeeper(dialOf: (grinderId: string) => Dial | null): (was: string, now: string, text: string) => string {
  const putAside = new Map<string, string>();
  return (was, now, text) => {
    if (sameDial(dialOf(now), dialOf(was))) return text;
    putAside.set(was, text);
    return putAside.get(now) ?? '';
  };
}

// A few settings from fine to coarse: the start of turn 1, and where its
// clicks run over into the next number (or turn).
export function dialExamples(dial: TurnsDial): string {
  const run = dial.dialStyle === 'numbers' ? dial.clicksPerNumber : dial.clicksPerTurn;
  const clicks = [...new Set([0, 1, run - 1, run, run + 1])].sort((a, b) => a - b);
  return clicks.map((n) => writeDial(dial, dial.clicksPerTurn + n)).join(', ');
}

// What a typed setting was read as, "2 turns, 4 clicks", or what's wrong with it.
export function dialReading(dial: TurnsDial, text: string): Parsed<string> {
  const read = readDial(dial, text);
  if (!read.ok) return read;
  const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  const parts = writeDial(dial, read.value).split('.').map(Number);
  const [turns = 0, second = 0, third = 0] = parts;
  return { ok: true, value: [count(turns, 'turn'), ...(dial.dialStyle === 'numbers' ? [`number ${second}`, count(third, 'click')] : [count(second, 'click')])].join(', ') };
}

// Switching between the two styles with turns, with the same clicks per turn,
// keeps a grinder's settings (GRIND-DIAL-19), so its saved ones are rewritten
// in the form's boxes: 1.03 left as it is would be read as number 3. On any
// other dial they stay as the saved dial wrote them. `shown` is the dial they
// are written in now; returns the new one.
export function restyleSaved(form: DialForm & { settingMin: string; settingMax: string; startingSetting: string; startRows: Array<{ setting: string }>; typicalRows: Array<{ from: string; to: string }> }, saved: Grinder, shown: Dial): Dial {
  if (!hasTurns(saved)) return shown;
  const { dial } = parseDial(form);
  const next = dial && hasTurns(dial) && dial.dialStyle !== saved.dialStyle && dial.clicksPerTurn === saved.clicksPerTurn ? dial : saved;
  const settings = [saved.settingMin, saved.settingMax, saved.startingSetting, ...(saved.startingPoints ?? []).map((p) => p.setting), ...(saved.typicalSettings ?? []).flatMap((t) => [t.from, t.to])].filter((n) => n !== null);
  const texts = new Map(settings.map((n) => [writeDial(shown, n), writeDial(next, n)]));
  const rewrite = (text: string) => texts.get(text) ?? text;
  form.settingMin = rewrite(form.settingMin);
  form.settingMax = rewrite(form.settingMax);
  form.startingSetting = rewrite(form.startingSetting);
  for (const row of form.startRows) row.setting = rewrite(row.setting);
  for (const row of form.typicalRows) Object.assign(row, { from: rewrite(row.from), to: rewrite(row.to) });
  return next;
}
