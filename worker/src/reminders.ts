import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { GreenLowJobData, RateReminderJobData, RoastedLowJobData, SteepReminderJobData } from "@barista/shared/jobs";
import { sendNotification, type NotificationMessage } from "@barista/shared/notify";
import { PushGoneError, sendWebPush, vapidFromEnv } from "@barista/shared/webPush";
import {
  beans,
  brewers,
  DEFAULT_WORKSPACE_SETTINGS,
  brewLogs,
  userPreferences,
  drinks,
  greenCoffees,
  notificationChannels,
  pushSubscriptions,
  roasts,
  users,
  withDefaults,
  workspaceMembers,
  workspaces,
  type NotificationConfigs,
  type NotificationKind,
} from "@barista/shared/schema";
import { config } from "./config.js";
import { db } from "./db.js";
import { settingsZone } from "./zone.js";

// Rate-later reminders (docs/api/notifications.md §1b): when the delay is
// up, remind the person through each of their enabled channels, unless the
// brew has been rated, with stars or a quick taste (or deleted), or they
// turned reminders off since.

export type ReminderResult = { status: "sent"; channels: number; failed: string[] } | { status: "skipped"; reason: string };
type Send = typeof sendNotification;
type Push = typeof sendWebPush;

// "8:42" in the brew's own time zone (its device's offset, else the
// workspace's zone, else BREW_TIMEZONE; zone.ts).
function brewTime(timestamp: Date, utcOffsetMinutes: number | null, zone: string | null): string {
  if (utcOffsetMinutes !== null) return new Date(timestamp.getTime() + utcOffsetMinutes * 60_000).toISOString().slice(11, 16).replace(/^0(?=\d)/, "");
  return timestamp.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", timeZone: zone ?? "UTC" }).replace(/^0(?=\d)/, "");
}

// The brew a reminder is about, with what's needed for its message.
async function loadBrew(brewLogId: string) {
  const [brew] = await db
    .select({
      rating: brewLogs.rating,
      drinkRating: brewLogs.drinkRating,
      quickTastes: brewLogs.quickTastes,
      steeping: brewLogs.steeping,
      timestamp: brewLogs.timestamp,
      utcOffsetMinutes: brewLogs.utcOffsetMinutes,
      beanName: beans.beanName,
      roasterName: beans.roasterName,
      brewerName: brewers.name,
      drinkName: drinks.name,
      workspaceId: brewLogs.workspaceId,
      workspaceSettings: workspaces.settings,
    })
    .from(brewLogs)
    .innerJoin(workspaces, eq(brewLogs.workspaceId, workspaces.id))
    .innerJoin(beans, eq(brewLogs.beanId, beans.id))
    .leftJoin(brewers, eq(brewLogs.brewerId, brewers.id))
    .leftJoin(drinks, eq(brewLogs.drinkId, drinks.id))
    .where(eq(brewLogs.id, brewLogId));
  return brew ?? null;
}

// SEC-21: a person who has left or been removed gets nothing from that
// workspace, even from a job queued before.
async function isMember(userId: string, workspaceId: string): Promise<boolean> {
  const [row] = await db.select({ userId: workspaceMembers.userId }).from(workspaceMembers).where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.workspaceId, workspaceId)));
  return Boolean(row);
}

async function preferencesOf(userId: string) {
  const [user] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, userId));
  return user ? userPreferences(user.preferences ?? null) : null;
}

// Sends to each enabled channel and Web Push device; one failing doesn't
// stop the others, and every one failing throws, so BullMQ retries. A
// device whose subscription is gone is removed.
export async function deliver(userId: string, message: NotificationMessage, send: Send, push: Push): Promise<ReminderResult> {
  const channels = await db
    .select({ kind: notificationChannels.kind, config: notificationChannels.config })
    .from(notificationChannels)
    .where(and(eq(notificationChannels.userId, userId), eq(notificationChannels.enabled, true)));
  const vapid = vapidFromEnv();
  const devices = vapid
    ? (await db.select().from(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.enabled, true)))).map((d) => ({ ...d, vapid }))
    : [];
  const targets = [
    ...channels.map((c) => ({ name: c.kind as string, run: () => send(c.kind, c.config as NotificationConfigs[NotificationKind], message) })),
    ...devices.map((d) => ({
      name: `push (${d.label})`,
      run: async () => {
        try {
          await push(d, d.vapid, message);
        } catch (err) {
          if (err instanceof PushGoneError) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, d.id));
          throw err;
        }
      },
    })),
  ];
  if (targets.length === 0) return { status: "skipped", reason: "no enabled channel" };
  const results = await Promise.allSettled(targets.map((t) => t.run()));
  const failed = results.flatMap((r, i) => (r.status === "rejected" ? [`${targets[i]?.name}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`] : []));
  if (failed.length === targets.length) throw new Error(`Every channel failed (${failed.join("; ")})`);
  return { status: "sent", channels: targets.length - failed.length, failed };
}

const entryUrl = (brewLogId: string) => (config.appUrl ? `${config.appUrl}/journal/${brewLogId}` : null);

