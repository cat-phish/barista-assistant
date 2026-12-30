// Reads and writes grind settings the way a grinder's dial does
// (docs/specs/features/F-GRIND-DIAL.md, docs/adr/001-grind-settings-as-total-clicks.md).
// On a dial with turns the stored setting is the total clicks from zero.
// No imports: the frontend uses this file as source (frontend/src/lib/grindDial.ts).
export const DIAL_STYLES = ["plain", "turns", "numbers"] as const;
export type DialStyle = (typeof DIAL_STYLES)[number];

// The grinder's dial fields (docs/api/grinders.md §3b).
export interface Dial {
  dialStyle: DialStyle;
  clicksPerTurn: number | null;
  numbersPerTurn: number | null;
  clicksPerNumber: number | null;
  numbersBackwards: boolean;
}
// A dial that passed dialError and counts in turns.
export type TurnsDial = Dial & { clicksPerTurn: number } & ({ dialStyle: "turns" } | { dialStyle: "numbers"; numbersPerTurn: number; clicksPerNumber: number });

export const PLAIN_DIAL: Dial = { dialStyle: "plain", clicksPerTurn: null, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false };
export const MAX_CLICKS = 9999;

export const hasTurns = (dial: Dial): dial is TurnsDial => dial.dialStyle !== "plain";

// A setting from before the dial counted in turns that couldn't be read
// (GRIND-DIAL-24). Shown as it is, and used for nothing.
export const isOldSetting = (dial: Pick<Dial, "dialStyle">, setting: number): boolean => dial.dialStyle !== "plain" && !Number.isInteger(setting);

// What's wrong with a dial's fields, starting with the field's name, or null.
export function dialError(dial: Dial): string | null {
  const { dialStyle, clicksPerTurn, numbersPerTurn, clicksPerNumber } = dial;
  const outside = (n: number | null, min: number, max: number) => n === null || !Number.isInteger(n) || n < min || n > max;
  if (dialStyle !== "numbers") {
    if (numbersPerTurn !== null) return "numbersPerTurn: only for turns, numbers and clicks";
    if (clicksPerNumber !== null) return "clicksPerNumber: only for turns, numbers and clicks";
    if (dial.numbersBackwards) return "numbersBackwards: only for turns, numbers and clicks";
    if (dialStyle === "plain") return clicksPerTurn === null ? null : "clicksPerTurn: only for a dial with turns";
    return outside(clicksPerTurn, 2, 1000) ? "clicksPerTurn: must be a whole number from 2 to 1000" : null;
  }
  if (outside(numbersPerTurn, 2, 100)) return "numbersPerTurn: must be a whole number from 2 to 100";
  if (outside(clicksPerNumber, 1, 100)) return "clicksPerNumber: must be a whole number from 1 to 100";
  return clicksPerTurn === numbersPerTurn! * clicksPerNumber! ? null : "clicksPerTurn: must be numbersPerTurn × clicksPerNumber";
}

// The number on the dial <-> how many numbers past the start of the turn it
// is. Backwards, 0 still starts the turn: 0, 9, 8, … 1.
const flip = (dial: TurnsDial & { dialStyle: "numbers" }, n: number) => (dial.numbersBackwards && n > 0 ? dial.numbersPerTurn - n : n);

// "2.42" or "1,9,1" -> total clicks. Parts left off at the end are 0.
export function readDial(dial: TurnsDial, text: string): { ok: true; value: number } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  const parts = text.trim().split(/[.,]/);
  const shape = dial.dialStyle === "turns" ? "turns.clicks" : "turns.number.clicks";
  if (parts.length > shape.split(".").length) return fail(`Too many parts: write it as ${shape}`);
  // Only the last part may be empty, as in "2." while typing.
  if (!parts.every((p, i) => /^\d+$/.test(p) || (p === "" && i > 0 && i === parts.length - 1))) return fail(`Write it as ${shape}`);
  const [turns = 0, second = 0, third = 0] = parts.map(Number);

  let value = turns * dial.clicksPerTurn;
  if (dial.dialStyle === "turns") {
    if (second >= dial.clicksPerTurn) return fail(`Clicks go from 0 to ${dial.clicksPerTurn - 1}`);
    value += second;
  } else {
    if (second >= dial.numbersPerTurn) return fail(`Numbers go from 0 to ${dial.numbersPerTurn - 1}`);
    if (third >= dial.clicksPerNumber) return fail(`Clicks go from 0 to ${dial.clicksPerNumber - 1}`);
    value += flip(dial, second) * dial.clicksPerNumber + third;
  }
  return value > MAX_CLICKS ? fail(`At most ${MAX_CLICKS} clicks from zero`) : { ok: true, value };
}

