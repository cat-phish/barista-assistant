import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as schema from "@barista/shared/schema";
import { db } from "../src/db.js";
import { eq } from "drizzle-orm";
import { addMember, newBrewer, newBean, newBrewLog, newUser, newWorkspace, styleId } from "./helpers.js";

describe("stats (docs/api/stats.md §11)", () => {
  it("sends compact brew rows with ids, the method and style, tools and problems", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}`;
    const c40 = (await owner.agent.post(`${base}/grinders`).send({ name: "C40" })).body.grinder.id as string;
    const [v60, pourOver] = [await newBrewer(owner, ws.id, "V60"), await styleId(owner, ws.id, "filter", "pour_over")];
    const recipe = (await owner.agent.post(`${base}/recipes`).send({ name: "House V60", brewerId: v60, styleId: pourOver, targetDoseGrams: 15, targetWaterGrams: 250, expectedFinishMinSec: 165, expectedFinishMaxSec: 195 })).body.recipe.id as string;
    const tools = (await owner.agent.get(`${base}/prep-tools`)).body.tools as Array<{ id: string; name: string }>;
    const problems = (await owner.agent.get(`${base}/brew-problems`)).body.problems as Array<{ id: string; name: string }>;
    const rdt = tools.find((t) => t.name === "RDT")!.id;
    const fast = problems.find((p) => p.name === "Fast drawdown")!.id;
    const bean = await newBean(owner, ws.id);
    const log = await newBrewLog(owner, ws.id, bean, {
      recipeId: recipe,
      grinderId: c40,
      actualGrindSetting: 21,
      beanWeightInGrams: 15.3,
      groundWeightOutGrams: 15,
      actualYieldGrams: 220,
      tdsPercent: 1.38,
      toolIds: [rdt],
      problemIds: [fast],
      rating: 4,
      tastingNotes: "Sweet",
    });

    const res = await owner.agent.get(`${base}/stats`);
    expect(res.status).toBe(200);
    const method = (res.body.lookups.brewers as Array<{ id: string; methodId: string }>).find((b) => b.id === v60)!.methodId;
    expect(res.body.brews).toEqual([
      expect.objectContaining({
        id: log,
        userId: owner.id,
        beanId: bean,
        recipeId: recipe,
        brewerId: v60,
        methodId: method,
        styleId: pourOver,
        brewsLike: "pour_over",
        grinderId: c40,
        toolIds: [rdt],
        problemIds: [fast],
        doseGrams: 15,
        waterGrams: 250,
        yieldGrams: 220,
        grindSetting: 21,
        beanWeightInGrams: 15.3,
        groundWeightOutGrams: 15,
        tdsPercent: 1.38,
        rating: 4,
      }),
    ]);
    expect(res.body.brews[0]).not.toHaveProperty("tastingNotes");
    expect(res.body.lookups.recipes).toEqual([{ id: recipe, name: "House V60", expectedFinishMinSec: 165, expectedFinishMaxSec: 195, createdAt: expect.any(String) }]);
    expect(res.body.lookups.methods).toContainEqual({ id: method, name: expect.any(String) });
    expect(res.body.lookups.tools).toContainEqual({ id: rdt, name: "RDT" });
    expect(res.body.lookups.problems).toContainEqual({ id: fast, name: "Fast drawdown" });
  });

  it("GRIND-DIAL-16: each grinder carries its dial, and a brew's setting stays the total clicks", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}`;
    const k6 = (await owner.agent.post(`${base}/grinders`).send({ name: "K6", dialStyle: "turns", clicksPerTurn: 60 })).body.grinder.id as string;
    await newBrewLog(owner, ws.id, await newBean(owner, ws.id), { grinderId: k6, actualGrindSetting: 162 });
    const res = await owner.agent.get(`${base}/stats`);
    expect(res.body.lookups.grinders).toEqual([{ id: k6, name: "K6", dialStyle: "turns", clicksPerTurn: 60, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false }]);
    expect(res.body.brews).toMatchObject([{ grinderId: k6, grindSetting: 162 }]);
  });

  it("says who each brew was for, and who drank a batch's servings (backlog 67)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}`;
    const sam = (await owner.agent.post(`${base}/guests`).send({ name: "Sam" })).body.guest.id as string;
    const v60 = await newBrewer(owner, ws.id, "V60");
    const coldStyle = await styleId(owner, ws.id, "filter", "cold_brew");
    const cold = (await owner.agent.post(`${base}/recipes`).send({ name: "Fridge", brewerId: v60, styleId: coldStyle, targetDoseGrams: 40, targetWaterGrams: 400 })).body.recipe.id as string;
    const bean = await newBean(owner, ws.id);
    const mine = await newBrewLog(owner, ws.id, bean);
    const shared = await newBrewLog(owner, ws.id, bean, { guestIds: [sam], unnamedGuests: 1 });
    const batch = await newBrewLog(owner, ws.id, bean, { recipeId: cold, actualDoseGrams: 40, actualWaterGrams: 400, actualYieldGrams: 310 });
    await owner.agent.post(`${base}/brew-logs/${batch}/servings`).send({ concentrateGrams: 100, timestamp: "2026-11-01T10:00:00.000Z" });
    await owner.agent.post(`${base}/brew-logs/${batch}/servings`).send({ concentrateGrams: 50, guestId: sam, timestamp: "2026-11-01T11:00:00.000Z" });

    const res = await owner.agent.get(`${base}/stats`);
    const row = (id: string) => (res.body.brews as Array<{ id: string }>).find((b) => b.id === id);
    expect(row(mine)).toMatchObject({ forMe: true, guestIds: [], unnamedGuests: 0, servings: [] });
    expect(row(shared)).toMatchObject({ forMe: true, guestIds: [sam], unnamedGuests: 1, servings: [] });
    expect(row(batch)).toMatchObject({
      servings: [
        { guestId: null, forGuest: false, concentrateGrams: 100 },
        { guestId: sam, forGuest: true, concentrateGrams: 50 },
      ],
    });
    expect(res.body.lookups.guests).toEqual([{ id: sam, name: "Sam" }]);
  });

  it("sends the flavors picked on each brew, by label (backlog 65)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const bean = await newBean(owner, ws.id);
    const picked = await newBrewLog(owner, ws.id, bean, { flavors: ["fruity.citrus.lemon", "sweet"] });
    const plain = await newBrewLog(owner, ws.id, bean);
    const res = await owner.agent.get(`/api/workspaces/${ws.id}/stats`);
    const row = (id: string) => (res.body.brews as Array<{ id: string; flavors: string[] }>).find((b) => b.id === id)!;
    expect([...row(picked).flavors].sort()).toEqual(["Lemon", "Sweet"]);
    expect(row(plain).flavors).toEqual([]);
  });

  it("sends each brew's quick tastes (F-EASY-MODE)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const bean = await newBean(owner, ws.id);
    const picked = await newBrewLog(owner, ws.id, bean, { quickTastes: ["too_sour", "too_weak"] });
    const plain = await newBrewLog(owner, ws.id, bean);
    const brews = (await owner.agent.get(`/api/workspaces/${ws.id}/stats`)).body.brews as Array<{ id: string; quickTastes: string[] | null }>;
    expect(brews.find((b) => b.id === picked)!.quickTastes).toEqual(["too_sour", "too_weak"]);
    expect(brews.find((b) => b.id === plain)!.quickTastes).toBeNull();
  });

  it("sends each brewer's typed retention and its latest measured brews, whatever the filters", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}`;
    const [v60, press] = [await newBrewer(owner, ws.id, "V60"), await newBrewer(owner, ws.id, "Aeropress")];
    expect((await owner.agent.patch(`${base}/brewers/${v60}`).send({ groundsRetention: 2.2 })).status).toBe(200);
    const pressRecipe = (await owner.agent.post(`${base}/recipes`).send({ name: "Pressed", brewerId: press, targetDoseGrams: 22, targetWaterGrams: 100 })).body.recipe.id as string;
    const bean = await newBean(owner, ws.id);
    await newBrewLog(owner, ws.id, bean, { recipeId: pressRecipe, timestamp: "2026-10-01T08:00:00.000Z", actualDoseGrams: 22, actualWaterGrams: 100, actualYieldGrams: 78 });
    await newBrewLog(owner, ws.id, bean, { recipeId: pressRecipe, timestamp: "2026-10-02T08:00:00.000Z", actualDoseGrams: 22, actualWaterGrams: 100, actualYieldGrams: 80 });
    await newBrewLog(owner, ws.id, bean, { recipeId: pressRecipe, timestamp: "2026-10-03T08:00:00.000Z", actualDoseGrams: 22, actualWaterGrams: 100 }); // not measured

    const res = await owner.agent.get(`${base}/stats?from=2026-10-03`);
    expect(res.status).toBe(200);
    const list = res.body.lookups.brewers as Array<{ id: string; groundsRetention: number | null; measured: unknown[] }>;
    expect(list.find((b) => b.id === v60)).toMatchObject({ groundsRetention: 2.2, measured: [] });
    expect(list.find((b) => b.id === press)).toMatchObject({
      groundsRetention: null,
      measured: [
        { doseGrams: 22, waterGrams: 100, iceGrams: null, yieldGrams: 80 },
        { doseGrams: 22, waterGrams: 100, iceGrams: null, yieldGrams: 78 },
      ],
    });
  });

  it("gives each brew the style it was brewed as, kept when its recipe is restyled", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}`;
    const v60 = await newBrewer(owner, ws.id, "V60");
    const [cold, pourOver] = [await styleId(owner, ws.id, "filter", "cold_brew"), await styleId(owner, ws.id, "filter", "pour_over")];
    const recipe = (await owner.agent.post(`${base}/recipes`).send({ name: "Fridge", brewerId: v60, styleId: cold, targetDoseGrams: 40, targetWaterGrams: 400 })).body.recipe.id as string;
    await newBrewLog(owner, ws.id, await newBean(owner, ws.id), { recipeId: recipe, actualDoseGrams: 40, actualWaterGrams: 400 });
    expect((await owner.agent.patch(`${base}/recipes/${recipe}`).send({ styleId: pourOver })).status).toBe(200);
    const res = await owner.agent.get(`${base}/stats`);
    expect(res.body.brews[0]).toMatchObject({ styleId: cold, brewsLike: "cold_brew" });
  });

  it("filters by local date, bean, recipe, brewer and mine; leaves steeping brews out", async () => {
    const owner = await newUser("owner");
    const barista = await newUser("barista");
    const ws = await newWorkspace(owner);
    await addMember(owner, ws.id, barista, "barista");
    const base = `/api/workspaces/${ws.id}`;
    const v60 = await newBrewer(owner, ws.id, "V60");
    const recipe = (await owner.agent.post(`${base}/recipes`).send({ name: "R", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250 })).body.recipe.id as string;
    const [a, b] = [await newBean(owner, ws.id), await newBean(owner, ws.id, { beanName: "Other" })];
    // 03:30 UTC on the 21st is still the 20th in PDT.
    const late = await newBrewLog(owner, ws.id, a, { timestamp: "2026-10-21T03:30:00.000Z", utcOffsetMinutes: -420, recipeId: recipe });
    const next = await newBrewLog(barista, ws.id, b, { timestamp: "2026-10-21T15:00:00.000Z", utcOffsetMinutes: -420 });
    await newBrewLog(owner, ws.id, a, { timestamp: "2026-10-21T16:00:00.000Z", steeping: true, actualTimeSec: 0 });

    const ids = async (q: string) => ((await owner.agent.get(`${base}/stats?${q}`)).body.brews as Array<{ id: string }>).map((r) => r.id);
    expect(await ids("")).toEqual([late, next]);
    expect(await ids("from=2026-10-20&to=2026-10-20")).toEqual([late]);
    expect(await ids("from=2026-10-21")).toEqual([next]);
    expect(await ids(`beanId=${b}`)).toEqual([next]);
    expect(await ids(`recipeId=${recipe}`)).toEqual([late]);
    expect(await ids(`brewerId=${v60}`)).toEqual([late]);
    expect(await ids("mine=1")).toEqual([late]);

    expect((await owner.agent.get(`${base}/stats?from=2026-10-22&to=2026-10-21`)).status).toBe(400);
    expect((await owner.agent.get(`${base}/stats?from=yesterday`)).status).toBe(400);
    expect((await owner.agent.get(`${base}/stats?beanId=nope`)).status).toBe(400);
  });

  it("sends every bean with its freezes, photo count, price and stock, whatever the filters", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}`;
    const bean = await newBean(owner, ws.id, { country: "Colombia, Ethiopia", priceAmount: 22.5, priceCurrency: "USD", bagWeightGrams: 340, inventoryWeightGrams: 120, purchaseDate: "2026-10-03" });
    const other = await newBean(owner, ws.id, { beanName: "Unbrewed" });
    expect((await owner.agent.post(`${base}/beans/${bean}/freeze`).send({ date: "2026-10-05" })).status).toBe(200);
    await db.insert(schema.beanPhotos).values([0, 1].map((position) => ({ id: randomUUID(), beanId: bean, position, width: 10, height: 10 })));
    await owner.agent.patch(`${base}/beans/${other}`).send({ archived: true });

    const res = await owner.agent.get(`${base}/stats?beanId=${other}&from=2026-01-01`);
    expect(res.body.brews).toEqual([]);
    // Added in the same second, so in either order.
    expect(res.body.beans).toHaveLength(2);
    expect(res.body.beans).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: bean,
        country: "Colombia, Ethiopia",
        decaf: false,
        priceAmount: 22.5,
        priceCurrency: "USD",
        bagWeightGrams: 340,
        inventoryWeightGrams: 120,
        purchaseDate: "2026-10-03",
        archivedAt: null,
        freezes: [{ frozenOn: "2026-10-05", thawedOn: null }],
        photoCount: 2,
      }),
      expect.objectContaining({ id: other, freezes: [], photoCount: 0, archivedAt: expect.any(String) }),
    ]));
  });

  it("any member can read, viewers included; others get 404 and see nothing", async () => {
    const owner = await newUser("owner");
    const viewer = await newUser("viewer");
    const stranger = await newUser("stranger");
    const ws = await newWorkspace(owner);
    await addMember(owner, ws.id, viewer, "viewer");
    await newBrewLog(owner, ws.id, await newBean(owner, ws.id));

    const url = `/api/workspaces/${ws.id}/stats`;
    const seen = await viewer.agent.get(url);
    expect(seen.status).toBe(200);
    expect(seen.body.brews).toHaveLength(1);
    expect((await stranger.agent.get(url)).status).toBe(404);

    // A brew in the stranger's own workspace doesn't show up in the other one.
    const theirs = await newWorkspace(stranger);
    await newBrewLog(stranger, theirs.id, await newBean(stranger, theirs.id));
    expect((await owner.agent.get(url)).body.brews).toHaveLength(1);
  });
});

describe("stats days follow the workspace's time zone (CLAUDE.md rule 16)", () => {
  it("a brew without its own offset is dated by the workspace zone, and sent with that zone's offset", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    await db.update(schema.workspaces).set({ settings: { timeZone: "Pacific/Auckland" } }).where(eq(schema.workspaces.id, ws.id));
    const bean = await newBean(owner, ws.id);
    const log = await newBrewLog(owner, ws.id, bean, { timestamp: "2026-11-01T20:00:00.000Z" }); // 2 Nov, 09:00 in Auckland
    await db.update(schema.brewLogs).set({ utcOffsetMinutes: null }).where(eq(schema.brewLogs.id, log));
    const on = async (day: string) => (await owner.agent.get(`/api/workspaces/${ws.id}/stats?from=${day}&to=${day}`)).body.brews as Array<{ id: string; utcOffsetMinutes: number }>;
    expect(await on("2026-11-01")).toEqual([]);
    expect(await on("2026-11-02")).toEqual([expect.objectContaining({ id: log, utcOffsetMinutes: 780 })]);
    // The Journal's date filter agrees.
    const journal = async (day: string) => ((await owner.agent.get(`/api/workspaces/${ws.id}/brew-logs?from=${day}&to=${day}`)).body.brewLogs as Array<{ id: string }>).map((b) => b.id);
    expect(await journal("2026-11-01")).toEqual([]);
    expect(await journal("2026-11-02")).toEqual([log]);
  });
});
