// Shifting a grinder's saved settings after its zero point moved
// (docs/api/grinders.md §3b, "Recalibrate"). The dry run and the change work
// it out the same way.
import { and, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { hasTurns, isOldSetting, MAX_CLICKS } from "@barista/shared/grindDial";
import { localBrewDate } from "@barista/shared/localDate";
import { brewLogs, experiments, grinders, type Grinder } from "@barista/shared/schema";
import { heldSettings, mayRewrite, rewriteHeld, type HeldSetting, type Tx } from "./grinderRewrite.js";
import { decimalSchema } from "./validation.js";

// Every field is required, so a forgotten range or dryRun can't shift everything.
export const recalibrateSchema = z
  .object({
    shift: decimalSchema({ min: -MAX_CLICKS, max: MAX_CLICKS, scale: 2 }).refine((n) => n !== 0, "can't be 0"),
    from: z.iso.date().nullable(),
    to: z.iso.date().nullable(),
    includeRecipes: z.boolean(),
    dryRun: z.boolean(),
  })
  .strict()
  .refine((b) => !b.from || !b.to || b.from <= b.to, { message: "can't be after to", path: ["from"] });

export interface Recalibration {
  counts: { brews: number; othersBrews: number; recipes: number; startingPoints: number; experiments: number };
  examples: Array<{ before: number; after: number }>;
  inTheWay: HeldSetting[]; // would go below 0 or above 9999
  mayApply: boolean;
}

const MAX_EXAMPLES = 5;

// For a locked grinder. Writes only when it isn't a dry run, the person may,
// and nothing is in the way; the caller tells from the answer.
export async function recalibrate(tx: Tx, grinder: Grinder, { shift, from, to, includeRecipes, dryRun }: z.infer<typeof recalibrateSchema>, who: Parameters<typeof mayRewrite>[2], zone: string | null): Promise<Recalibration> {
  const brews = await tx
    .select({ id: brewLogs.id, userId: brewLogs.userId, timestamp: brewLogs.timestamp, utcOffsetMinutes: brewLogs.utcOffsetMinutes })
    .from(brewLogs)
    .where(and(eq(brewLogs.grinderId, grinder.id), isNotNull(brewLogs.actualGrindSetting)));
  const inRange = brews.filter((b) => {
    const day = localBrewDate(b.timestamp, b.utcOffsetMinutes, zone);
    return (!from || day >= from) && (!to || day <= to);
  });
  const open = await tx.select({ id: experiments.id }).from(experiments).where(and(eq(experiments.grinderId, grinder.id), eq(experiments.status, "open"))).for("update");
  const brewIds = new Set(inRange.map((b) => b.id));
  const openIds = new Set(open.map((e) => e.id));

  const covers = (h: HeldSetting): boolean => {
    if (isOldSetting(grinder, h.setting)) return false; // GRINDER-DATA-38
    if (h.kind === "brew") return brewIds.has(h.id!);
    if (h.kind === "settingMin" || h.kind === "settingMax" || h.kind === "typicalSetting") return false; // counted from the true zero (GRINDER-DATA-34)
    return includeRecipes && (h.kind !== "experiment" || openIds.has(h.id!));
  };
  const next = (setting: number) => Math.round((setting + shift) * 100) / 100;
  const fits = (setting: number) => next(setting) >= 0 && next(setting) <= MAX_CLICKS;

  const held = (await heldSettings(tx, grinder)).filter(covers);
  const idsOf = (kind: HeldSetting["kind"]) => held.filter((h) => h.kind === kind).map((h) => h.id!);
  const count = (...kinds: Array<HeldSetting["kind"]>) => held.filter((h) => kinds.includes(h.kind)).length;
  const moving = new Set(idsOf("brew"));
  const result: Recalibration = {
    counts: {
      brews: moving.size,
      othersBrews: brews.filter((b) => moving.has(b.id) && b.userId !== who.userId).length,
      recipes: count("recipe"),
      startingPoints: count("startingSetting", "startingPoint"),
      experiments: count("experiment"),
    },
    examples: [...new Set(held.map((h) => h.setting))].filter(fits).slice(0, MAX_EXAMPLES).map((before) => ({ before, after: next(before) })),
    inTheWay: held.filter((h) => !fits(h.setting)),
    mayApply: await mayRewrite(tx, grinder.id, who, [...moving]),
  };
  if (dryRun || !result.mayApply || result.inTheWay.length > 0) return result;

  await rewriteHeld(tx, grinder.id, held, next);
  if (includeRecipes) {
    const own = (setting: number) => (isOldSetting(grinder, setting) ? setting : next(setting));
    await tx
      .update(grinders)
      .set({
        startingSetting: grinder.startingSetting === null ? null : own(grinder.startingSetting),
        startingPoints: grinder.startingPoints && grinder.startingPoints.map((p) => ({ ...p, setting: own(p.setting) })),
      })
      .where(eq(grinders.id, grinder.id));
  }
  return result;
}

export const shiftError = (grinder: Grinder, shift: number): string | null => (hasTurns(grinder) && !Number.isInteger(shift) ? "shift: must be whole clicks on a dial with turns" : null);
