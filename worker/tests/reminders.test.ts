import { randomUUID } from "node:crypto";
import { beans, brewers, brewLogs, greenCoffees, notificationChannels, pushSubscriptions, roasts, users, workspaceMembers, workspaces } from "@barista/shared/schema";
import { NotificationError } from "@barista/shared/notify";
import { endpointHash, PushGoneError } from "@barista/shared/webPush";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "../src/config.js";
import { db } from "../src/db.js";
import { processGreenLow, processRateReminder, processRoastedLow, processSteepReminder } from "../src/reminders.js";

// docs/api/notifications.md §1b: real database, fake sending.
let userId: string;
let brewLogId: string;

beforeEach(async () => {
  userId = randomUUID();
  brewLogId = randomUUID();
  const workspaceId = randomUUID();
  const beanId = randomUUID();
  const brewerId = randomUUID();
  await db.insert(users).values({ id: userId, email: "r@example.com", passwordHash: "x" });
  await db.insert(workspaces).values({ id: workspaceId, name: "W", slug: "w" });
  await db.insert(workspaceMembers).values({ userId, workspaceId, role: "barista" }); // SEC-21: reminders need a membership
  await db.insert(brewers).values({ id: brewerId, workspaceId, name: "V60" });
  await db.insert(beans).values({ id: beanId, workspaceId, roasterName: "Onyx", beanName: "Guji" });
  await db.insert(brewLogs).values({
    id: brewLogId, workspaceId, userId, beanId, brewerId, timestamp: new Date("2026-10-23T15:42:00Z"), utcOffsetMinutes: -420,
    actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150,
  });
  await db.insert(notificationChannels).values([
    { id: randomUUID(), userId, kind: "ntfy", config: { server: "https://ntfy.sh", topic: "t", token: null } },
    { id: randomUUID(), userId, kind: "discord", config: { url: "https://discord.example/hook" } },
    { id: randomUUID(), userId, kind: "slack", enabled: false, config: { url: "https://slack.example/hook" } },
  ]);
});

describe("processRateReminder", () => {
  it("reminds through each enabled channel, with what was brewed and when", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    expect(await processRateReminder({ brewLogId, userId }, send)).toEqual({ status: "sent", channels: 2, failed: [] });
    expect(send.mock.calls.map((c) => c[0]).sort()).toEqual(["discord", "ntfy"]); // not the switched-off one
    expect(send.mock.calls[0]![2]).toEqual({
      title: "How was it? Rate your brew",
      message: "V60 · Onyx Guji · 8:42", // the device's local time (UTC-7)
      url: config.appUrl ? `${config.appUrl}/journal/${brewLogId}` : null,
    });
  });

  it("shows a brew without a UTC offset in the workspace's zone", async () => {
    await db.update(brewLogs).set({ utcOffsetMinutes: null }).where(eq(brewLogs.id, brewLogId));
    const [b] = await db.select({ workspaceId: brewLogs.workspaceId }).from(brewLogs).where(eq(brewLogs.id, brewLogId));
    await db.update(workspaces).set({ settings: { timeZone: "Asia/Tokyo" } }).where(eq(workspaces.id, b!.workspaceId));
    const send = vi.fn().mockResolvedValue(undefined);
    await processRateReminder({ brewLogId, userId }, send);
    expect((send.mock.calls[0]![2] as { message: string }).message).toBe("V60 · Onyx Guji · 0:42"); // 15:42 UTC is 0:42 in Tokyo
  });

  it("skips a brew rated (or deleted) in the meantime, or when reminders are off", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    await db.update(brewLogs).set({ drinkRating: 4 }).where(eq(brewLogs.id, brewLogId));
    expect(await processRateReminder({ brewLogId, userId }, send)).toEqual({ status: "skipped", reason: "already rated" });
    await db.update(brewLogs).set({ drinkRating: null }).where(eq(brewLogs.id, brewLogId));
    await db.update(users).set({ preferences: { rateReminders: false } }).where(eq(users.id, userId));
    expect(await processRateReminder({ brewLogId, userId }, send)).toEqual({ status: "skipped", reason: "reminders off" });
    expect(await processRateReminder({ brewLogId: randomUUID(), userId }, send)).toEqual({ status: "skipped", reason: "brew deleted" });
    expect(send).not.toHaveBeenCalled();
  });

  it("EASY-MODE-30: skips a brew with a quick taste, and not one without", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    await db.update(brewLogs).set({ quickTastes: ["too_weak"] }).where(eq(brewLogs.id, brewLogId));
    expect(await processRateReminder({ brewLogId, userId }, send)).toEqual({ status: "skipped", reason: "already rated" });
    expect(send).not.toHaveBeenCalled();
    await db.update(brewLogs).set({ quickTastes: null }).where(eq(brewLogs.id, brewLogId));
    expect(await processRateReminder({ brewLogId, userId }, send)).toMatchObject({ status: "sent" });
  });

  it("one channel failing doesn't stop the others; all failing is retried", async () => {
    const send = vi.fn(async (kind: string) => {
      if (kind === "ntfy") throw new NotificationError("answered 500");
    });
    expect(await processRateReminder({ brewLogId, userId }, send)).toEqual({ status: "sent", channels: 1, failed: ["ntfy: answered 500"] });
    const none = vi.fn().mockRejectedValue(new NotificationError("answered 503"));
    await expect(processRateReminder({ brewLogId, userId }, none)).rejects.toThrow(/Every channel failed/);
  });
});

