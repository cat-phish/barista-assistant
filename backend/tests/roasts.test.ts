import { describe, expect, it } from "vitest";
import { GREEN_LOW_JOB } from "@barista/shared/jobs";
import { reminderQueue } from "../src/queue.js";
import { eq } from "drizzle-orm";
import { workspaces } from "@barista/shared/schema";
import { db } from "../src/db.js";
import { addMember, newUser, newWorkspace } from "./helpers.js";

// The roast log (docs/api/roasts.md §4f).
async function setup() {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  await owner.agent.patch(`${base}/settings`).send({ homeRoasting: true, homeRoasterName: "Garage", restDays: { filter: 5, espresso: 12, omni: 9 } });
  const washed = (await owner.agent.get(`${base}/bean-processes`)).body.processes[0].id as string;
  const green = async (fields: Record<string, unknown> = {}) =>
    (await owner.agent.post(`${base}/green-coffees`).send({ name: "Ethiopia Guji", country: "Ethiopia", originArea: "africa", region: "Guji", producer: "Hambela", altitudeMasl: 2100, varieties: ["74110"], species: ["arabica"], processId: washed, supplier: "Sweet Maria's", priceAmount: 20, priceCurrency: "USD", weightBoughtGrams: 1000, ...fields })).body.greenCoffee.id as string;
  const machine = (await owner.agent.post(`${base}/roasting-machines`).send({ name: "Nano 7" })).body.machine.id as string;
  const roast = (body: Record<string, unknown>) => owner.agent.post(`${base}/roasts`).send(body);
  const greenOf = async (id: string) => (await owner.agent.get(`${base}/green-coffees`)).body.greenCoffees.find((g: { id: string }) => g.id === id);
  const beanOf = async (id: string) => (await owner.agent.get(`${base}/beans`)).body.beans.find((b: { id: string }) => b.id === id);
  return { owner, ws, base, green, machine, roast, greenOf, beanOf, washed };
}

