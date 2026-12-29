import { describe, expect, it } from "vitest";
import { newBrewer, menuAdd, menuSection, newBean, newUser, newWorkspace, type TestUser, addMember } from "./helpers.js";

// Grinder details (§3b), brewers (§3) and brewers on brew logs (§6).

async function setup(): Promise<{ owner: TestUser; ws: { id: string; slug: string } }> {
  const owner = await newUser("owner");
  return { owner, ws: await newWorkspace(owner) };
}

describe("grinder details", () => {
  it("are optional, validated, and the range is a pair", async () => {
    const { owner, ws } = await setup();
    const base = `/api/workspaces/${ws.id}/grinders`;
    const details = { adjustment: "stepped", settingMin: 0, settingMax: 40, stepSize: 1, usualAdjustment: 2, burrType: "conical", burrSizeMm: 39, power: "manual" };
    const created = await owner.agent.post(base).send({ name: "C40", ...details });
    expect(created.status).toBe(201);
    expect(created.body.grinder).toMatchObject({ name: "C40", notes: null, ...details, archivedAt: null });
    expect((await owner.agent.post(base).send({ name: "Plain" })).body.grinder).toMatchObject({ adjustment: null, settingMin: null, usualAdjustment: null, power: null });

    expect((await owner.agent.post(base).send({ name: "A", adjustment: "dial" })).status).toBe(400);
    expect((await owner.agent.post(base).send({ name: "B", settingMin: 0 })).status).toBe(400); // one end
    expect((await owner.agent.post(base).send({ name: "C", settingMin: 10, settingMax: 5 })).status).toBe(400);
    expect((await owner.agent.post(base).send({ name: "D", stepSize: 0 })).status).toBe(400);
    expect((await owner.agent.post(base).send({ name: "D", usualAdjustment: 0 })).status).toBe(400);
    expect((await owner.agent.post(base).send({ name: "D", usualAdjustment: 0.125 })).status).toBe(400);
    expect((await owner.agent.post(base).send({ name: "E", burrSizeMm: 5 })).status).toBe(400);

    const url = `${base}/${created.body.grinder.id}`;
    expect((await owner.agent.patch(url).send({ settingMax: 30 })).status).toBe(400);
    expect((await owner.agent.patch(url).send({ settingMin: 0.5, settingMax: 30.25 })).body.grinder).toMatchObject({ settingMin: 0.5, settingMax: 30.25 });
    expect((await owner.agent.patch(url).send({ settingMin: null })).body.grinder).toMatchObject({ settingMin: null, settingMax: null, stepSize: 1 });
    expect((await owner.agent.patch(url).send({ usualAdjustment: 0.5 })).body.grinder).toMatchObject({ usualAdjustment: 0.5 });
    expect((await owner.agent.patch(url).send({ usualAdjustment: null })).body.grinder).toMatchObject({ usualAdjustment: null });
  });
});