describe("processSteepReminder", () => {
  it("says a steeping cold brew is ready; skips one already finished, or with steep reminders off", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    expect(await processSteepReminder({ brewLogId, userId }, send)).toEqual({ status: "skipped", reason: "already finished" });
    await db.update(brewLogs).set({ steeping: true }).where(eq(brewLogs.id, brewLogId));
    expect(await processSteepReminder({ brewLogId, userId }, send)).toMatchObject({ status: "sent", channels: 2 });
    expect(send.mock.calls[0]![2]).toMatchObject({ title: "Your cold brew is ready to filter", message: "V60 · Onyx Guji · started 8:42" });
    await db.update(users).set({ preferences: { steepReminders: false } }).where(eq(users.id, userId));
    expect(await processSteepReminder({ brewLogId, userId }, send)).toEqual({ status: "skipped", reason: "steep reminders off" });
  });
});


// Home roasting: a green coffee and one roast of it, in their own workspace.
async function roasting(roast: { roastedAt: Date }) {
  const workspaceId = randomUUID();
  const greenCoffeeId = randomUUID();
  const roastId = randomUUID();
  await db.insert(workspaces).values({ id: workspaceId, name: "R", slug: `r-${workspaceId.slice(0, 8)}` });
  await db.insert(workspaceMembers).values({ userId, workspaceId, role: "barista" });
  await db.insert(greenCoffees).values({ id: greenCoffeeId, workspaceId, name: "Ethiopia Guji", weightLeftGrams: 80, lowStockGrams: 500 });
  await db.insert(roasts).values({ id: roastId, workspaceId, greenCoffeeId, userId, utcOffsetMinutes: -420, batchNumber: "3", greenGrams: 120, roastedGrams: 102, ...roast });
  return { greenCoffeeId, roastId };
}