export async function processRateReminder({ brewLogId, userId }: RateReminderJobData, send: Send = sendNotification, push: Push = sendWebPush): Promise<ReminderResult> {
  const brew = await loadBrew(brewLogId);
  if (!brew) return { status: "skipped", reason: "brew deleted" };
  if (brew.rating !== null || brew.drinkRating !== null || brew.quickTastes?.length) return { status: "skipped", reason: "already rated" };
  if (!(await isMember(userId, brew.workspaceId))) return { status: "skipped", reason: "no longer a member" };
  const prefs = await preferencesOf(userId);
  if (!prefs) return { status: "skipped", reason: "user deleted" };
  if (!prefs.rateReminders) return { status: "skipped", reason: "reminders off" };
  const made = brew.drinkName ?? brew.brewerName ?? "Your brew";
  return deliver(
    userId,
    {
      title: "How was it? Rate your brew",
      message: `${made} · ${brew.roasterName} ${brew.beanName} · ${brewTime(brew.timestamp, brew.utcOffsetMinutes, settingsZone(brew.workspaceSettings))}`,
      url: entryUrl(brewLogId),
    },
    send,
    push
  );
}

// A cold brew's steep window has opened: time to filter it (and then finish
// it in the journal). Skipped once it's finished or deleted.
export async function processSteepReminder({ brewLogId, userId }: SteepReminderJobData, send: Send = sendNotification, push: Push = sendWebPush): Promise<ReminderResult> {
  const brew = await loadBrew(brewLogId);
  if (!brew) return { status: "skipped", reason: "brew deleted" };
  if (!brew.steeping) return { status: "skipped", reason: "already finished" };
  if (!(await isMember(userId, brew.workspaceId))) return { status: "skipped", reason: "no longer a member" };
  const prefs = await preferencesOf(userId);
  if (!prefs) return { status: "skipped", reason: "user deleted" };
  if (!prefs.steepReminders) return { status: "skipped", reason: "steep reminders off" };
  const made = brew.drinkName ?? brew.brewerName ?? "Cold brew";
  return deliver(
    userId,
    {
      title: "Your cold brew is ready to filter",
      message: `${made} · ${brew.roasterName} ${brew.beanName} · started ${brewTime(brew.timestamp, brew.utcOffsetMinutes, settingsZone(brew.workspaceSettings))}`,
      url: entryUrl(brewLogId),
    },
    send,
    push
  );
}

// A roast took a green coffee below its low-stock threshold. Skipped if it's
// been restocked (or deleted) since.
export async function processGreenLow({ greenCoffeeId, userId }: GreenLowJobData, send: Send = sendNotification, push: Push = sendWebPush): Promise<ReminderResult> {
  const [green] = await db
    .select({ workspaceId: greenCoffees.workspaceId, name: greenCoffees.name, weightLeftGrams: greenCoffees.weightLeftGrams, lowStockGrams: greenCoffees.lowStockGrams })
    .from(greenCoffees)
    .where(eq(greenCoffees.id, greenCoffeeId));
  if (!green) return { status: "skipped", reason: "green coffee deleted" };
  if (green.lowStockGrams === null || green.weightLeftGrams >= green.lowStockGrams) return { status: "skipped", reason: "not low any more" };
  if (!(await isMember(userId, green.workspaceId))) return { status: "skipped", reason: "no longer a member" };
  const prefs = await preferencesOf(userId);
  if (!prefs) return { status: "skipped", reason: "user deleted" };
  if (!prefs.greenStockAlerts) return { status: "skipped", reason: "stock alerts off" };
  return deliver(
    userId,
    {
      title: green.weightLeftGrams > 0 ? "Green coffee running low" : "Green coffee used up",
      message: green.weightLeftGrams > 0 ? `${green.name} · ${green.weightLeftGrams} g left` : `${green.name} · none left`,
      url: config.appUrl ? `${config.appUrl}/roast/green` : null,
    },
    send,
    push
  );
}

// Low roasted stock (docs/api/notifications.md §1b): the workspace's home
// roasts, every bean a roast made and not archived, below its threshold.
export async function processRoastedLow({ workspaceId, userId }: RoastedLowJobData, send: Send = sendNotification, push: Push = sendWebPush): Promise<ReminderResult> {
  const [ws] = await db.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!ws) return { status: "skipped", reason: "workspace deleted" };
  const settings = withDefaults(DEFAULT_WORKSPACE_SETTINGS, ws.settings);
  const threshold = settings.homeRoasting ? settings.roastedLowStockGrams : null;
  if (threshold === null) return { status: "skipped", reason: "threshold off" };
  const [row] = await db
    .select({ grams: sql<string | null>`SUM(${beans.inventoryWeightGrams})` })
    .from(beans)
    .where(and(eq(beans.workspaceId, workspaceId), isNull(beans.archivedAt), inArray(beans.id, db.select({ id: roasts.beanId }).from(roasts).where(eq(roasts.workspaceId, workspaceId)))));
  const grams = Number(row?.grams ?? 0);
  if (grams >= threshold) return { status: "skipped", reason: "not low any more" };
  if (!(await isMember(userId, workspaceId))) return { status: "skipped", reason: "no longer a member" };
  const prefs = await preferencesOf(userId);
  if (!prefs) return { status: "skipped", reason: "user deleted" };
  if (!prefs.greenStockAlerts) return { status: "skipped", reason: "stock alerts off" };
  return deliver(
    userId,
    {
      title: grams > 0 ? "Roasted coffee running low" : "Roasted coffee used up",
      message: `${grams > 0 ? `${grams} g` : "None"} of your home roasts left: time for the next roast`,
      url: config.appUrl ? `${config.appUrl}/roast/new` : null,
    },
    send,
    push
  );
}
