// The server's side of a grinder's dial (docs/api/grinders.md §3b, "Dial
// style"): the fields in a body, what a change to them does to saved
// settings, and which settings a dial takes.
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { DIAL_STYLES, hasTurns, isOldSetting, MAX_CLICKS, type Dial } from "@barista/shared/grindDial";
import { brewLogs, experiments, grinders, recipeGrindSettings, type Grinder } from "@barista/shared/schema";
import type { db } from "./db.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const count = z.number().int().nullable().optional(); // ranges: dialError
export const dialFields = {
  dialStyle: z.enum(DIAL_STYLES).optional(),
  clicksPerTurn: count,
  numbersPerTurn: count,
  clicksPerNumber: count,
  numbersBackwards: z.boolean().optional(),
};
export const dialColumns = {
  dialStyle: grinders.dialStyle,
  clicksPerTurn: grinders.clicksPerTurn,
  numbersPerTurn: grinders.numbersPerTurn,
  clicksPerNumber: grinders.clicksPerNumber,
  numbersBackwards: grinders.numbersBackwards,
};
// The grinder of something with a setting, and the dial that writes it.
export type GrinderRef = Pick<Grinder, "id" | "name"> & Dial;
export const grinderRef = { id: grinders.id, name: grinders.name, ...dialColumns };

// The dial after a change. What the new style has no use for is cleared,
// unless the body sends it: dialError then refuses it.
export function nextDial(current: Dial, body: Partial<Dial>): Dial {
  const dialStyle = body.dialStyle ?? current.dialStyle;
  const numbers = dialStyle === "numbers";
  const pick = (sent: number | null | undefined, stored: number | null, used: boolean) => (sent !== undefined ? sent : used ? stored : null);
  return {
    dialStyle,
    clicksPerTurn: pick(body.clicksPerTurn, current.clicksPerTurn, dialStyle !== "plain"),
    numbersPerTurn: pick(body.numbersPerTurn, current.numbersPerTurn, numbers),
    clicksPerNumber: pick(body.clicksPerNumber, current.clicksPerNumber, numbers),
    numbersBackwards: body.numbersBackwards ?? (numbers && current.numbersBackwards),
  };
}

// Whether saved settings would mean something else on the new dial. Only a
// switch between the two styles with turns, with the same clicks per turn,
// keeps them (GRIND-DIAL-19, 20).
export function changesSettings(from: Dial, to: Dial): boolean {
  if (hasTurns(from) && hasTurns(to) && from.dialStyle !== to.dialStyle) return from.clicksPerTurn !== to.clicksPerTurn;
  return (Object.keys(dialColumns) as Array<keyof Dial>).some((key) => from[key] !== to[key]);
}

// Whether anything holds a setting for this grinder (GRIND-DIAL-18).
export async function hasGrindHistory(tx: Tx, grinder: Pick<Grinder, "id" | "settingMin" | "startingSetting" | "startingPoints" | "typicalSettings">): Promise<boolean> {
  if (grinder.settingMin !== null || grinder.startingSetting !== null || grinder.startingPoints?.length || grinder.typicalSettings?.length) return true;
  const { id } = grinder;
  const found = [
    await tx.select({ id: brewLogs.id }).from(brewLogs).where(and(eq(brewLogs.grinderId, id), isNotNull(brewLogs.actualGrindSetting))).limit(1),
    await tx.select({ id: recipeGrindSettings.id }).from(recipeGrindSettings).where(eq(recipeGrindSettings.grinderId, id)).limit(1),
    await tx.select({ id: experiments.id }).from(experiments).where(and(eq(experiments.grinderId, id), isNotNull(experiments.baseGrindSetting))).limit(1),
  ];
  return found.some((rows) => rows.length > 0);
}

// What's wrong with a setting on this dial, beyond grindSettingSchema, or null.
export function settingError(dial: Dial, setting: number | null | undefined): string | null {
  return setting != null && isOldSetting(dial, setting) ? `must be whole clicks from 0 to ${MAX_CLICKS} on a dial with turns` : null;
}

// Why a recipe's starting points (each grinder once) can't be saved, or null:
// every grinder is in this workspace (archived ones allowed) and its dial takes
// the setting. Locked, so a grinder's delete or dial change can't race the save.
export async function grindSettingsError(tx: Tx, list: Array<{ grinderId: string; setting: number }>, workspaceId: string): Promise<string | null> {
  if (list.length === 0) return null;
  const ids = list.map((g) => g.grinderId);
  const found = await tx.select(grinderRef).from(grinders).where(and(inArray(grinders.id, ids), eq(grinders.workspaceId, workspaceId))).for("update");
  for (const [i, { grinderId, setting }] of list.entries()) {
    const grinder = found.find((g) => g.id === grinderId);
    if (!grinder) return "grindSettings: grinderId not a grinder in this workspace";
    const wrong = settingError(grinder, setting);
    if (wrong) return `grindSettings.${i}.setting: ${wrong}`;
  }
  return null;
}