describe("brewers", () => {
  it("espresso capabilities default to none and are limited to the known values; archive like grinders", async () => {
    const { owner, ws } = await setup();
    const base = `/api/workspaces/${ws.id}/brewers`;
    const plain = await owner.agent.post(base).send({ name: "Gaggia Classic", kind: "espresso" });
    expect(plain.body.brewer).toEqual({
      id: expect.any(String),
      name: "Gaggia Classic",
      kind: "espresso",
      methodId: expect.any(String),
      notes: null,
      preinfusion: "none",
      flowControl: "none",
      pressureControl: "none",
      finishOffsetSec: null,
      startTrigger: null,
      groundsRetention: null,
      defaultVesselId: null,
      archivedAt: null,
      createdAt: expect.any(String),
    });
    const lm = await owner.agent.post(base).send({ name: "Linea Mini", kind: "espresso", preinfusion: "manual", flowControl: "manual" });
    expect(lm.body.brewer).toMatchObject({ preinfusion: "manual", flowControl: "manual", pressureControl: "none" });
    expect((await owner.agent.post(base).send({ name: "X", preinfusion: "sometimes" })).status).toBe(400);
    expect((await owner.agent.post(base).send({ name: "linea mini" })).status).toBe(409);

    const url = `${base}/${lm.body.brewer.id}`;
    expect((await owner.agent.patch(url).send({ pressureControl: "programmable" })).body.brewer.pressureControl).toBe("programmable");
    expect((await owner.agent.patch(url).send({ archived: true })).body.brewer.archivedAt).not.toBeNull();
    const list = await owner.agent.get(base);
    expect(list.body.brewers.map((m: { name: string }) => m.name).at(-1)).toBe("Linea Mini"); // archived last
    expect((await owner.agent.patch(url).send({ archived: false })).body.brewer.archivedAt).toBeNull();
  });

  it("finish offset: optional whole seconds -60 to 60, nullable (docs/api/brewers.md §3)", async () => {
    const { owner, ws } = await setup();
    const base = `/api/workspaces/${ws.id}/brewers`;
    const oxo = await owner.agent.post(base).send({ name: "OXO", finishOffsetSec: 4 });
    expect(oxo.status).toBe(201);
    expect(oxo.body.brewer.finishOffsetSec).toBe(4);
    const url = `${base}/${oxo.body.brewer.id}`;
    expect((await owner.agent.patch(url).send({ finishOffsetSec: 60 })).body.brewer.finishOffsetSec).toBe(60);
    expect((await owner.agent.patch(url).send({ finishOffsetSec: -60 })).body.brewer.finishOffsetSec).toBe(-60);
    expect((await owner.agent.patch(url).send({ finishOffsetSec: null })).body.brewer.finishOffsetSec).toBeNull();
    for (const bad of [61, -61, 2.5, "4"]) {
      expect((await owner.agent.post(base).send({ name: `Bad ${bad}`, finishOffsetSec: bad })).status, JSON.stringify(bad)).toBe(400);
      expect((await owner.agent.patch(url).send({ finishOffsetSec: bad })).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("SCALE-START-7: start trigger: one of the four, nullable, kept when the kind changes", async () => {
    const { owner, ws } = await setup();
    const base = `/api/workspaces/${ws.id}/brewers`;
    const oxo = await owner.agent.post(base).send({ name: "OXO", startTrigger: "lift" });
    expect(oxo.status).toBe(201);
    expect(oxo.body.brewer.startTrigger).toBe("lift");
    const url = `${base}/${oxo.body.brewer.id}`;
    for (const startTrigger of ["button", "pour", "either", null, "lift"]) {
      expect((await owner.agent.patch(url).send({ startTrigger })).body.brewer.startTrigger, `${startTrigger}`).toBe(startTrigger);
    }
    expect((await owner.agent.patch(url).send({ kind: "espresso" })).body.brewer).toMatchObject({ kind: "espresso", startTrigger: "lift" });
    for (const bad of ["drop", "", 1, true]) {
      expect((await owner.agent.post(base).send({ name: `Bad ${bad}`, startTrigger: bad })).status, JSON.stringify(bad)).toBe(400);
      expect((await owner.agent.patch(url).send({ startTrigger: bad })).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("grounds retention: optional g/g 0.3-3.5, 2 decimals, nullable (docs/api/brewers.md §3)", async () => {
    const { owner, ws } = await setup();
    const base = `/api/workspaces/${ws.id}/brewers`;
    const oxo = await owner.agent.post(base).send({ name: "OXO", groundsRetention: 1.1 });
    expect(oxo.status).toBe(201);
    expect(oxo.body.brewer.groundsRetention).toBe(1.1);
    const url = `${base}/${oxo.body.brewer.id}`;
    expect((await owner.agent.patch(url).send({ groundsRetention: 2.25 })).body.brewer.groundsRetention).toBe(2.25);
    expect((await owner.agent.patch(url).send({ groundsRetention: null })).body.brewer.groundsRetention).toBeNull();
    for (const bad of [0.2, 3.6, 1.125, "1"]) {
      expect((await owner.agent.post(base).send({ name: `Bad ${bad}`, groundsRetention: bad })).status, JSON.stringify(bad)).toBe(400);
      expect((await owner.agent.patch(url).send({ groundsRetention: bad })).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("viewers can't change brewers", async () => {
    const { owner, ws } = await setup();
    const viewer = await newUser();
    await addMember(owner, ws.id, viewer, "viewer");
    expect((await viewer.agent.get(`/api/workspaces/${ws.id}/brewers`)).status).toBe(200);
    expect((await viewer.agent.post(`/api/workspaces/${ws.id}/brewers`).send({ name: "M" })).status).toBe(403);
  });
});

describe("brewers on the menu", () => {
  it("show under the item's name, and not once archived", async () => {
    const { owner, ws } = await setup();
    const base = `/api/workspaces/${ws.id}/brewers`;
    const lm = (await owner.agent.post(base).send({ name: "Linea Mini", kind: "espresso" })).body.brewer.id;
    const latte = (await owner.agent.post(`/api/workspaces/${ws.id}/drinks`).send({ name: "Latte", kind: "espresso" })).body.drink.id;
    const section = await menuSection(owner, ws.id, "Espresso");
    await menuAdd(owner, ws.id, section, { itemType: "brewer", brewerId: lm, name: "Espresso shot" });
    await menuAdd(owner, ws.id, section, { itemType: "drink", drinkId: latte });
    await owner.agent.patch(`/api/workspaces/${ws.id}`).send({ isPublicMenuEnabled: true });
    const menu = async () => (await owner.agent.get(`/api/public/menu/${ws.slug}`)).body.sections.flatMap((s: { items: unknown[] }) => s.items);
    expect(await menu()).toEqual([
      expect.objectContaining({ type: "brewer", name: "Espresso shot", method: "Espresso" }),
      expect.objectContaining({ type: "drink", name: "Latte", method: "Espresso" }),
    ]);
    await owner.agent.patch(`${base}/${lm}`).send({ archived: true });
    expect((await menu()).map((i: { name: string }) => i.name)).toEqual(["Latte"]);
  });
});

describe("brewers on brew logs", () => {
  it("a log records its recipe's brewer; brewers brews used can only be archived", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const lm = (await owner.agent.post(`/api/workspaces/${ws.id}/brewers`).send({ name: "Linea Mini", kind: "espresso" })).body.brewer.id as string;
    const recipes = `/api/workspaces/${ws.id}/recipes`;
    // Look the brewers up first: an await inside .send() runs another request mid-request.
    const v60 = await newBrewer(owner, ws.id, "V60");
    const shot = (await owner.agent.post(recipes).send({ name: "S", brewerId: lm, targetDoseGrams: 18, expectedYieldGrams: 36 })).body.recipe.id;
    const filter = (await owner.agent.post(recipes).send({ name: "F", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250 })).body.recipe.id;
    const base = `/api/workspaces/${ws.id}/brew-logs`;

    const ok = await owner.agent.post(base).send({ beanId: bean, recipeId: shot, actualDoseGrams: 18, actualYieldGrams: 36, actualTimeSec: 28 });
    expect(ok.status).toBe(201);
    expect(ok.body.brewLog).toMatchObject({ brewerId: lm, brewer: { id: lm, name: "Linea Mini", kind: "espresso" } });
    expect((await owner.agent.post(base).send({ beanId: bean, recipeId: shot, machineId: lm, actualDoseGrams: 18, actualYieldGrams: 36, actualTimeSec: 28 })).status).toBe(400);
    expect((await owner.agent.post(base).send({ beanId: bean, actualDoseGrams: 18, actualWaterGrams: 250, actualTimeSec: 28 })).body.brewLog.brewer).toBeNull();

    // A new recipe brings its brewer; other edits keep it.
    const url = `${base}/${ok.body.brewLog.id}`;
    expect((await owner.agent.patch(url).send({ rating: 4 })).body.brewLog.brewerId).toBe(lm);
    const moved = await owner.agent.patch(url).send({ recipeId: filter, actualWaterGrams: 250, actualYieldGrams: null });
    expect(moved.body.brewLog).toMatchObject({ brewerId: v60, brewer: { name: "V60" } });
    await owner.agent.patch(url).send({ recipeId: shot, actualWaterGrams: null, actualYieldGrams: 36 });

    // Deleting the brewer takes its recipe; the brew stays, unlinked from both.
    const brewer = `/api/workspaces/${ws.id}/brewers/${lm}`;
    expect((await owner.agent.get(`${brewer}/usage`)).body).toMatchObject({ recipeCount: 1, brewLogCount: 1 });
    expect((await owner.agent.delete(brewer)).status).toBe(204);
    expect((await owner.agent.get(`${recipes}/${shot}`)).status).toBe(404);
    expect((await owner.agent.get(url)).body.brewLog).toMatchObject({ brewerId: null, brewer: null, recipeId: null, recipe: null });
  });
});