// A stored setting as the dial writes it, all parts shown. An old setting
// that isn't whole clicks (GRIND-DIAL-24) comes back as the plain number.
export function writeDial(dial: Dial, setting: number): string {
  if (!hasTurns(dial) || !Number.isInteger(setting)) return String(setting);
  const turns = Math.floor(setting / dial.clicksPerTurn);
  const rest = setting % dial.clicksPerTurn;
  // Padded: 1 turn and 3 clicks of 30 is 1.03, as 1.3 looks like 1.30.
  if (dial.dialStyle === "turns") return `${turns}.${String(rest).padStart(String(dial.clicksPerTurn - 1).length, "0")}`;
  return `${turns}.${flip(dial, Math.floor(rest / dial.clicksPerNumber))}.${rest % dial.clicksPerNumber}`;
}

// A setting as a web page gives it: turns, numbers and clicks counted from
// zero, clicks alone for a total, or the number on a plain dial.
export interface PublishedSetting {
  turns: number | null;
  numbers: number | null;
  clicks: number | null;
  number: number | null;
}

// A published setting as this dial stores it, or null when it can't be: often
// for want of the clicks per turn (GRINDER-DATA-9, 10). Pages count the numbers
// forwards, so numbersBackwards doesn't matter: 2.3 on a 1Zpresso JX is 69 clicks.
export function publishedToSetting(dial: Dial, { turns, numbers, clicks, number }: PublishedSetting): number | null {
  if (!turns && numbers === null) {
    const total = hasTurns(dial) ? clicks : (number ?? clicks);
    return total ?? (turns === 0 ? 0 : null);
  }
  if (!hasTurns(dial) || turns === null) return null;
  if (numbers !== null && (dial.dialStyle !== "numbers" || numbers >= dial.numbersPerTurn)) return null;
  const perNumber = dial.dialStyle === "numbers" && numbers !== null ? dial.clicksPerNumber : 0;
  if ((clicks ?? 0) >= (perNumber || dial.clicksPerTurn)) return null;
  // Rounded, as a page may say 1.5 turns.
  const total = Math.round(turns * dial.clicksPerTurn + (numbers ?? 0) * perNumber + (clicks ?? 0));
  return total > MAX_CLICKS ? null : total;
}

// A setting in an AI chat reply, as the AI is told to write it:
// [[grind 34 | 1Zpresso JX]] (docs/api/chat.md §12, "Grind settings").
const FORM = /\[\[[ \t]*grind\b((?:(?!\[\[).)*?)\]\](?!\])/gi;
// A bracket short, or never closed: then only its start is taken, and the
// text after it stays. One "[" needs the number and the |, or it's a link.
const BROKEN_FORM = /(?:\[\[[ \t]*grind\b|\[[ \t]*grind(?=[ \t]+\d[\d.,]*[ \t]*\\?\|))(?:([^[\]\n]*)\]{1,2}|([ \t:]*[\d.,]*)(?:[ \t]*\\?\|)?)/gi;
// The start of one at the end of a text that's still being written.
const FORM_START = /(?:\[(?:\[[ \t]*)?(?:g(?:r(?:i(?:nd?)?)?)?)?|\[\[[ \t]*grind\b[^\]\n]*\]?|\[[ \t]*grind[ \t]+(?:\d[^\]\n]*\]?)?)$/i;
export const UNREADABLE_SETTING = "(unreadable setting)";

function formShown(body: string, dialOf: (grinder: string) => Dial | undefined): string {
  const [left = "", ...name] = body.split(/\\?\|/);
  const dial = name.length ? dialOf(name.join("|").trim()) : undefined;
  const setting = left.trim();
  if (dial && !hasTurns(dial) && /^\d+([.,]\d+)?$/.test(setting)) return setting;
  // Whole clicks only: 2.42 is the AI writing the dial's style itself, and
  // "34-36" isn't one setting.
  const clicks = /^:?\s*(\d+)[.,]?(?![\d.,]|\s*(?:[-–—~/+]|to\b|or\b))/i.exec(setting)?.[1];
  if (!clicks) return UNREADABLE_SETTING;
  const total = Number(clicks);
  const inClicks = `${total} ${total === 1 ? "click" : "clicks"}`;
  return dial && hasTurns(dial) && setting === clicks && total <= MAX_CLICKS ? `${writeDial(dial, total)} (${inClicks})` : inClicks;
}

// A reply with each form written out: "1.9.1 (34 clicks)", the number alone
// on a plain dial, "34 clicks" when the form is broken or dialOf doesn't know
// the grinder (GRIND-DIAL-35, 36).
export function writeGrindForms(text: string, dialOf: (grinder: string) => Dial | undefined = () => undefined): string {
  return text
    .replace(FORM, (_, body: string) => formShown(body, dialOf))
    .replace(BROKEN_FORM, (whole: string, closed: string | undefined, open: string | undefined, at: number) => {
      // A number the text ends on may have been cut short.
      const cut = closed === undefined && at + whole.length === text.length && /\d$/.test(whole);
      return formShown(cut ? "" : (closed ?? open ?? ""), () => undefined);
    });
}
// Without a form the text ends in the middle of.
export const withoutFormStart = (text: string): string => text.replace(FORM_START, "");
