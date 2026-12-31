import { describe, expect, it } from "vitest";
import request from "supertest";
import { brewAnalysisJobId } from "@barista/shared/jobs";
import { brewLogs } from "@barista/shared/schema";
import { eq, sql } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { app } from "../src/app.js";
import { db } from "../src/db.js";
import { brewAnalysisQueue } from "../src/queue.js";
import { addMember, newBrewer, menuAdd, menuSection, newBean, newBrewLog, newUser, newWorkspace, type TestUser, processId } from "./helpers.js";

async function setup(): Promise<{ owner: TestUser; ws: { id: string; slug: string }; v60: string }> {
  const owner = await newUser("owner");
  const ws = await newWorkspace(owner);
  return { owner, ws, v60: await newBrewer(owner, ws.id, "V60") };
}

describe("brewers", () => {
  it("rename: case-only allowed, duplicates refused, recipes follow the new name", async () => {
    const { owner, ws, v60 } = await setup();
    await newBrewer(owner, ws.id, "Espresso", "espresso");
    const base = `/api/workspaces/${ws.id}/brewers`;
    const recipe = await owner.agent.post(`/api/workspaces/${ws.id}/recipes`).send({ name: "R", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250 });

    expect((await owner.agent.patch(`${base}/${v60}`).send({ name: "v60" })).status).toBe(200);
    expect((await owner.agent.patch(`${base}/${v60}`).send({ name: "espresso" })).status).toBe(409);
    expect((await owner.agent.patch(`${base}/${v60}`).send({ name: "  Hario V60 " })).body.brewer.name).toBe("Hario V60");

    const recipes = await owner.agent.get(`/api/workspaces/${ws.id}/recipes`);
    expect(recipes.body.recipes[0]).toMatchObject({ id: recipe.body.recipe.id, brewer: { id: v60, name: "Hario V60" } });
  });

  it("usage counts the recipes a delete takes with it; the delete removes them", async () => {
    const { owner, ws, v60 } = await setup();
    const recipes = `/api/workspaces/${ws.id}/recipes`;
    await owner.agent.post(recipes).send({ name: "R", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250 });
    const url = `/api/workspaces/${ws.id}/brewers/${v60}`;
    expect((await owner.agent.get(`${url}/usage`)).body).toEqual({ recipeCount: 1, brewLogCount: 0, menuItemCount: 0 });
    expect((await owner.agent.delete(url)).status).toBe(204);
    expect((await owner.agent.get(recipes)).body.recipes).toEqual([]);
    expect((await owner.agent.get(`${url}/usage`)).status).toBe(404);
  });
});

