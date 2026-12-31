import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { brewAnalysisJobId, rateReminderJobId, ROASTED_LOW_JOB, steepReminderJobId } from "@barista/shared/jobs";
import { brewAnalysisQueue, reminderQueue } from "../src/queue.js";
import { addMember, newBean, newBrewer, newBrewLog, newUser, newWorkspace, type TestUser } from "./helpers.js";

// Saving once (EASY-MODE-22; docs/api/brew-logs.md §6, "Saving once").
const brew = { actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 };

async function setup() {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  const beanId = await newBean(owner, ws.id, { inventoryWeightGrams: 250 });
  return { owner, ws, base, url: `${base}/brew-logs`, beanId };
}
const stockOf = async (user: TestUser, base: string, id: string) =>
  ((await user.agent.get(`${base}/beans`)).body.beans as Array<{ id: string; inventoryWeightGrams: number }>).find((b) => b.id === id)!.inventoryWeightGrams;
const savedIds = async (user: TestUser, url: string) => ((await user.agent.get(url)).body.brewLogs as Array<{ id: string }>).map((b) => b.id);
const addChannel = (user: TestUser) => user.agent.put("/api/auth/me/notifications/ntfy").send({ config: { topic: "coffee" } });

describe("EASY-MODE-22: the same brew sent again is saved once", () => {
  it("gives the same answer twice, and one brew", async () => {
    const { owner, base, url, beanId } = await setup();
    const body = { id: randomUUID(), beanId, ...brew, tastingNotes: "Sweet" };
    const first = await owner.agent.post(url).send(body);
    expect(first.status).toBe(201);
    expect(first.body.brewLog.id).toBe(body.id);
    const again = await owner.agent.post(url).send(body);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect(await savedIds(owner, url)).toEqual([body.id]);
    expect(await stockOf(owner, base, beanId)).toBe(235);
  });

  it("saves one brew when copies arrive at the same moment", async () => {
    const { owner, base, url, beanId } = await setup();
    const body = { id: randomUUID(), beanId, ...brew };
    const answers = await Promise.all(Array.from({ length: 5 }, () => owner.agent.post(url).send(body)));
    expect(answers.map((a) => a.status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(answers.map((a) => a.body.brewLog.id))).toEqual(new Set([body.id]));
    expect(await savedIds(owner, url)).toEqual([body.id]);
    expect(await stockOf(owner, base, beanId)).toBe(235);
  });

  it("doesn't change the saved brew when the values differ", async () => {
    const { owner, ws, base, url, beanId } = await setup();
    const id = await newBrewLog(owner, ws.id, beanId, { id: randomUUID() });
    const again = await owner.agent.post(url).send({ id, beanId, ...brew, actualDoseGrams: 20, rating: 4 });
    expect(again.status).toBe(201);
    expect(again.body.brewLog).toMatchObject({ id, actualDoseGrams: 15, rating: null });
    expect(await stockOf(owner, base, beanId)).toBe(235);
  });

  it("gives the brew back when its recipe was deleted in between", async () => {
    const { owner, ws, base, url, beanId } = await setup();
    const brewerId = await newBrewer(owner, ws.id, "Dripper");
    const recipe = await owner.agent.post(`${base}/recipes`).send({ name: "Daily", brewerId, targetDoseGrams: 15, targetWaterGrams: 250 });
    const body = { id: randomUUID(), beanId, recipeId: recipe.body.recipe.id as string, ...brew };
    expect((await owner.agent.post(url).send(body)).status).toBe(201);
    expect((await owner.agent.delete(`${base}/recipes/${body.recipeId}`)).status).toBe(204);
    const again = await owner.agent.post(url).send(body);
    expect(again.status).toBe(201);
    expect(again.body.brewLog.id).toBe(body.id);
  });

  it("sends one low roasted stock notice", async () => {
    const { owner, ws, base, url } = await setup();
    await addChannel(owner);
    await owner.agent.patch(`${base}/settings`).send({ homeRoasting: true, roastedLowStockGrams: 100 });
    const green = (await owner.agent.post(`${base}/green-coffees`).send({ name: "Guji", weightBoughtGrams: 1000 })).body.greenCoffee.id as string;
    const beanId = (await owner.agent.post(`${base}/roasts`).send({ greenCoffeeId: green, greenGrams: 130, roastedGrams: 110, restDays: 0 })).body.roast.beanId as string;
    const body = { id: randomUUID(), beanId, ...brew };
    await owner.agent.post(url).send(body);
    await owner.agent.post(url).send(body);
    const low = (await reminderQueue.getJobs(["waiting", "delayed"])).filter((j) => j.name === ROASTED_LOW_JOB && (j.data as { workspaceId?: string }).workspaceId === ws.id);
    expect(low).toHaveLength(1);
  });

  // The queue is emptied as if the job had run: its fixed id no longer stops a second one.
  it("queues the rating reminder once, also after it was sent", async () => {
    const { owner, url, beanId } = await setup();
    const body = { id: randomUUID(), beanId, ...brew, remindToRate: true };
    const off = { ...body, id: randomUUID() };
    expect((await owner.agent.post(url).send(off)).body.reminder).toBe("off"); // no channel
    expect((await owner.agent.post(url).send(off)).body.reminder).toBe("off");
    await addChannel(owner);
    const first = await owner.agent.post(url).send(body);
    expect(first.body.reminder).toBe("queued");
    expect(await reminderQueue.getJob(rateReminderJobId(body.id))).toBeDefined();
    await reminderQueue.obliterate({ force: true });
    expect((await owner.agent.post(url).send(body)).body).toEqual(first.body);
    expect(await reminderQueue.getJob(rateReminderJobId(body.id))).toBeUndefined();
  });

  it("queues the steep reminder once, also after it was sent", async () => {
    const { owner, url, beanId } = await setup();
    await addChannel(owner);
    const body = { id: randomUUID(), beanId, ...brew, actualTimeSec: 0, steeping: true, steepMinHours: 12, steepMaxHours: 18 };
    const first = await owner.agent.post(url).send(body);
    expect(first.body.steepReminder).toBe("queued");
    expect(await reminderQueue.getJob(steepReminderJobId(body.id))).toBeDefined();
    await reminderQueue.obliterate({ force: true });
    expect((await owner.agent.post(url).send(body)).body).toEqual(first.body);
    expect(await reminderQueue.getJob(steepReminderJobId(body.id))).toBeUndefined();
  });

  it("queues the automatic analysis once, also after it ran", async () => {
    const { owner, base, url, beanId } = await setup();
    await owner.agent.patch(`${base}/settings`).send({ autoAnalyze: true, autoAnalyzeDelayMinutes: 5 });
    const body = { id: randomUUID(), beanId, ...brew, rating: 4 };
    const first = await owner.agent.post(url).send(body);
    expect(first.body.brewLog.analysisDueAt).not.toBeNull();
    expect(await brewAnalysisQueue.getJob(brewAnalysisJobId(body.id))).toBeDefined();
    await brewAnalysisQueue.obliterate({ force: true });
    expect((await owner.agent.post(url).send(body)).body).toEqual(first.body);
    expect(await brewAnalysisQueue.getJob(brewAnalysisJobId(body.id))).toBeUndefined();
  });
});

describe("EASY-MODE-22: an id that can't be used", () => {
  it("refuses another person's or workspace's brew, the same way each time", async () => {
    const { owner, ws, base, url, beanId } = await setup();
    const barista = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    const stranger = await setup();
    const other = await newWorkspace(owner);
    const taken = [
      await newBrewLog(barista, ws.id, beanId), // someone else's, in this workspace
      await newBrewLog(stranger.owner, stranger.ws.id, stranger.beanId), // a workspace the caller isn't in
      await newBrewLog(owner, other.id, await newBean(owner, other.id)), // the caller's own, in another workspace
    ];
    const before = await stockOf(owner, base, beanId);
    for (const id of taken) {
      const res = await owner.agent.post(url).send({ id, beanId, ...brew });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "This id can't be used for a new brew" });
    }
    expect(await savedIds(owner, url)).toEqual([taken[0]]);
    expect(await stockOf(owner, base, beanId)).toBe(before);
  });

  it("must be a UUID, and can't be changed", async () => {
    const { owner, ws, url, beanId } = await setup();
    expect((await owner.agent.post(url).send({ id: "my-brew", beanId, ...brew })).status).toBe(400);
    const id = await newBrewLog(owner, ws.id, beanId);
    expect((await owner.agent.patch(`${url}/${id}`).send({ id: randomUUID() })).status).toBe(400);
  });
});