describe("roasts", () => {
  it("INVENTORY-8 uses the home-roast resting container and the new-bean default for active roasts", async () => {
    const { owner, base, green, roast, beanOf } = await setup();
    const add = async (name: string) => (await owner.agent.post(`${base}/containers`).send({ name, weightGrams: 100 })).body.container.id as string;
    const resting = await add("Resting tin");
    const active = await add("Active tin");
    expect((await owner.agent.patch(`${base}/settings`).send({ defaultContainers: { new: active, homeRoastResting: resting } })).status).toBe(200);
    const greenCoffeeId = await green();
    for (const [restDays, containerId] of [[5, resting], [0, active]] as const) {
      const saved = await roast({ greenCoffeeId, greenGrams: 120, roastedGrams: 102, restDays });
      expect(saved.status, JSON.stringify(saved.body)).toBe(201);
      expect(await beanOf(saved.body.roast.beanId)).toMatchObject({ containerId, inventoryWeightGrams: 102 });
    }
  });

  it("saving one creates its bean and takes the green weight off the stock", async () => {
    const { base, green, machine, roast, greenOf, beanOf, washed } = await setup();
    const guji = await green();
    const res = await roast({
      greenCoffeeId: guji,
      machineId: machine,
      roastedAt: "2026-10-20T23:30:00-07:00",
      utcOffsetMinutes: -420,
      greenGrams: 120,
      roastedGrams: 102,
      roastType: "filter",
      detailedRoastLevel: "city_plus",
      chargeTempC: 210.5,
      dropTempC: 205,
      firstCrackSec: 450,
      totalSec: 560,
      notes: " Even ",
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const r = res.body.roast;
    expect(r).toMatchObject({
      greenCoffee: { id: guji, name: "Ethiopia Guji" },
      machine: { id: machine, name: "Nano 7" },
      batchNumber: "1",
      greenStockTakenGrams: 120,
      roastLevel: "medium", // city_plus
      notes: "Even",
    });
    expect((await greenOf(guji)).weightLeftGrams).toBe(880);

    const bean = await beanOf(r.beanId);
    expect(bean).toMatchObject({
      roasterName: "Garage",
      beanName: "Ethiopia Guji",
      processId: washed,
      originArea: "africa",
      country: "Ethiopia",
      region: "Guji",
      producer: "Hambela",
      altitudeMasl: 2100,
      varieties: ["74110"],
      species: ["arabica"],
      greenSupplier: "Sweet Maria's",
      roastDate: "2026-10-20T00:00:00.000Z", // the local date, not UTC's 21st
      roastType: "filter",
      detailedRoastLevel: "city_plus",
      roastLevel: "medium",
      roastWeightLossPercent: 15,
      inventoryWeightGrams: 102,
      bagWeightGrams: 102,
      priceAmount: 2.4, // 120 g of 1000 g for 20
      priceCurrency: "USD",
      batchNumber: "1",
      restingUntil: null, // rested long ago
    });
    expect(r).not.toHaveProperty("restDays");

    // The next one is batch 2; an unknown roast type rests like omni.
    const second = (await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 85 })).body.roast;
    expect(second).toMatchObject({ batchNumber: "2", machine: null, roastType: null });
    const today = new Date();
    const in9 = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 9)).toISOString().slice(0, 10);
    expect((await beanOf(second.beanId)).restingUntil).toBe(in9);
    expect((await (await newUser()).agent.get(`${base}/roasts`)).status).toBe(404); // not a member
  });

  it("lists newest first; takes no more stock than is left", async () => {
    const { owner, base, green, roast, greenOf } = await setup();
    const small = await green({ name: "Small", weightBoughtGrams: 100 });
    const a = (await roast({ greenCoffeeId: small, greenGrams: 80, roastedGrams: 68, roastedAt: "2026-10-01T10:00:00Z" })).body.roast;
    const b = (await roast({ greenCoffeeId: small, greenGrams: 80, roastedGrams: 68, roastedAt: "2026-10-05T10:00:00Z" })).body.roast;
    expect(b.greenStockTakenGrams).toBe(20);
    expect((await greenOf(small)).weightLeftGrams).toBe(0);
    expect((await owner.agent.get(`${base}/roasts`)).body.roasts.map((r: { id: string }) => r.id)).toEqual([b.id, a.id]);
    // Deleting gives back what it took, not more.
    expect((await owner.agent.delete(`${base}/roasts/${b.id}`)).status).toBe(204);
    expect((await greenOf(small)).weightLeftGrams).toBe(20);
    expect((await owner.agent.get(`${base}/roasts/${b.id}`)).status).toBe(404);
  });

  it("refuses weights that don't add up, first crack after the drop, and other workspaces' coffee", async () => {
    const { green, roast } = await setup();
    const guji = await green();
    expect((await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 100 })).body.error).toMatch(/roastedGrams/);
    expect((await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 55 })).body.error).toMatch(/40%/);
    expect((await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 85, firstCrackSec: 600, totalSec: 540 })).body.error).toMatch(/firstCrackSec/);
    expect((await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 85, detailedRoastLevel: "city", roastLevel: "dark" })).status).toBe(400);
    expect((await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 85, roastedAt: "2099-01-01T00:00:00Z" })).status).toBe(400);
    expect((await roast({ greenGrams: 100, roastedGrams: 85 })).status).toBe(400);
    const theirs = await setup();
    const foreignGreen = await theirs.green();
    expect((await roast({ greenCoffeeId: foreignGreen, greenGrams: 100, roastedGrams: 85 })).body.error).toMatch(/greenCoffeeId/);
    expect((await roast({ greenCoffeeId: guji, machineId: theirs.machine, greenGrams: 100, roastedGrams: 85 })).body.error).toMatch(/machineId/);
  });

  it("editing keeps the bean in step and moves the stock", async () => {
    const { owner, base, green, roast, greenOf, beanOf } = await setup();
    const guji = await green();
    const kenya = await green({ name: "Kenya Nyeri", country: "Kenya", region: "Nyeri", priceAmount: null, priceCurrency: null });
    const r = (await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 85, roastedAt: "2026-10-20T10:00:00Z" })).body.roast;
    const url = `${base}/roasts/${r.id}`;
    // The bean was brewed from: its stock moves by the change, not reset.
    await owner.agent.patch(`${base}/beans/${r.beanId}`).send({ inventoryWeightGrams: 70 });

    const more = await owner.agent.patch(url).send({ greenGrams: 150, roastedGrams: 126, detailedRoastLevel: "full_city", roastType: "espresso" });
    expect(more.status, JSON.stringify(more.body)).toBe(200);
    expect(more.body.roast).toMatchObject({ greenStockTakenGrams: 150, roastLevel: "medium" });
    expect((await greenOf(guji)).weightLeftGrams).toBe(850);
    expect(await beanOf(r.beanId)).toMatchObject({ inventoryWeightGrams: 111, bagWeightGrams: 126, roastWeightLossPercent: 16, priceAmount: 3, detailedRoastLevel: "full_city", roastType: "espresso" });

    // Another green coffee: the stock goes back to the first, and the bean is that coffee now.
    const moved = await owner.agent.patch(url).send({ greenCoffeeId: kenya, roastedAt: "2026-10-22T10:00:00Z" });
    expect(moved.body.roast.greenCoffee).toMatchObject({ id: kenya, name: "Kenya Nyeri" });
    expect((await greenOf(guji)).weightLeftGrams).toBe(1000);
    expect((await greenOf(kenya)).weightLeftGrams).toBe(850);
    expect(await beanOf(r.beanId)).toMatchObject({ beanName: "Kenya Nyeri", country: "Kenya", region: "Nyeri", priceAmount: null, roastDate: "2026-10-22T00:00:00.000Z" });

    expect((await owner.agent.patch(url).send({ roastedGrams: 160 })).status).toBe(400);
    expect((await owner.agent.patch(url).send({ firstCrackSec: 500, totalSec: 400 })).status).toBe(400);
    expect((await owner.agent.patch(`${base}/roasts/00000000-0000-4000-8000-000000000000`).send({ notes: "x" })).status).toBe(404);
  });

  it("deleting keeps its bean; deleting what it used unlinks it; usage counts roasts", async () => {
    const { owner, base, green, machine, roast, beanOf } = await setup();
    const guji = await green();
    const r = (await roast({ greenCoffeeId: guji, machineId: machine, greenGrams: 100, roastedGrams: 85 })).body.roast;
    expect((await owner.agent.get(`${base}/roasting-machines/${machine}/usage`)).body).toEqual({ roastCount: 1 });
    expect((await owner.agent.get(`${base}/green-coffees/${guji}/usage`)).body).toEqual({ roastCount: 1 });
    await owner.agent.delete(`${base}/roasting-machines/${machine}`);
    await owner.agent.delete(`${base}/green-coffees/${guji}`);
    const kept = (await owner.agent.get(`${base}/roasts/${r.id}`)).body.roast;
    expect(kept).toMatchObject({ machine: null, greenCoffee: null, greenCoffeeId: null, beanId: r.beanId });
    // Editing still works without its green coffee.
    expect((await owner.agent.patch(`${base}/roasts/${r.id}`).send({ greenGrams: 110 })).body.roast.greenStockTakenGrams).toBe(0);

    await owner.agent.delete(`${base}/beans/${r.beanId}`);
    expect((await owner.agent.get(`${base}/roasts/${r.id}`)).body.roast.beanId).toBeNull();
    const second = (await roast({ greenCoffeeId: await green({ name: "Other" }), greenGrams: 100, roastedGrams: 85 })).body.roast;
    expect((await owner.agent.delete(`${base}/roasts/${second.id}`)).status).toBe(204);
    expect(await beanOf(second.beanId)).toBeDefined();
  });

  it("viewers read only", async () => {
    const { owner, ws, base, green, roast } = await setup();
    const r = (await roast({ greenCoffeeId: await green(), greenGrams: 100, roastedGrams: 85 })).body.roast;
    const viewer = await newUser();
    await addMember(owner, ws.id, viewer, "viewer");
    expect((await viewer.agent.get(`${base}/roasts`)).body.roasts).toHaveLength(1);
    expect((await viewer.agent.post(`${base}/roasts`).send({ greenCoffeeId: r.greenCoffeeId, greenGrams: 10, roastedGrams: 9 })).status).toBe(403);
    expect((await viewer.agent.patch(`${base}/roasts/${r.id}`).send({ notes: "x" })).status).toBe(403);
    expect((await viewer.agent.delete(`${base}/roasts/${r.id}`)).status).toBe(403);
  });
});

