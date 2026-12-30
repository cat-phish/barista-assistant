// Grinders and waters as the AI is sent them, and grind settings on their way
// to and from it (docs/api/llm-contract.md §9, "Grinders that count in turns").
import type { AiDetail } from "@barista/shared/aiDetails";
import { hasTurns, isOldSetting, MAX_CLICKS, type Dial } from "@barista/shared/grindDial";
import { grinders, type Grinder } from "@barista/shared/schema";
import { inArray } from "drizzle-orm";
import type { WaterInfo } from "./context.js";
import type { db } from "./db.js";

// The grinder a grind setting refers to, with whatever details are recorded
// (range and step size let the LLM talk in clicks, the usual adjustment sizes
// its grind moves; speed is for variable-speed grinders). The dial's fields
// aren't sent, only the unit they give.
export type GrinderInfo = Pick<
  Grinder,
  "name" | "adjustment" | "settingMin" | "settingMax" | "stepSize" | "usualAdjustment" | "burrType" | "burrSizeMm" | "power" | "variableSpeed" | "rpmMin" | "rpmMax"
> &
  Dial;
export const dialColumns = {
  dialStyle: grinders.dialStyle,
  clicksPerTurn: grinders.clicksPerTurn,
  numbersPerTurn: grinders.numbersPerTurn,
  clicksPerNumber: grinders.clicksPerNumber,
  numbersBackwards: grinders.numbersBackwards,
};
export const grinderColumns = {
  name: grinders.name,
  adjustment: grinders.adjustment,
  settingMin: grinders.settingMin,
  settingMax: grinders.settingMax,
  stepSize: grinders.stepSize,
  usualAdjustment: grinders.usualAdjustment,
  burrType: grinders.burrType,
  burrSizeMm: grinders.burrSizeMm,
  power: grinders.power,
  variableSpeed: grinders.variableSpeed,
  rpmMin: grinders.rpmMin,
  rpmMax: grinders.rpmMax,
  ...dialColumns,
};

// What a setting on a dial with turns counts (GRIND-DIAL-28). A plain number
// has no unit, so its input stays as it was.
export const SETTING_UNIT = "clicks from zero";
export interface SettingUnit {
  settingUnit?: typeof SETTING_UNIT;
}
export const unitOf = (dial: Dial | null | undefined): SettingUnit => (dial && hasTurns(dial) ? { settingUnit: SETTING_UNIT } : {});

// Without an old setting the dial can't read (GRIND-DIAL-24).
export const usableSetting = (dial: Dial | null | undefined, setting: number | null): number | null => (dial && setting !== null && isOldSetting(dial, setting) ? null : setting);

type Range = Pick<Grinder, "settingMin" | "settingMax">;
// Neither end when one is an old setting: half a range would mislead.
export function usableRange(g: Range & Pick<Dial, "dialStyle">): Range {
  const old = [g.settingMin, g.settingMax].some((end) => end !== null && isOldSetting(g, end));
  return old ? { settingMin: null, settingMax: null } : { settingMin: g.settingMin, settingMax: g.settingMax };
}

// A setting the AI gave for this grinder: a whole click on a dial with turns
// (GRIND-DIAL-30), null outside its range.
export function settingFromAi(g: Range & Pick<Dial, "dialStyle">, given: number | null): number | null {
  if (given === null) return null;
  const turns = g.dialStyle !== "plain";
  const setting = turns ? Math.round(given) : given;
  const { settingMin, settingMax } = usableRange(g);
  const off = (settingMin !== null && setting < settingMin) || (settingMax !== null && setting > settingMax) || (turns && setting > MAX_CLICKS);
  return off ? null : setting;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
// Of the grinders in an answer, those whose dial isn't the one the AI was
// sent: its settings would be read on the wrong dial. Locks them, as a dial
// change does, so call it in the transaction that saves the answer.
export async function changedDials(tx: Tx, sent: ReadonlyMap<string, Dial>): Promise<Set<string>> {
  if (!sent.size) return new Set();
  const now = await tx.select({ id: grinders.id, ...dialColumns }).from(grinders).where(inArray(grinders.id, [...sent.keys()])).for("update");
  const fields = Object.keys(dialColumns) as Array<keyof Dial>;
  return new Set(now.filter((g) => fields.some((f) => g[f] !== sent.get(g.id)![f])).map((g) => g.id));
}

const WATER_FIGURES: Array<keyof WaterInfo> = ["tdsPpm", "generalHardnessPpm", "alkalinityPpm", "calciumPpm", "magnesiumPpm", "sodiumPpm", "potassiumPpm", "bicarbonatePpm", "chloridePpm", "sulfatePpm", "ph"];

// Each grinder and water once, by name.
export function equipment(used: Array<{ grinder: GrinderInfo | null; water: WaterInfo | null }>, hidden: ReadonlySet<AiDetail>): Record<string, unknown> {
  const grinders: Record<string, unknown> = {};
  const waters: Record<string, unknown> = {};
  for (const { grinder, water } of used) {
    if (grinder && !(grinder.name in grinders)) {
      const { name, dialStyle: _s, clicksPerTurn: _t, numbersPerTurn: _n, clicksPerNumber: _c, numbersBackwards: _b, ...details } = grinder;
      const shown: Partial<GrinderInfo> = hidden.has("grinderDetails") ? {} : { ...details, ...usableRange(grinder) };
      if (hidden.has("rpm")) {
        delete shown.variableSpeed;
        delete shown.rpmMin;
        delete shown.rpmMax;
      }
      grinders[name] = { ...shown, ...unitOf(grinder) };
    }
    if (water && !hidden.has("water") && !(water.name in waters)) {
      waters[water.name] = hidden.has("waterMinerals") ? {} : Object.fromEntries(WATER_FIGURES.map((k) => [k, water[k]]));
    }
  }
  return { grinders, waters };
}
