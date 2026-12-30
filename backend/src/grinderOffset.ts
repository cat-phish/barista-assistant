// A grinder's calibration offset in a body (docs/api/grinders.md §3b,
// "Calibration offset"): learned, typed with a value, or off.
import { hasTurns, MAX_CLICKS, type Dial } from "@barista/shared/grindDial";
import { OFFSET_MODES, type Grinder } from "@barista/shared/schema";
import { z } from "zod";
import { decimalSchema } from "./validation.js";

type Offset = Pick<Grinder, "offsetMode" | "offsetValue">;

export const offsetFields = {
  offsetMode: z.enum(OFFSET_MODES).optional(),
  offsetValue: decimalSchema({ min: -MAX_CLICKS, max: MAX_CLICKS, scale: 2 }).nullable().optional(),
};
export const LEARNED: Offset = { offsetMode: "learned", offsetValue: null };

// The offset after a change. A plain number's isn't clicks, so a dial that now
// has turns goes back to the learned one unless the body sends another.
export function nextOffset(current: Dial & Offset, dial: Dial, body: Partial<Offset>): Offset {
  const stored = !hasTurns(current) && hasTurns(dial) && current.offsetMode === "typed" ? LEARNED : current;
  const offsetMode = body.offsetMode ?? stored.offsetMode;
  return { offsetMode, offsetValue: body.offsetValue !== undefined ? body.offsetValue : offsetMode === "typed" ? stored.offsetValue : null };
}

// What's wrong with it, starting with the field's name, or null.
export function offsetError(dial: Dial, { offsetMode, offsetValue }: Offset): string | null {
  if (offsetMode !== "typed") return offsetValue === null ? null : "offsetValue: only for a typed offset";
  if (offsetValue === null) return "offsetValue: needed for a typed offset";
  const checked = offsetFields.offsetValue.safeParse(offsetValue); // a backup's or a list's isn't checked yet
  if (!checked.success) return `offsetValue: ${checked.error.issues[0]!.message}`;
  return hasTurns(dial) && !Number.isInteger(offsetValue) ? "offsetValue: must be whole clicks on a dial with turns" : null;
}
