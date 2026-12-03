import { describe, expect, it } from "vitest";
import { ROASTED_LOW_JOB } from "@barista/shared/jobs";
import { reminderQueue } from "../src/queue.js";
import { newBean, newBrewLog, newUser, newWorkspace } from "./helpers.js";

// docs/api/brew-logs.md §6, "Bean stock"; notifications.md §1b, "Low roasted stock".
async function setup() {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  const stockOf = async (id: string) => ((await owner.agent.get(`${base}/beans`)).body.beans as Array<{ id: string; inventoryWeightGrams: number }>).find((b) => b.id === id)!.inventoryWeightGrams;
  return { owner, ws, base, stockOf };
}

describe("brews use up bean stock", () => {
  it("takes beans in, else the dose; follows edits and deletes; never below 0", async () => {
    const { owner, ws, base, stockOf } = await setup();
    const a = await newBean(owner, ws.id, { inventoryWeightGrams: 250 });
    const b = await newBean(owner, ws.id, { beanName: "Other", inventoryWeightGrams: 100 });

    const brew = await newBrewLog(owner, ws.id, a); // 15 g dose
    expect(await stockOf(a)).toBe(235);
    const weighed = await newBrewLog(owner, ws.id, a, { beanWeightInGrams: 18.4, groundWeightOutGrams: 18 });
    expect(await stockOf(a)).toBe(217); // 18.4 rounds to 18

    expect((await owner.agent.patch(`${base}/brew-logs/${brew}`).send({ actualDoseGrams: 20 })).status).toBe(200);
    expect(await stockOf(a)).toBe(212);
    expect((await owner.agent.patch(`${base}/brew-logs/${brew}`).send({ beanId: b })).status).toBe(200);
    expect([await stockOf(a), await stockOf(b)]).toEqual([232, 80]);
    expect((await owner.agent.patch(`${base}/brew-logs/${brew}`).send({ rating: 4 })).status).toBe(200);
    expect(await stockOf(b)).toBe(80); // nothing about the coffee changed

    expect((await owner.agent.delete(`${base}/brew-logs/${weighed}`)).status).toBe(204);
    expect(await stockOf(a)).toBe(250);

    const empty = await newBean(owner, ws.id, { beanName: "Empty", inventoryWeightGrams: 10 });
    await newBrewLog(owner, ws.id, empty);
    expect(await stockOf(empty)).toBe(0);
  });
});

describe("low roasted stock", () => {
  const lowJobs = async (workspaceId: string) =>
    (await reminderQueue.getJobs(["waiting", "delayed"])).filter((j) => j.name === ROASTED_LOW_JOB && (j.data as { workspaceId?: string }).workspaceId === workspaceId);

  it("tells whoever brewed once when a brew takes the home roasts below the threshold", async () => {
    const { owner, ws, base } = await setup();
    await owner.agent.put("/api/auth/me/notifications/ntfy").send({ config: { topic: "coffee" } });
    await owner.agent.patch(`${base}/settings`).send({ homeRoasting: true, roastedLowStockGrams: 200 });
    const green = (await owner.agent.post(`${base}/green-coffees`).send({ name: "Guji", weightBoughtGrams: 1000 })).body.greenCoffee.id as string;
    const roast = async (roastedGrams: number) => (await owner.agent.post(`${base}/roasts`).send({ greenCoffeeId: green, greenGrams: roastedGrams + 20, roastedGrams, restDays: 0 })).body.roast.beanId as string;
    const first = await roast(120);
    await roast(110); // 230 g of home roasts
    const bought = await newBean(owner, ws.id, { inventoryWeightGrams: 500 });

    await newBrewLog(owner, ws.id, bought); // not a home roast
    await newBrewLog(owner, ws.id, first); // 215 left
    expect(await lowJobs(ws.id)).toHaveLength(0);
    await newBrewLog(owner, ws.id, first); // 200 left: not below
    expect(await lowJobs(ws.id)).toHaveLength(0);
    await newBrewLog(owner, ws.id, first); // 185 left
    expect((await lowJobs(ws.id)).map((j) => j.data)).toEqual([{ workspaceId: ws.id, userId: owner.id }]);
    await newBrewLog(owner, ws.id, first); // already low
    expect(await lowJobs(ws.id)).toHaveLength(1);

    // Off without a threshold.
    await owner.agent.patch(`${base}/settings`).send({ roastedLowStockGrams: null });
    await newBrewLog(owner, ws.id, first);
    expect(await lowJobs(ws.id)).toHaveLength(1);
  });
});
