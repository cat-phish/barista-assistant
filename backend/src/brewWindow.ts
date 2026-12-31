import { z } from "zod";
import { decimalSchema } from "./validation.js";

// The window the brew aims for (docs/api/brew-logs.md §6): the recipe's, or
// changed for this brew. Set when it's created and not edited after, so the
// steep reminder queued then stays right. Each pair is both or neither.
export const windowFields = {
  steepMinHours: decimalSchema({ min: 0.5, max: 72, scale: 1 }).nullable().optional(),
  steepMaxHours: decimalSchema({ min: 0.5, max: 72, scale: 1 }).nullable().optional(),
  expectedFinishMinSec: z.number().int().min(0).max(24 * 60 * 60).nullable().optional(),
  expectedFinishMaxSec: z.number().int().min(0).max(24 * 60 * 60).nullable().optional(),
};
type WindowBody = { [K in keyof typeof windowFields]?: number | null };
export function windowPairIssue(body: WindowBody, ctx: z.RefinementCtx): void {
  for (const [min, max] of [
    ["steepMinHours", "steepMaxHours"],
    ["expectedFinishMinSec", "expectedFinishMaxSec"],
  ] as const) {
    const lo = body[min] ?? null;
    const hi = body[max] ?? null;
    if ((lo === null) !== (hi === null)) ctx.addIssue({ code: "custom", path: [lo === null ? min : max], message: `send both ${min} and ${max}, or neither` });
    else if (lo !== null && hi !== null && lo > hi) ctx.addIssue({ code: "custom", path: [max], message: `must not be less than ${min}` });
  }
}