describe("beans and recipes", () => {
  it("decimals are JSON numbers; too many decimal places are rejected, not rounded", async () => {
    const { owner, ws, v60 } = await setup();
    const base = `/api/workspaces/${ws.id}/recipes`;
    const ok = await owner.agent.post(base).send({ name: "R", brewerId: v60, targetDoseGrams: 18.5, targetWaterGrams: 250, targetTempC: 93.5 });
    expect(ok.body.recipe).toMatchObject({ targetDoseGrams: 18.5, targetWaterGrams: 250, targetTempC: 93.5 });
    expect((await owner.agent.post(base).send({ name: "R", brewerId: v60, targetDoseGrams: 15.123, targetWaterGrams: 250 })).status).toBe(400);
    expect((await owner.agent.post(base).send({ name: "R", brewerId: v60, targetDoseGrams: "15", targetWaterGrams: 250 })).status).toBe(400);
  });

  it("recipe steps are validated, and a brewer from another workspace is refused", async () => {
    const { owner, ws, v60 } = await setup();
    const other = await newUser();
    const otherWs = await newWorkspace(other);
    const foreign = await newBrewer(other, otherWs.id, "V60");
    const base = `/api/workspaces/${ws.id}/recipes`;
    const steps = [
      { stepType: "bloom", durationSec: 45, targetWaterGrams: 50 },
      { stepType: "pour", durationSec: 30, targetWaterGrams: 40 }, // pour-to goes down
    ];
    expect((await owner.agent.post(base).send({ name: "R", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250, steps })).status).toBe(400);
    expect((await owner.agent.post(base).send({ name: "R", brewerId: foreign, targetDoseGrams: 15, targetWaterGrams: 250 })).status).toBe(400);
  });

  it("PATCH changes only the fields sent", async () => {
    const { owner, ws } = await setup();
    const washed = await processId(owner, ws.id, "washed");
    const bean = await newBean(owner, ws.id, { processId: washed, roastDate: "2026-10-01", inventoryWeightGrams: 250 });
    const res = await owner.agent.patch(`/api/workspaces/${ws.id}/beans/${bean}`).send({ beanName: "Renamed" });
    expect(res.body.bean).toMatchObject({ beanName: "Renamed", processId: washed, inventoryWeightGrams: 250, roastDate: "2026-10-01T00:00:00.000Z" });
  });

  it("roast level is optional, limited to ROAST_LEVELS, and can be cleared", async () => {
    const { owner, ws } = await setup();
    const base = `/api/workspaces/${ws.id}/beans`;
    const bean = await newBean(owner, ws.id, { roastLevel: "medium_light" });
    expect((await owner.agent.get(base)).body.beans[0].roastLevel).toBe("medium_light");
    expect((await owner.agent.patch(`${base}/${bean}`).send({ roastLevel: "very dark" })).status).toBe(400);
    expect((await owner.agent.patch(`${base}/${bean}`).send({ roastLevel: null })).body.bean.roastLevel).toBeNull();
    expect((await owner.agent.get(base)).body.beans[0].roastLevel).toBeNull();
    expect((await owner.agent.post(base).send({ roasterName: "A", beanName: "B" })).body.bean.roastLevel).toBeNull();
  });

  it("deleting a bean with brew logs needs ?deleteBrewLogs=true", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    await newBrewLog(owner, ws.id, bean);
    const refused = await owner.agent.delete(`/api/workspaces/${ws.id}/beans/${bean}`);
    expect(refused.status).toBe(409);
    expect(refused.body.brewLogCount).toBe(1);
    expect((await owner.agent.delete(`/api/workspaces/${ws.id}/beans/${bean}?deleteBrewLogs=true`)).status).toBe(204);
    expect((await owner.agent.get(`/api/workspaces/${ws.id}/brew-logs`)).body.total).toBe(0);
  });
});

