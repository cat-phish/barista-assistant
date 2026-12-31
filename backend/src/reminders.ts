import { and, eq } from "drizzle-orm";
import { userPreferences, notificationChannels, pushSubscriptions, users } from "@barista/shared/schema";
import { webPushSettings } from "./config.js";
import { db } from "./db.js";
import { enqueueGreenLow, enqueueRoastedLow, enqueueRateReminder, enqueueSteepReminder } from "./queue.js";

// Rate later (docs/api/notifications.md §1b): the delay in minutes if the
// person has reminders on and at least one enabled channel, else null.
export async function reminderDelayMinutes(userId: string): Promise<number | null> {
  const [user] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, userId));
  if (!user) return null;
  const prefs = userPreferences(user.preferences ?? null);
  if (!prefs.rateReminders) return null;
  return (await hasEnabledChannel(userId)) ? prefs.rateReminderMinutes : null;
}

export async function preferencesOf(userId: string) {
  const [user] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, userId));
  return user ? userPreferences(user.preferences ?? null) : null;
}

// An enabled channel, or an enabled Web Push device while the server has
// Web Push set up (docs/api/notifications.md §1b).
async function hasEnabledChannel(userId: string): Promise<boolean> {
  const [channel] = await db
    .select({ id: notificationChannels.id })
    .from(notificationChannels)
    .where(and(eq(notificationChannels.userId, userId), eq(notificationChannels.enabled, true)))
    .limit(1);
  if (channel) return true;
  if (!webPushSettings()) return false;
  const [device] = await db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.enabled, true)))
    .limit(1);
  return !!device;
}

export type ReminderOutcome = "queued" | "off" | "unavailable";

// Never fails the save: Redis being down means no reminder, said in the reply.
// again: the brew was already saved (brew-logs.md §6, "Saving once"), so
// nothing is queued: the first reminder may have been sent by now.
// shortcut: says "queued" without knowing the first try reached Redis; store the outcome if that matters.
export async function remindToRate(userId: string, brewLogId: string, again = false): Promise<ReminderOutcome> {
  const minutes = await reminderDelayMinutes(userId);
  if (minutes === null) return "off";
  if (again) return "queued";
  try {
    await enqueueRateReminder({ brewLogId, userId }, minutes * 60_000);
    return "queued";
  } catch (err) {
    console.error(`Rate reminder for ${brewLogId} not queued:`, err instanceof Error ? err.message : err);
    return "unavailable";
  }
}

// A cold brew started with a steep window: remind when its shortest time is
// reached, counted from when it started (docs/api/notifications.md §1b). Off
// without a window, with steep reminders switched off, or with no enabled
// channel. again: as in remindToRate.
export async function remindWhenSteeped(userId: string, brewLogId: string, steepMinHours: number | null, startedAt: Date, again = false): Promise<ReminderOutcome | undefined> {
  if (steepMinHours === null) return undefined; // no window, nothing to remind about
  if (!(await preferencesOf(userId))?.steepReminders) return "off";
  if (!(await hasEnabledChannel(userId))) return "off";
  if (again) return "queued";
  const delayMs = Math.max(0, startedAt.getTime() + steepMinHours * 3_600_000 - Date.now());
  try {
    await enqueueSteepReminder({ brewLogId, userId }, delayMs);
    return "queued";
  } catch (err) {
    console.error(`Steep reminder for ${brewLogId} not queued:`, err instanceof Error ? err.message : err);
    return "unavailable";
  }
}

// A roast took a green coffee below its low-stock threshold: tell whoever
// roasted it, right away. Never fails the save.
export async function alertGreenLow(userId: string, greenCoffeeId: string): Promise<void> {
  if (!(await preferencesOf(userId))?.greenStockAlerts || !(await hasEnabledChannel(userId))) return;
  try {
    await enqueueGreenLow({ greenCoffeeId, userId });
  } catch (err) {
    console.error(`Low-stock notice for ${greenCoffeeId} not queued:`, err instanceof Error ? err.message : err);
  }
}

// A brew took the workspace's home roasts below roastedLowStockGrams: tell
// whoever logged it, right away, under the same switch as green stock.
// Never fails the save.
export async function alertRoastedLow(userId: string, workspaceId: string): Promise<void> {
  if (!(await preferencesOf(userId))?.greenStockAlerts || !(await hasEnabledChannel(userId))) return;
  try {
    await enqueueRoastedLow({ workspaceId, userId });
  } catch (err) {
    console.error(`Low roasted stock notice for ${workspaceId} not queued:`, err instanceof Error ? err.message : err);
  }
}