// Resting (docs/api/notifications.md §1b, docs/api/roasts.md §4f).
describe("resting roasts", () => {
  const NOTIFY = "/api/auth/me/notifications";
  const lowJobs = async (greenCoffeeId: string) =>
    (await reminderQueue.getJobs(["waiting", "delayed"])).filter((j) => j.name === GREEN_LOW_JOB && (j.data as { greenCoffeeId?: string }).greenCoffeeId === greenCoffeeId);

  it("adds its bean resting until the local roast date + restDays, or active with restDays 0", async () => {
    const { owner, base, green, roast, beanOf } = await setup();
    const guji = await green();
    const now = new Date();
    const res = await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 85, roastType: "filter", roastedAt: now.toISOString(), utcOffsetMinutes: -420 });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).not.toHaveProperty("restReminder");
    const localDay = new Date(now.getTime() - 420 * 60_000);
    const readyOn = new Date(Date.UTC(localDay.getUTCFullYear(), localDay.getUTCMonth(), localDay.getUTCDate() + 5)).toISOString().slice(0, 10);
    const bean = await beanOf(res.body.roast.beanId);
    expect(bean).toMatchObject({ restingUntil: readyOn, restingBy: owner.id, restInBrewPicker: true, restLastRemindedOn: null });
    expect(bean).not.toHaveProperty("roastReadyOn");
    expect((await reminderQueue.getJobs(["delayed"])).filter((j) => j.name === "rest-done")).toEqual([]);

    // Add as active; and the roaster's preference sets the brew picker box.
    const active = (await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 85, restDays: 0 })).body.roast;
    expect((await beanOf(active.beanId)).restingUntil).toBeNull();
    await owner.agent.patch("/api/auth/me/preferences").send({ restingInBrewPickerDefault: false });
    const hidden = (await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 85 })).body.roast;
    expect(await beanOf(hidden.beanId)).toMatchObject({ restInBrewPicker: false });

    // Editing the roast leaves the bean's rest alone; restDays is create-only.
    expect((await owner.agent.patch(`${base}/roasts/${res.body.roast.id}`).send({ restDays: 2 })).status).toBe(400);
    await owner.agent.patch(`${base}/roasts/${res.body.roast.id}`).send({ roastedAt: new Date(now.getTime() - 86_400_000).toISOString() });
    expect((await beanOf(res.body.roast.beanId)).restingUntil).toBe(readyOn);
  });

  it("says what its bean and green coffee have left", async () => {
    const { owner, base, green, roast } = await setup();
    const r = (await roast({ greenCoffeeId: await green({ lowStockGrams: 500 }), greenGrams: 100, roastedGrams: 85 })).body.roast;
    expect(r.greenCoffee).toMatchObject({ weightLeftGrams: 900, lowStockGrams: 500 });
    expect(r.bean).toEqual({ id: r.beanId, inventoryWeightGrams: 85, archived: false, restingUntil: expect.any(String) });
    await owner.agent.patch(`${base}/beans/${r.beanId}`).send({ archived: true });
    expect((await owner.agent.get(`${base}/roasts/${r.id}`)).body.roast.bean.archived).toBe(true);
  });

  it("tells the roaster once when a roast takes the green coffee below its threshold", async () => {
    const { owner, base, green, roast } = await setup();
    await owner.agent.put(`${NOTIFY}/ntfy`).send({ config: { topic: "coffee" } });
    const guji = await green({ lowStockGrams: 500 });
    await roast({ greenCoffeeId: guji, greenGrams: 400, roastedGrams: 340 }); // 600 left
    expect(await lowJobs(guji)).toHaveLength(0);
    const crossing = (await roast({ greenCoffeeId: guji, greenGrams: 200, roastedGrams: 170 })).body.roast; // 400 left
    expect((await lowJobs(guji)).map((j) => j.data)).toEqual([{ greenCoffeeId: guji, userId: crossing.userId }]);
    await roast({ greenCoffeeId: guji, greenGrams: 100, roastedGrams: 85 }); // already low
    expect(await lowJobs(guji)).toHaveLength(1);

    // An edit that takes it below again counts too; with alerts off it doesn't.
    const other = await green({ name: "Kenya", lowStockGrams: 500 });
    const r = (await roast({ greenCoffeeId: other, greenGrams: 400, roastedGrams: 340 })).body.roast;
    await owner.agent.patch(`${base}/roasts/${r.id}`).send({ greenGrams: 600, roastedGrams: 510 });
    expect(await lowJobs(other)).toHaveLength(1);
    await owner.agent.patch("/api/auth/me/preferences").send({ greenStockAlerts: false });
    const third = await green({ name: "Brazil", lowStockGrams: 500 });
    await roast({ greenCoffeeId: third, greenGrams: 600, roastedGrams: 510 });
    expect(await lowJobs(third)).toHaveLength(0);
  });
});

describe("a roast without an offset (CLAUDE.md rule 16)", () => {
  it("is saved with the workspace zone's, so its bean's roast date is that zone's day", async () => {
    const { ws, green, roast, beanOf } = await setup();
    await db.update(workspaces).set({ settings: { timeZone: "Pacific/Auckland", homeRoasting: true, homeRoasterName: "Garage" } }).where(eq(workspaces.id, ws.id));
    const res = await roast({ greenCoffeeId: await green(), greenGrams: 100, roastedGrams: 85, roastType: "filter", roastedAt: "2026-11-01T20:00:00.000Z" });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.roast.utcOffsetMinutes).toBe(780);
    expect((await beanOf(res.body.roast.beanId)).roastDate).toMatch(/^2026-11-02/);
  });
});
