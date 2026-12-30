// Changing the dial of a grinder with saved settings (docs/api/grinders.md
// §3b, "Changing the dial"): each is read as the old dial wrote it, or kept
// as total clicks. The preview and the change work it out the same way.
import { z } from "zod";
import { hasTurns, readDial, writeDial, type Dial } from "@barista/shared/grindDial";
import type { Grinder } from "@barista/shared/schema";
import { changesSettings } from "./grindDial.js";
import { aiSettings, heldSettings, mayRewrite, rewriteAi, rewriteHeld, type HeldSetting, type Tx } from "./grinderRewrite.js";

export const choiceFields = {
  oldSettings: z.enum(["read", "totals"]),
  oneDecimal: z.enum(["tens", "units"]).optional(), // what an old "2.4" means: 40 (default) or 4
};
export interface DialChoice {
  oldSettings: "read" | "totals";
  oneDecimal?: "tens" | "units";
}

// blocks: the change is refused until it's fixed; else it's left alone as an old setting.
export type UnreadableSetting = HeldSetting & { blocks: boolean };
export interface DialPreview {
  counts: { brews: number; recipes: number; startingPoints: number; experiments: number };
  examples: Array<{ before: number; after: number }>; // stored numbers
  unreadable: UnreadableSetting[];
  emptied: number; // settings on AI suggestions and chat cards that would block, but nobody can edit
  oneDecimal: { setting: number; tens: number | null; units: number | null } | null; // ask what it means
  mayApply: boolean;
}
type Person = Parameters<typeof mayRewrite>[2];

const MAX_EXAMPLES = 5;

export function choiceError(from: Dial, to: Dial, { oldSettings }: DialChoice): string | null {
  return oldSettings === "read" && !hasTurns(to) && changesSettings(from, to) ? "oldSettings: a plain number dial can only keep the total clicks" : null;
}

// "2.4" and "2.40" were stored as the same number. It matters on a dial whose
// second part goes past 10 (GRIND-DIAL-33).
const hasTwoReadings = (to: Dial, setting: number) => (to.numbersPerTurn ?? to.clicksPerTurn ?? 0) > 10 && /^\d+\.\d$/.test(String(setting));

// A stored setting on the new dial; null when it can't be read there.
function convert(from: Dial, to: Dial, choice: DialChoice, setting: number): number | null {
  if (choice.oldSettings === "totals" || !hasTurns(to) || !changesSettings(from, to)) {
    return Number.isInteger(setting) || !(hasTurns(from) || hasTurns(to)) ? setting : null;
  }
  const tens = choice.oneDecimal !== "units" && hasTwoReadings(to, setting);
  const result = readDial(to, writeDial(from, setting) + (tens ? "0" : ""));
  return result.ok ? result.value : null;
}

async function plan(tx: Tx, grinder: Grinder, to: Dial, choice: DialChoice, held: HeldSetting[]) {
  const read = (setting: number) => convert(grinder, to, choice, setting);
  // Left alone, 2.75 is still seen to be an old setting. A whole number would
  // look like a normal one on the new dial (GRIND-DIAL-24, 39).
  const blocks = (setting: number) => read(setting) === null && Number.isInteger(setting);
  const ai = await aiSettings(tx, grinder);
  const unreadable = held.flatMap((h): UnreadableSetting[] => (read(h.setting) === null ? [{ ...h, blocks: blocks(h.setting) }] : []));
  return { read, blocks, ai, unreadable };
}

export async function previewDial(tx: Tx, grinder: Grinder, to: Dial, choice: DialChoice, who: Person): Promise<DialPreview> {
  const held = await heldSettings(tx, grinder);
  const { read, blocks, ai, unreadable } = await plan(tx, grinder, to, choice, held);
  const count = (...kinds: Array<HeldSetting["kind"]>) => held.filter((h) => kinds.includes(h.kind)).length;
  const settings = [...new Set(held.map((h) => h.setting))];

  const reading = (oneDecimal: "tens" | "units", setting: number) => convert(grinder, to, { ...choice, oneDecimal }, setting);
  const unclear = choice.oldSettings === "read" && changesSettings(grinder, to) ? settings.filter((s) => hasTwoReadings(to, s)) : [];
  const asked = unclear.find((s) => reading("tens", s) !== null && reading("units", s) !== null) ?? unclear[0];
  return {
    counts: { brews: count("brew"), recipes: count("recipe"), startingPoints: count("startingSetting", "startingPoint"), experiments: count("experiment") },
    examples: settings.flatMap((before) => {
      const after = read(before);
      return after === null ? [] : [{ before, after }];
    }).slice(0, MAX_EXAMPLES),
    unreadable,
    emptied: ai.settings.filter(blocks).length,
    oneDecimal: asked === undefined ? null : { setting: asked, tens: reading("tens", asked), units: reading("units", asked) },
    mayApply: choice.oldSettings === "totals" || (await mayRewrite(tx, grinder.id, who)),
  };
}

// Converts what's saved for a locked grinder whose dial is about to change,
// and returns the grinder's own settings to save with the new dial. sent: the
// body's fields, already on the new dial, so they replace the old ones.
export async function convertSettings(tx: Tx, grinder: Grinder, to: Dial, choice: DialChoice, who: Person, sent: Partial<Grinder>): Promise<{ ok: true; own: Partial<Grinder> } | { ok: false; forbidden: true } | { ok: false; forbidden: false; unreadable: UnreadableSetting[] }> {
  if (choice.oldSettings === "totals") return { ok: true, own: {} };
  if (!(await mayRewrite(tx, grinder.id, who))) return { ok: false, forbidden: true };
  const old: Grinder = { ...grinder };
  if (sent.settingMin !== undefined) old.settingMin = old.settingMax = null;
  if (sent.startingSetting !== undefined) old.startingSetting = null;
  if (sent.startingPoints !== undefined) old.startingPoints = null;
  if (sent.typicalSettings !== undefined) old.typicalSettings = null;

  const held = await heldSettings(tx, old);
  const { read, blocks, ai, unreadable } = await plan(tx, grinder, to, choice, held);
  const stuck = unreadable.filter((u) => u.blocks);
  if (stuck.length > 0) return { ok: false, forbidden: false, unreadable: stuck };
  const next = (setting: number) => read(setting) ?? setting;
  // 1.1 to 1.9 on a dial that runs backwards: 1.9 is the finer end.
  const nextRange = (min: number, max: number): [number, number] => {
    const [from, to] = [next(min), next(max)];
    return from > to && read(min) !== null && read(max) !== null ? [to, from] : [from, to];
  };
  await rewriteHeld(tx, grinder.id, held, next);
  await rewriteAi(tx, ai, (setting) => (blocks(setting) ? null : next(setting)));

  const own: Partial<Grinder> = {};
  if (old.startingSetting !== null) own.startingSetting = next(old.startingSetting);
  if (old.startingPoints) own.startingPoints = old.startingPoints.map((p) => ({ ...p, setting: next(p.setting) }));
  if (old.typicalSettings) {
    own.typicalSettings = old.typicalSettings.map((t) => {
      const [from, to] = nextRange(t.from, t.to);
      return { ...t, from, to };
    });
  }
  if (old.settingMin !== null && old.settingMax !== null) [own.settingMin, own.settingMax] = nextRange(old.settingMin, old.settingMax);
  // Distances on the old dial, not clicks (GRIND-DIAL-25).
  if (!hasTurns(grinder)) {
    if (sent.usualAdjustment === undefined) own.usualAdjustment = null;
    if (sent.stepSize === undefined) own.stepSize = null;
  }
  return { ok: true, own };
}