describe("processGreenLow", () => {
  it("says how much is left; skips it once restocked, or with stock alerts off", async () => {
    const { greenCoffeeId } = await roasting({ roastedAt: new Date("2026-10-01T12:00:00Z") });
    const send = vi.fn().mockResolvedValue(undefined);
    expect(await processGreenLow({ greenCoffeeId, userId }, send)).toMatchObject({ status: "sent", channels: 2 });
    expect(send.mock.calls[0]![2]).toEqual({
      title: "Green coffee running low",
      message: "Ethiopia Guji · 80 g left",
      url: config.appUrl ? `${config.appUrl}/roast/green` : null,
    });
    await db.update(greenCoffees).set({ weightLeftGrams: 0 }).where(eq(greenCoffees.id, greenCoffeeId));
    await processGreenLow({ greenCoffeeId, userId }, send);
    expect(send.mock.calls.at(-1)![2]).toMatchObject({ title: "Green coffee used up", message: "Ethiopia Guji · none left" });

    send.mockClear();
    await db.update(greenCoffees).set({ weightLeftGrams: 1000 }).where(eq(greenCoffees.id, greenCoffeeId));
    expect(await processGreenLow({ greenCoffeeId, userId }, send)).toEqual({ status: "skipped", reason: "not low any more" });
    await db.update(greenCoffees).set({ weightLeftGrams: 80 }).where(eq(greenCoffees.id, greenCoffeeId));
    await db.update(users).set({ preferences: { greenStockAlerts: false } }).where(eq(users.id, userId));
    expect(await processGreenLow({ greenCoffeeId, userId }, send)).toEqual({ status: "skipped", reason: "stock alerts off" });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("processRoastedLow", () => {
  it("says how much home roast is left; skips it once above the threshold, or with it off", async () => {
    const { roastId } = await roasting({ roastedAt: new Date("2026-10-01T12:00:00Z") });
    const [r] = await db.select({ workspaceId: roasts.workspaceId }).from(roasts).where(eq(roasts.id, roastId));
    const workspaceId = r!.workspaceId;
    const beanId = randomUUID();
    await db.insert(beans).values({ id: beanId, workspaceId, roasterName: "Home roast", beanName: "Guji", inventoryWeightGrams: 90 });
    await db.insert(beans).values({ id: randomUUID(), workspaceId, roasterName: "Onyx", beanName: "Bought", inventoryWeightGrams: 500 }); // not a home roast
    await db.update(roasts).set({ beanId }).where(eq(roasts.id, roastId));
    await db.update(workspaces).set({ settings: { homeRoasting: true, roastedLowStockGrams: 200 } }).where(eq(workspaces.id, workspaceId));
    const send = vi.fn().mockResolvedValue(undefined);
    expect(await processRoastedLow({ workspaceId, userId }, send)).toMatchObject({ status: "sent", channels: 2 });
    expect(send.mock.calls[0]![2]).toEqual({
      title: "Roasted coffee running low",
      message: "90 g of your home roasts left: time for the next roast",
      url: config.appUrl ? `${config.appUrl}/roast/new` : null,
    });
    await db.update(beans).set({ inventoryWeightGrams: 0 }).where(eq(beans.id, beanId));
    await processRoastedLow({ workspaceId, userId }, send);
    expect(send.mock.calls.at(-1)![2]).toMatchObject({ title: "Roasted coffee used up", message: "None of your home roasts left: time for the next roast" });

    send.mockClear();
    await db.update(beans).set({ inventoryWeightGrams: 300 }).where(eq(beans.id, beanId));
    expect(await processRoastedLow({ workspaceId, userId }, send)).toEqual({ status: "skipped", reason: "not low any more" });
    await db.update(beans).set({ inventoryWeightGrams: 90 }).where(eq(beans.id, beanId));
    await db.update(workspaces).set({ settings: { homeRoasting: true, roastedLowStockGrams: null } }).where(eq(workspaces.id, workspaceId));
    expect(await processRoastedLow({ workspaceId, userId }, send)).toEqual({ status: "skipped", reason: "threshold off" });
    await db.update(workspaces).set({ settings: { homeRoasting: true, roastedLowStockGrams: 200 } }).where(eq(workspaces.id, workspaceId));
    await db.update(users).set({ preferences: { greenStockAlerts: false } }).where(eq(users.id, userId));
    expect(await processRoastedLow({ workspaceId, userId }, send)).toEqual({ status: "skipped", reason: "stock alerts off" });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("Web Push devices (docs/api/notifications.md §1b, \"Web Push\")", () => {
  const pushDevice = (label: string, enabled = true) => {
    const endpoint = `https://push.example/${randomUUID()}`;
    return { id: randomUUID(), userId, endpoint, endpointHash: endpointHash(endpoint), p256dh: "p", auth: "a", label, enabled };
  };
  afterEach(() => vi.unstubAllEnvs());
  function vapidOn() {
    vi.stubEnv("VAPID_PUBLIC_KEY", "BPublicKeyForTests");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-key-for-tests");
    vi.stubEnv("VAPID_SUBJECT", "mailto:admin@example.com");
  }

  it("are sent to alongside the channels, only enabled ones, only with VAPID keys", async () => {
    await db.insert(pushSubscriptions).values([pushDevice("Pixel"), pushDevice("Old phone", false)]);
    const send = vi.fn().mockResolvedValue(undefined);
    const push = vi.fn().mockResolvedValue(undefined);
    expect(await processRateReminder({ brewLogId, userId }, send, push)).toMatchObject({ status: "sent", channels: 2 });
    expect(push).not.toHaveBeenCalled(); // no keys: Web Push is off
    vapidOn();
    expect(await processRateReminder({ brewLogId, userId }, send, push)).toEqual({ status: "sent", channels: 3, failed: [] });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toMatchObject({ label: "Pixel" });
    expect(push.mock.calls[0]![1]).toMatchObject({ publicKey: "BPublicKeyForTests", subject: "mailto:admin@example.com" });
    expect(push.mock.calls[0]![2]).toMatchObject({ title: "How was it? Rate your brew" });
  });

  it("a gone subscription is removed; every target failing is still retried", async () => {
    vapidOn();
    const gone = pushDevice("Pixel");
    await db.insert(pushSubscriptions).values(gone);
    const send = vi.fn().mockResolvedValue(undefined);
    const push = vi.fn().mockRejectedValue(new PushGoneError("says the device is no longer subscribed"));
    expect(await processRateReminder({ brewLogId, userId }, send, push)).toEqual({
      status: "sent",
      channels: 2,
      failed: ["push (Pixel): says the device is no longer subscribed"],
    });
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.id, gone.id))).toEqual([]);

    await db.insert(pushSubscriptions).values(pushDevice("Tablet"));
    const none = vi.fn().mockRejectedValue(new NotificationError("answered 503"));
    const refused = vi.fn().mockRejectedValue(new NotificationError("answered 403"));
    await expect(processRateReminder({ brewLogId, userId }, none, refused)).rejects.toThrow(/push \(Tablet\): answered 403/);
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))).toHaveLength(1); // kept: not gone
  });
});
