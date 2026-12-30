// What a brew's grinder allows (docs/api/brew-logs.md §6): the speed and the
// grind setting are checked against it.
import { eq } from "drizzle-orm";
import { grinders } from "@barista/shared/schema";
import type { db } from "./db.js";
import { dialColumns, settingError } from "./grindDial.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// RPM is for a variable-speed grinder, within its range when it has one
// (docs/api/brew-logs.md §6). The range is only checked when the RPM is sent,
// so editing an old brew still works after the range changes.
export async function rpmError(tx: Tx, grinderId: string | null, grindRpm: number | null, checkRange: boolean): Promise<string | null> {
  if (grindRpm === null) return null;
  if (!grinderId) return "grindRpm: needs a variable-speed grinder";
  const [grinder] = await tx
    .select({ variableSpeed: grinders.variableSpeed, rpmMin: grinders.rpmMin, rpmMax: grinders.rpmMax })
    .from(grinders)
    .where(eq(grinders.id, grinderId));
  if (!grinder?.variableSpeed) return "grindRpm: needs a variable-speed grinder";
  if (checkRange && grinder.rpmMin !== null && grinder.rpmMax !== null && (grindRpm < grinder.rpmMin || grindRpm > grinder.rpmMax)) {
    return `grindRpm: must be within the grinder's range (${grinder.rpmMin}–${grinder.rpmMax})`;
  }
  return null;
}

// On a dial with turns the setting is whole clicks from zero (GRIND-DIAL-6).
// The lock keeps the dial as it is until the brew is saved.
export async function grindError(tx: Tx, grinderId: string | null | undefined, setting: number | null | undefined): Promise<string | null> {
  if (!grinderId || setting == null) return null;
  const [dial] = await tx.select(dialColumns).from(grinders).where(eq(grinders.id, grinderId)).for("update");
  const wrong = dial && settingError(dial, setting);
  return wrong ? `actualGrindSetting: ${wrong}` : null;
}