describe("brew logs", () => {
  it("rejects timestamps in the future but allows backdating", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    const brew = { beanId: bean, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 };
    const future = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    expect((await owner.agent.post(base).send({ ...brew, timestamp: future })).status).toBe(400);
    expect((await owner.agent.post(base).send({ ...brew, timestamp: "2026-10-01T08:00:00-07:00" })).body.brewLog.timestamp).toBe("2026-10-01T15:00:00.000Z");
  });

  it("keeps how far the step temps moved (docs/api/brew-logs.md §6)", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    const brew = { beanId: bean, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 };
    expect((await owner.agent.post(base).send(brew)).body.brewLog.stepTempShiftC).toBeNull();
    const made = await owner.agent.post(base).send({ ...brew, stepTempShiftC: -1.5 });
    expect(made.body.brewLog.stepTempShiftC).toBe(-1.5);
    expect((await owner.agent.get(`${base}/${made.body.brewLog.id}`)).body.brewLog.stepTempShiftC).toBe(-1.5);
    expect((await owner.agent.patch(`${base}/${made.body.brewLog.id}`).send({ actualTempC: 90 })).body.brewLog.stepTempShiftC).toBe(-1.5);
    for (const bad of [101, -101, 1.55]) expect((await owner.agent.post(base).send({ ...brew, stepTempShiftC: bad })).status, String(bad)).toBe(400);
  });

  it("keeps a copy of the recipe as brewed, for the AI only (docs/api/brew-logs.md §6, \"Recipe copy\")", async () => {
    const { owner, ws, v60 } = await setup();
    const bean = await newBean(owner, ws.id);
    const recipes = `/api/workspaces/${ws.id}/recipes`;
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    const steps = [
      { stepType: "bloom", durationSec: 45, targetWaterGrams: 50, targetTempC: 85 },
      { stepType: "pour", durationSec: 90, targetWaterGrams: 250, tempOffsetC: -1, kettleSetC: 92, pourStyle: "laminar", noteAfter: "Close switch" },
    ];
    const house = (await owner.agent.post(recipes).send({ name: "House", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250, targetTempC: 94, steps })).body.recipe.id;
    const other = (await owner.agent.post(recipes).send({ name: "Other", brewerId: v60, targetDoseGrams: 18, targetWaterGrams: 300 })).body.recipe.id;
    const copyOf = async (id: string) => (await db.select({ c: brewLogs.recipeCopy }).from(brewLogs).where(eq(brewLogs.id, id)))[0]?.c ?? null;

    const made = await owner.agent.post(base).send({ beanId: bean, recipeId: house, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 });
    const id = made.body.brewLog.id as string;
    expect(made.body.brewLog).not.toHaveProperty("recipeCopy");
    expect((await owner.agent.get(`${base}/${id}`)).body.brewLog).not.toHaveProperty("recipeCopy");
    expect((await owner.agent.get(base)).body.brewLogs[0]).not.toHaveProperty("recipeCopy");
    const copy = await copyOf(id);
    expect(copy).toMatchObject({ name: "House", brewer: "V60", methodKind: "filter", targetDoseGrams: 15, targetTempC: 94 });
    expect(copy).not.toHaveProperty("stepTempsFollowBrew"); // STEP-TEMPS-19: only old copies have it
    expect(copy?.steps.map((s) => [s.stepOrder, s.stepType, s.targetTempC])).toEqual([[1, "bloom", 85], [2, "pour", null]]);
    expect(copy?.steps[1]).toMatchObject({ tempOffsetC: -1, kettleOffsetC: null, kettleSetC: 92, pourStyle: "laminar", pourRateGs: null, noteBefore: null, noteAfter: "Close switch" });

    // Editing the recipe, or other fields of the brew, leaves the copy as brewed.
    await owner.agent.patch(`${recipes}/${house}`).send({ targetDoseGrams: 20, steps: [{ stepType: "pour", durationSec: 120, targetWaterGrams: 250, targetTempC: 96 }] });
    await owner.agent.patch(`${base}/${id}`).send({ rating: 4 });
    expect(await copyOf(id)).toEqual(copy);

    // Re-sending the same recipeId keeps the copy as brewed.
    expect((await owner.agent.patch(`${base}/${id}`).send({ recipeId: house, rating: 5 })).status).toBe(200);
    expect(await copyOf(id)).toEqual(copy);

    // A different recipeId takes a fresh copy; none clears it.
    await owner.agent.patch(`${base}/${id}`).send({ recipeId: other });
    expect(await copyOf(id)).toMatchObject({ name: "Other", targetDoseGrams: 18, steps: [] });
    await owner.agent.patch(`${base}/${id}`).send({ recipeId: null });
    expect(await copyOf(id)).toBeNull();
    const plain = await owner.agent.post(base).send({ beanId: bean, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 });
    expect(await copyOf(plain.body.brewLog.id)).toBeNull();
  });

  it("GRIND-DIAL-6, 17: a grind setting is whole clicks from 0 to 9999 on a dial with turns, and comes with the dial", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const logs = `/api/workspaces/${ws.id}/brew-logs`;
    const addGrinder = async (body: object) => (await owner.agent.post(`/api/workspaces/${ws.id}/grinders`).send(body).expect(201)).body.grinder.id as string;
    const k6 = await addGrinder({ name: "K6", dialStyle: "turns", clicksPerTurn: 60 });
    const plain = await addGrinder({ name: "C40" });
    const body = { beanId: bean, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 180 };
    const log = (grinderId: string | null, actualGrindSetting: number | null) => owner.agent.post(logs).send({ ...body, grinderId, actualGrindSetting });

    for (const bad of [2.42, -1, 10000]) {
      const refused = await log(k6, bad);
      expect(refused.status, String(bad)).toBe(400);
      expect(refused.body.error).toMatch(/^actualGrindSetting/);
    }
    for (const good of [0, 162, 9999, null]) expect((await log(k6, good)).status, String(good)).toBe(201);
    const saved = (await log(k6, 162)).body.brewLog;
    expect(saved).toMatchObject({ actualGrindSetting: 162, grinder: { id: k6, name: "K6", dialStyle: "turns", clicksPerTurn: 60, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false } });
    // A plain number, and no grinder at all, take decimals as before.
    const onPlain = (await log(plain, 2.42)).body.brewLog;
    expect(onPlain).toMatchObject({ actualGrindSetting: 2.42, grinder: { dialStyle: "plain", clicksPerTurn: null } });
    expect((await log(null, 2.42)).body.brewLog).toMatchObject({ actualGrindSetting: 2.42, grinder: null });

    // PATCH checks the brew after the change, and only when it touches the setting or the grinder.
    const patch = (id: string, change: object) => owner.agent.patch(`${logs}/${id}`).send(change);
    expect((await patch(saved.id, { actualGrindSetting: 2.42 })).body.error).toMatch(/^actualGrindSetting/);
    expect((await patch(onPlain.id, { grinderId: k6 })).body.error).toMatch(/^actualGrindSetting/);
    expect((await patch(onPlain.id, { grinderId: k6, actualGrindSetting: 163 })).body.brewLog).toMatchObject({ actualGrindSetting: 163, grinder: { id: k6 } });
    await db.update(brewLogs).set({ actualGrindSetting: 2.75 }).where(eq(brewLogs.id, saved.id)); // an old setting left alone (GRIND-DIAL-24)
    expect((await patch(saved.id, { rating: 4 })).body.brewLog).toMatchObject({ rating: 4, actualGrindSetting: 2.75 });
  });

  it("records the device's UTC offset for the local brew date", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    const brew = { beanId: bean, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 };
    const created = await owner.agent.post(base).send({ ...brew, utcOffsetMinutes: -420 });
    expect(created.body.brewLog.utcOffsetMinutes).toBe(-420);
    expect((await owner.agent.post(base).send(brew)).body.brewLog.utcOffsetMinutes).toBeNull();
    for (const utcOffsetMinutes of [841, -721, 1.5, "60"]) {
      expect((await owner.agent.post(base).send({ ...brew, utcOffsetMinutes })).status, String(utcOffsetMinutes)).toBe(400);
    }
  });

  it("lists newest first with filters and paging", async () => {
    const { owner, ws } = await setup();
    const a = await newBean(owner, ws.id);
    const b = await newBean(owner, ws.id, { beanName: "Other" });
    for (const day of ["01", "03", "02"]) await newBrewLog(owner, ws.id, a, { timestamp: `2026-10-${day}T08:00:00Z` });
    await newBrewLog(owner, ws.id, b, { timestamp: "2026-10-04T08:00:00Z" });
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    const forA = await owner.agent.get(`${base}?beanId=${a}`);
    expect(forA.body.total).toBe(3);
    expect(forA.body.brewLogs.map((l: { timestamp: string }) => l.timestamp.slice(8, 10))).toEqual(["03", "02", "01"]);
    const page = await owner.agent.get(`${base}?limit=1&offset=1`);
    expect(page.body).toMatchObject({ total: 4, brewLogs: [{ beanId: a }] });
    expect((await owner.agent.get(`${base}?limit=500`)).status).toBe(400);
  });

  it("narrows to a range of the brews' local dates, a brewer, and your own", async () => {
    const { owner, ws, v60 } = await setup();
    const bean = await newBean(owner, ws.id);
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    const recipe = await owner.agent.post(`/api/workspaces/${ws.id}/recipes`).send({ name: "R", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250 });
    // 2026-10-02 at 23:30 local in UTC-7 is the 3rd in UTC.
    const lateLocal = await newBrewLog(owner, ws.id, bean, { timestamp: "2026-10-03T06:30:00Z", utcOffsetMinutes: -420 });
    const third = await newBrewLog(owner, ws.id, bean, { timestamp: "2026-10-03T08:00:00Z", recipeId: recipe.body.recipe.id });
    const fifth = await newBrewLog(owner, ws.id, bean, { timestamp: "2026-10-05T08:00:00Z" });
    const ids = async (qs: string) => {
      const res = await owner.agent.get(`${base}?${qs}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return (res.body.brewLogs as Array<{ id: string }>).map((l) => l.id);
    };
    expect(await ids("from=2026-10-03&to=2026-10-03")).toEqual([third]);
    expect(await ids("to=2026-10-02")).toEqual([lateLocal]);
    expect(await ids("from=2026-10-03")).toEqual([fifth, third]);
    expect(await ids(`brewerId=${v60}`)).toEqual([third]);
    expect((await owner.agent.get(`${base}?from=2026-10-05&to=2026-10-01`)).status).toBe(400);

    const barista = await newUser("barista");
    await addMember(owner, ws.id, barista, "barista");
    const theirs = await newBrewLog(barista, ws.id, bean, { timestamp: "2026-10-06T08:00:00Z" });
    expect((await barista.agent.get(`${base}?mine=1`)).body.brewLogs.map((l: { id: string }) => l.id)).toEqual([theirs]);
    expect(await ids("mine=1")).toEqual([fifth, third, lateLocal]);
  });
});

describe("quick tastes (docs/api/brew-logs.md §6)", () => {
  const brew = (beanId: string) => ({ beanId, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 });

  it("EASY-MODE-24: takes one side of each pair, or Just right alone", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    for (const good of [["just_right"], ["too_sour", "not_bitter_enough", "too_sweet", "too_weak"]]) {
      const made = await owner.agent.post(base).send({ ...brew(bean), quickTastes: good });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(made.body.brewLog.quickTastes).toEqual(good);
    }
    const id = await newBrewLog(owner, ws.id, bean);
    const bad = [["too_sour", "not_sour_enough"], ["too_bitter", "not_bitter_enough"], ["too_sweet", "not_sweet_enough"], ["too_strong", "too_weak"], ["just_right", "too_weak"], ["too_weak", "too_weak"], ["too_salty"], "too_weak"];
    for (const quickTastes of bad) {
      expect((await owner.agent.post(base).send({ ...brew(bean), quickTastes })).status, `POST ${quickTastes}`).toBe(400);
      expect((await owner.agent.patch(`${base}/${id}`).send({ quickTastes })).status, `PATCH ${quickTastes}`).toBe(400);
    }
  });

  it("EASY-MODE-42: an edit that doesn't send them keeps them; [] is stored as null", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    const stored = async (id: string) => (await db.select({ q: brewLogs.quickTastes }).from(brewLogs).where(eq(brewLogs.id, id)))[0]!.q;
    const id = await newBrewLog(owner, ws.id, bean, { quickTastes: ["too_weak"] });
    expect((await owner.agent.patch(`${base}/${id}`).send({ tastingNotes: "Thin" })).body.brewLog.quickTastes).toEqual(["too_weak"]);
    expect((await owner.agent.get(`${base}/${id}`)).body.brewLog.quickTastes).toEqual(["too_weak"]);
    expect((await owner.agent.patch(`${base}/${id}`).send({ quickTastes: [] })).body.brewLog.quickTastes).toBeNull();
    expect(await stored(id)).toBeNull();
    expect(await stored(await newBrewLog(owner, ws.id, bean, { quickTastes: [] }))).toBeNull();
    expect((await owner.agent.get(`${base}/${await newBrewLog(owner, ws.id, bean)}`)).body.brewLog.quickTastes).toBeNull();
  });

  it("EASY-MODE-32: a brew with only quick tastes is still unrated, in the filter and for automatic analysis", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    expect((await owner.agent.patch(`/api/workspaces/${ws.id}/settings`).send({ autoAnalyze: true })).status).toBe(200);
    const id = await newBrewLog(owner, ws.id, bean, { quickTastes: ["just_right"] });
    const listed = (await owner.agent.get(`${base}?status=unrated`)).body.brewLogs as Array<{ id: string }>;
    expect(listed.map((l) => l.id)).toEqual([id]);
    expect(await brewAnalysisQueue.getJob(brewAnalysisJobId(id))).toBeUndefined();
    expect((await owner.agent.patch(`${base}/${id}`).send({ quickTastes: ["too_weak"] })).status).toBe(200);
    expect(await brewAnalysisQueue.getJob(brewAnalysisJobId(id))).toBeUndefined();
  });
});

describe("finishing a cold brew (docs/api/brew-logs.md §6)", () => {
  it("EASY-MODE-33, 34: a steeping brew is finished with its time alone, and can be set back to steeping", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id, { inventoryWeightGrams: 250 });
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    const stock = async () => (await owner.agent.get(`/api/workspaces/${ws.id}/beans`)).body.beans[0].inventoryWeightGrams;
    const listed = async (status: string) => ((await owner.agent.get(`${base}?status=${status}`)).body.brewLogs as Array<{ id: string }>).map((l) => l.id);
    const id = await newBrewLog(owner, ws.id, bean, { steeping: true, actualTimeSec: 0 });
    expect(await stock()).toBe(235);

    const finished = await owner.agent.patch(`${base}/${id}`).send({ steeping: false, actualTimeSec: 59_400 });
    expect(finished.status).toBe(200);
    expect(finished.body.brewLog).toMatchObject({ steeping: false, actualTimeSec: 59_400, actualYieldGrams: null });
    expect(await listed("steeping")).toEqual([]);

    const undone = await owner.agent.patch(`${base}/${id}`).send({ steeping: true, actualTimeSec: 0 });
    expect(undone.status).toBe(200);
    expect(undone.body.brewLog).toMatchObject({ steeping: true, actualTimeSec: 0 });
    expect(await listed("steeping")).toEqual([id]);
    expect(await listed("unrated")).toEqual([]);
    expect(await stock()).toBe(235);

    expect((await owner.agent.patch(`${base}/${id}`).send({ steeping: false, actualTimeSec: 7 * 24 * 3600 })).status).toBe(200);
    expect((await owner.agent.patch(`${base}/${id}`).send({ steeping: false, actualTimeSec: 7 * 24 * 3600 + 1 })).status).toBe(400);
  });
});

describe("suggestions and analysis", () => {
  it("analyze queues one job per brew log, and repeat requests reuse it", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const log = await newBrewLog(owner, ws.id, bean);
    const first = await owner.agent.post(`/api/brew-logs/${log}/analyze`);
    const second = await owner.agent.post(`/api/brew-logs/${log}/analyze`);
    expect(first.status).toBe(202);
    expect(second.body.jobId).toBe(first.body.jobId);
    expect(first.body.jobId).toBe(brewAnalysisJobId(log));

    const job = await brewAnalysisQueue.getJob(first.body.jobId);
    expect(job?.data).toEqual({ brewLogId: log });
    expect(job?.opts).toMatchObject({ attempts: 3, removeOnComplete: true, removeOnFail: true });
    expect(await brewAnalysisQueue.getWaitingCount()).toBe(1);
  });

  it("a one-off note goes with the job (docs/api/auth.md §1c)", async () => {
    const { owner, ws } = await setup();
    const log = await newBrewLog(owner, ws.id, await newBean(owner, ws.id));
    expect((await owner.agent.post(`/api/brew-logs/${log}/analyze`).send({ note: "x".repeat(501) })).status).toBe(400);
    expect((await owner.agent.post(`/api/brew-logs/${log}/analyze`).send({ note: "  I drank it with milk  " })).status).toBe(202);
    expect((await brewAnalysisQueue.getJob(brewAnalysisJobId(log)))?.data).toEqual({ brewLogId: log, note: "I drank it with milk" });
  });

  it("a workspace that keeps unrated brews from the AI refuses to analyze one (llm-contract.md §9)", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const unrated = await newBrewLog(owner, ws.id, bean);
    const rated = await newBrewLog(owner, ws.id, bean, { rating: 4 });
    await owner.agent.patch(`/api/workspaces/${ws.id}/settings`).send({ aiHidden: ["analyzeUnrated"] });

    const refused = await owner.agent.post(`/api/brew-logs/${unrated}/analyze`);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatch(/Rate this brew first/);
    expect((await owner.agent.post(`/api/brew-logs/${rated}/analyze`)).status).toBe(202);

    await owner.agent.patch(`/api/workspaces/${ws.id}/settings`).send({ aiHidden: [] });
    expect((await owner.agent.post(`/api/brew-logs/${unrated}/analyze`)).status).toBe(202);
  });

  it("suggestions can be rated useful or not, by who can analyze the brew (docs/api/analysis.md §8)", async () => {
    const { owner, ws } = await setup();
    const viewer = await newUser();
    await addMember(owner, ws.id, viewer, "viewer");
    const bean = await newBean(owner, ws.id);
    const log = await newBrewLog(owner, ws.id, bean);
    const other = await newBrewLog(owner, ws.id, bean);
    const { db } = await import("../src/db.js");
    const { llmAnalyses } = await import("@barista/shared/schema");
    const id = crypto.randomUUID();
    await db.insert(llmAnalyses).values({ id, brewLogId: log, reasoning: "r", suggestedGrindDelta: "finer", suggestedTempDelta: 0, model: "m", promptVersion: "v" });
    const url = `/api/brew-logs/${log}/analyses/${id}/feedback`;

    expect((await owner.agent.put(url).send({ helpful: true })).body).toEqual({ helpful: true, feedbackReason: null });
    const stored = (await owner.agent.get(`/api/workspaces/${ws.id}/brew-logs/${log}`)).body.brewLog.latestAnalysis;
    expect(stored).toMatchObject({ helpful: true, ratedAt: expect.any(String), model: "m", promptVersion: "v", feedbackBy: owner.id });
    // A reason, for learned preferences (docs/api/auth.md §1d).
    expect((await owner.agent.put(url).send({ helpful: false, reason: " Finer never helps " })).body).toEqual({ helpful: false, feedbackReason: "Finer never helps" });
    expect((await owner.agent.put(url).send({ helpful: false, reason: "x".repeat(301) })).status).toBe(400);
    expect((await owner.agent.put(url).send({ helpful: null })).status).toBe(200);
    expect((await owner.agent.get(`/api/workspaces/${ws.id}/brew-logs/${log}`)).body.brewLog.latestAnalysis).toMatchObject({ helpful: null, ratedAt: null, feedbackBy: null, feedbackReason: null });
    // Learn about me off: no new ratings.
    await owner.agent.patch("/api/auth/me/preferences").send({ learnAboutMe: false });
    expect((await owner.agent.put(url).send({ helpful: true })).status).toBe(409);
    await owner.agent.patch("/api/auth/me/preferences").send({ learnAboutMe: true });

    expect((await owner.agent.put(url).send({ helpful: "yes" })).status).toBe(400);
    expect((await viewer.agent.put(url).send({ helpful: false })).status).toBe(403);
    expect((await owner.agent.put(`/api/brew-logs/${other}/analyses/${id}/feedback`).send({ helpful: false })).status).toBe(404); // another brew's
  });

  it("what was sent is read on its own, by any member (docs/api/analysis.md §8c)", async () => {
    const { owner, ws } = await setup();
    const viewer = await newUser();
    const outsider = await newUser();
    await addMember(owner, ws.id, viewer, "viewer");
    const bean = await newBean(owner, ws.id);
    const log = await newBrewLog(owner, ws.id, bean);
    const other = await newBrewLog(owner, ws.id, bean);
    const { db } = await import("../src/db.js");
    const { llmAnalyses } = await import("@barista/shared/schema");
    const sent = { sections: ["core", "end"], system: "You are an expert.", input: { brew: { rating: 4 } } };
    const id = crypto.randomUUID();
    const older = crypto.randomUUID();
    await db.insert(llmAnalyses).values([
      { id: older, brewLogId: log, reasoning: "old", suggestedGrindDelta: "finer", suggestedTempDelta: 0, createdAt: new Date(Date.now() - 60_000), request: { ...sent, system: "legacy custom prompt" } },
      { id, brewLogId: log, reasoning: "r", suggestedGrindDelta: "finer", suggestedTempDelta: 0, request: { ...sent, redactionVersion: 1 } },
    ]);

    const latest = (await owner.agent.get(`/api/workspaces/${ws.id}/brew-logs/${log}`)).body.brewLog.latestAnalysis;
    expect(latest).toMatchObject({ id, hasRequest: true });
    expect(latest).not.toHaveProperty("request");
    expect((await viewer.agent.get(`/api/brew-logs/${log}/analyses/${id}/request`)).body).toEqual({ request: sent });
    expect((await viewer.agent.get(`/api/brew-logs/${log}/analyses/${older}/request`)).body).toEqual({ request: null });
    expect((await owner.agent.get(`/api/brew-logs/${other}/analyses/${id}/request`)).status).toBe(404); // another brew's
    expect((await outsider.agent.get(`/api/brew-logs/${log}/analyses/${id}/request`)).status).toBe(404);
  });

  it("migration 0148: deletes saved AI requests from before redaction, keeping the rows", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const log = await newBrewLog(owner, ws.id, bean);
    const { db } = await import("../src/db.js");
    const { llmAnalyses, parameterSuggestions } = await import("@barista/shared/schema");
    const sent = { sections: ["core"], system: "s", input: {} };
    // legacy, another version, current, none
    const requests = [sent, { ...sent, redactionVersion: 0 as 1 }, { ...sent, redactionVersion: 1 as const }, null];
    await db.insert(llmAnalyses).values(requests.map((request) => ({ id: crypto.randomUUID(), brewLogId: log, reasoning: "r", suggestedGrindDelta: "finer" as const, suggestedTempDelta: 0, request })));
    await db.insert(parameterSuggestions).values(requests.map((request) => ({ id: crypto.randomUUID(), beanId: bean, source: "bean" as const, maxBrews: 5, request })));
    const migration = readFileSync(new URL("../drizzle/0148_redact_old_ai_requests.sql", import.meta.url), "utf8");
    for (const statement of migration.split("--> statement-breakpoint")) await db.execute(sql.raw(statement));
    for (const rows of [
      await db.select({ request: llmAnalyses.request }).from(llmAnalyses).where(eq(llmAnalyses.brewLogId, log)),
      await db.select({ request: parameterSuggestions.request }).from(parameterSuggestions).where(eq(parameterSuggestions.beanId, bean)),
    ]) {
      expect(rows).toHaveLength(4);
      expect(rows.flatMap((r) => (r.request ? [r.request.redactionVersion] : []))).toEqual([1]);
    }
  });

  it("viewers can't analyze; outsiders can't tell whether a log exists", async () => {
    const { owner, ws } = await setup();
    const viewer = await newUser();
    const outsider = await newUser();
    await addMember(owner, ws.id, viewer, "viewer");
    const bean = await newBean(owner, ws.id);
    const log = await newBrewLog(owner, ws.id, bean);
    const fake = "00000000-0000-4000-8000-000000000000";

    expect((await viewer.agent.post(`/api/brew-logs/${log}/analyze`)).status).toBe(403);
    const real = await outsider.agent.post(`/api/brew-logs/${log}/analyze`);
    const missing = await outsider.agent.post(`/api/brew-logs/${fake}/analyze`);
    expect([real.status, missing.status]).toEqual([404, 404]);
    expect(real.body).toEqual(missing.body);
    expect(await brewAnalysisQueue.getWaitingCount()).toBe(0);
  });
});

describe("public menu", () => {
  it("shows the builder's menu, only when enabled, only at the exact slug", async () => {
    const { owner, ws } = await setup();
    const menu = `/api/public/menu/${ws.slug}`;
    await newBean(owner, ws.id, { beanName: "Shown" });
    await newBean(owner, ws.id, { beanName: "Hidden", showOnPublicMenu: false });
    const foamId = (await owner.agent.post(`/api/workspaces/${ws.id}/ingredients`).send({ name: "Orange cold foam", ingredientType: "foam" })).body.ingredient.id;
    const drinks = `/api/workspaces/${ws.id}/drinks`;
    const atlas = (await owner.agent.post(drinks).send({ name: "The Atlas", description: "V60 with orange cold foam", kind: "filter", ingredients: [{ ingredientId: foamId, amountValue: 40, amountUnit: "g" }] })).body.drink.id;
    await owner.agent.post(drinks).send({ name: "Not placed", kind: "filter" });
    const specialty = await menuSection(owner, ws.id, "Specialty");
    await menuAdd(owner, ws.id, specialty, { itemType: "drink", drinkId: atlas, showIngredients: true });
    await menuAdd(owner, ws.id, specialty, { itemType: "beans" });

    expect((await request(app).get(menu)).status).toBe(404); // not enabled yet
    await owner.agent.patch(`/api/workspaces/${ws.id}`).send({ isPublicMenuEnabled: true });
    const res = await request(app).get(menu);
    expect(res.status).toBe(200);
    // Only placed items; names of ingredients only, no recipe details.
    expect(res.body.sections).toEqual([
      {
        name: "Specialty",
        description: null,
        items: [
          { type: "drink", id: atlas, name: "The Atlas", description: "V60 with orange cold foam", method: "Filter", variantOf: null, ingredients: ["Orange cold foam"], price: null, sizes: null, available: true },
          { type: "beans", fields: expect.any(Array), beans: [expect.objectContaining({ beanName: "Shown" })] },
        ],
      },
    ]);
    expect(res.body.recipes).toBeUndefined();
    expect((await request(app).get(menu.toUpperCase().replace("/API/PUBLIC/MENU/", "/api/public/menu/"))).status).toBe(404);
  });
});
