import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addMember, newBrewer, newBean, newBrewLog, newUser, newWorkspace, styleId } from "./helpers.js";

// docs/api/brew-servings.md §6c
describe("brew servings", () => {
  async function setup() {
    const owner = await newUser("owner");
    const barista = await newUser("barista");
    const other = await newUser("barista2");
    const viewer = await newUser("viewer");
    const ws = await newWorkspace(owner);
    await addMember(owner, ws.id, barista, "barista");
    await addMember(owner, ws.id, other, "barista");
    await addMember(owner, ws.id, viewer, "viewer");
    const base = `/api/workspaces/${ws.id}`;
    const v60 = await newBrewer(owner, ws.id, "V60");
    const recipe = async (name: string, style: string) => {
      const id = await styleId(owner, ws.id, "filter", style);
      return (await owner.agent.post(`${base}/recipes`).send({ name, brewerId: v60, styleId: id, targetDoseGrams: 40, targetWaterGrams: 400 })).body.recipe.id as string;
    };
    const [cold, pourOver] = [await recipe("Fridge", "cold_brew"), await recipe("Daily", "pour_over")];
    const bean = await newBean(owner, ws.id);
    const batch = await newBrewLog(owner, ws.id, bean, { recipeId: cold, actualDoseGrams: 40, actualWaterGrams: 400, actualYieldGrams: 310 });
    const url = `${base}/brew-logs/${batch}/servings`;
    return { owner, barista, other, viewer, ws, base, bean, cold, pourOver, batch, url };
  }

  it("logs, lists (oldest first), edits and deletes servings, working out the ratio", async () => {
    const { owner, url, base, batch } = await setup();
    const first = await owner.agent.post(url).send({ concentrateGrams: 120, diluentGrams: 120, timestamp: "2026-11-01T10:00:00.000Z", rating: 4, tastingNotes: " Rich ", flavors: ["sweet"] });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.serving).toMatchObject({
      concentrateGrams: 120,
      diluentGrams: 120,
      dilutedWith: "water",
      dilutionRatio: 1,
      rating: 4,
      tastingNotes: "Rich",
      flavors: [{ key: "sweet", label: expect.any(String) }],
      loggedBy: { id: owner.id, email: owner.email },
    });
    const neat = await owner.agent.post(url).send({ concentrateGrams: 80, diluentGrams: 0, dilutedWith: "milk", timestamp: "2026-10-31T10:00:00.000Z" });
    expect(neat.body.serving).toMatchObject({ diluentGrams: 0, dilutedWith: null, dilutionRatio: null, rating: null, flavors: [] });

    const list = (await owner.agent.get(url)).body.servings as Array<{ id: string }>;
    expect(list.map((s) => s.id)).toEqual([neat.body.serving.id, first.body.serving.id]);
    const log = (await owner.agent.get(`${base}/brew-logs/${batch}`)).body.brewLog;
    expect(log).toMatchObject({ servingCount: 2, pouredGrams: 200, batchFinishedAt: null });

    const edited = await owner.agent.patch(`${url}/${first.body.serving.id}`).send({ diluentGrams: 180, dilutedWith: "milk", flavors: [] });
    expect(edited.body.serving).toMatchObject({ diluentGrams: 180, dilutedWith: "milk", dilutionRatio: 1.5, flavors: [] });
    expect((await owner.agent.patch(`${url}/${first.body.serving.id}`).send({})).status).toBe(400);
    expect((await owner.agent.delete(`${url}/${neat.body.serving.id}`)).status).toBe(204);
    expect((await owner.agent.get(url)).body.servings).toHaveLength(1);
  });

  it("only pours from a finished long batch that's still open", async () => {
    const { owner, base, bean, cold, pourOver, url, batch } = await setup();
    const daily = await newBrewLog(owner, base.split("/")[3]!, bean, { recipeId: pourOver });
    expect((await owner.agent.post(`${base}/brew-logs/${daily}/servings`).send({ concentrateGrams: 50 })).status).toBe(409);
    expect((await owner.agent.put(`${base}/brew-logs/${daily}/batch`).send({ finished: true })).status).toBe(409);
    const steeping = await newBrewLog(owner, base.split("/")[3]!, bean, { recipeId: cold, actualDoseGrams: 40, actualWaterGrams: 400, actualTimeSec: 0, steeping: true });
    expect((await owner.agent.post(`${base}/brew-logs/${steeping}/servings`).send({ concentrateGrams: 50 })).status).toBe(409);

    const done = await owner.agent.put(`${base}/brew-logs/${batch}/batch`).send({ finished: true });
    expect(done.status).toBe(200);
    expect(done.body.brewLog.batchFinishedAt).toEqual(expect.any(String));
    expect((await owner.agent.post(url).send({ concentrateGrams: 50 })).status).toBe(409);
    const reopened = await owner.agent.put(`${base}/brew-logs/${batch}/batch`).send({ finished: false });
    expect(reopened.body.brewLog.batchFinishedAt).toBeNull();
    expect((await owner.agent.post(url).send({ concentrateGrams: 50 })).status).toBe(201);
  });

  it("any barista pours and finishes; a serving is changed by its logger or an owner; viewers read", async () => {
    const { owner, barista, other, viewer, base, batch, url } = await setup();
    const mine = (await barista.agent.post(url).send({ concentrateGrams: 100 })).body.serving.id as string;
    expect((await other.agent.patch(`${url}/${mine}`).send({ rating: 2 })).status).toBe(403);
    expect((await other.agent.delete(`${url}/${mine}`)).status).toBe(403);
    expect((await barista.agent.patch(`${url}/${mine}`).send({ rating: 3 })).status).toBe(200);
    expect((await owner.agent.patch(`${url}/${mine}`).send({ rating: 5 })).body.serving.rating).toBe(5);
    expect((await viewer.agent.get(url)).status).toBe(200);
    expect((await viewer.agent.post(url).send({ concentrateGrams: 100 })).status).toBe(403);
    expect((await viewer.agent.put(`${base}/brew-logs/${batch}/batch`).send({ finished: true })).status).toBe(403);
    expect((await barista.agent.put(`${base}/brew-logs/${batch}/batch`).send({ finished: true })).status).toBe(200);
    // Not in another workspace.
    const outsider = await newUser("outsider");
    expect((await outsider.agent.get(url)).status).toBe(404);
    expect((await owner.agent.get(`${base}/brew-logs/${randomUUID()}/servings`)).status).toBe(404);
    expect((await owner.agent.patch(`${url}/${randomUUID()}`).send({ rating: 2 })).status).toBe(404);
  });

  it("checks the body and flavors", async () => {
    const { owner, url } = await setup();
    for (const body of [{}, { concentrateGrams: 0 }, { concentrateGrams: 100, diluentGrams: -1 }, { concentrateGrams: 100, rating: 4.2 }, { concentrateGrams: 100, dilutedWith: "coke" }, { concentrateGrams: 100, extra: 1 }]) {
      expect((await owner.agent.post(url).send(body)).status, JSON.stringify(body)).toBe(400);
    }
    const res = await owner.agent.post(url).send({ concentrateGrams: 100, flavors: ["not.on.wheel"] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/flavor wheel/);
  });

  it("goes with the brew when it's deleted, and in and out of a backup", async () => {
    const { owner, base, batch, url } = await setup();
    await owner.agent.post(url).send({ concentrateGrams: 100, diluentGrams: 50, rating: 4, flavors: ["sweet"] });
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    expect(backup.tables.brew_servings).toEqual([expect.objectContaining({ concentrateGrams: 100, brewedBy: owner.email })]);
    expect(backup.tables.brew_serving_flavors).toHaveLength(1);
    expect(backup.tables.brew_servings[0]).not.toHaveProperty("userId");

    // A file from before servings restores as is.
    const { brew_servings: _s, brew_serving_flavors: _f, ...tables } = backup.tables;
    const old = { ...backup, tables: { ...tables, brew_logs: tables.brew_logs.map(({ batchFinishedAt: _b, ...r }: Record<string, unknown>) => r) } };
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: old });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const logs = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/brew-logs`)).body.brewLogs;
    expect(logs[0]).toMatchObject({ servingCount: 0, batchFinishedAt: null });

    expect((await owner.agent.delete(`${base}/brew-logs/${batch}`)).status).toBe(204);
    expect((await owner.agent.get(url)).status).toBe(404);
    expect((await owner.agent.get(`${base}/backup`)).body.tables.brew_servings).toEqual([]);
  });

  it("a batch stays one when its recipe is restyled or deleted", async () => {
    const { owner, ws, base, cold, url } = await setup();
    const pourOverStyle = await styleId(owner, ws.id, "filter", "pour_over");
    expect((await owner.agent.patch(`${base}/recipes/${cold}`).send({ styleId: pourOverStyle })).status).toBe(200);
    expect((await owner.agent.post(url).send({ concentrateGrams: 100 })).status).toBe(201);
    expect((await owner.agent.delete(`${base}/recipes/${cold}`)).status).toBe(204);
    expect((await owner.agent.post(url).send({ concentrateGrams: 50 })).status).toBe(201);
  });

  it("a brew with servings stays a batch, even moved to a pour-over recipe", async () => {
    const { owner, base, pourOver, url, batch } = await setup();
    const id = (await owner.agent.post(url).send({ concentrateGrams: 100 })).body.serving.id as string;
    expect((await owner.agent.patch(`${base}/brew-logs/${batch}`).send({ recipeId: pourOver })).status).toBe(200);
    expect((await owner.agent.get(url)).body.servings).toHaveLength(1);
    expect((await owner.agent.patch(`${url}/${id}`).send({ rating: 3 })).status).toBe(200);
    expect((await owner.agent.put(`${base}/brew-logs/${batch}/batch`).send({ finished: true })).status).toBe(200);
  });

  it("records water added to the jar on the batch", async () => {
    const { owner, base, batch } = await setup();
    const res = await owner.agent.patch(`${base}/brew-logs/${batch}`).send({ jarWaterGrams: 310 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.brewLog.jarWaterGrams).toBe(310);
    expect((await owner.agent.patch(`${base}/brew-logs/${batch}`).send({ jarWaterGrams: -1 })).status).toBe(400);
    expect((await owner.agent.patch(`${base}/brew-logs/${batch}`).send({ jarWaterGrams: null })).body.brewLog.jarWaterGrams).toBeNull();
  });
  it("says who drank a serving: whoever logged it, or a guest, named or not", async () => {
    const { owner, base, url } = await setup();
    const sam = (await owner.agent.post(`${base}/guests`).send({ name: "Sam" })).body.guest.id as string;
    const mine = await owner.agent.post(url).send({ concentrateGrams: 100 });
    expect(mine.body.serving).toMatchObject({ forGuest: false, guestId: null, guest: null });

    const named = await owner.agent.post(url).send({ concentrateGrams: 100, guestId: sam });
    expect(named.body.serving).toMatchObject({ forGuest: true, guestId: sam, guest: { id: sam, name: "Sam" } });
    const unnamed = await owner.agent.post(url).send({ concentrateGrams: 100, forGuest: true });
    expect(unnamed.body.serving).toMatchObject({ forGuest: true, guestId: null, guest: null });

    expect((await owner.agent.post(url).send({ concentrateGrams: 100, forGuest: false, guestId: sam })).status).toBe(400);
    expect((await owner.agent.post(url).send({ concentrateGrams: 100, guestId: randomUUID() })).status).toBe(400);
    const elsewhere = await newWorkspace(owner);
    const stranger = (await owner.agent.post(`/api/workspaces/${elsewhere.id}/guests`).send({ name: "Lee" })).body.guest.id as string;
    expect((await owner.agent.post(url).send({ concentrateGrams: 100, guestId: stranger })).status).toBe(400);

    // Back to whoever logged it clears the guest; an archived guest can still be named.
    const back = await owner.agent.patch(`${url}/${named.body.serving.id}`).send({ forGuest: false });
    expect(back.body.serving).toMatchObject({ forGuest: false, guestId: null });
    await owner.agent.patch(`${base}/guests/${sam}`).send({ archived: true });
    const again = await owner.agent.patch(`${url}/${mine.body.serving.id}`).send({ guestId: sam });
    expect(again.body.serving).toMatchObject({ forGuest: true, guestId: sam });
    expect((await owner.agent.patch(`${url}/${mine.body.serving.id}`).send({ rating: 4 })).body.serving.guestId).toBe(sam);

    // Deleting the guest leaves an unnamed one.
    expect((await owner.agent.get(`${base}/guests/${sam}/usage`)).body).toEqual({ brewLogCount: 0, servingCount: 1 });
    expect((await owner.agent.delete(`${base}/guests/${sam}`)).status).toBe(204);
    const after = (await owner.agent.get(url)).body.servings.find((s: { id: string }) => s.id === mine.body.serving.id);
    expect(after).toMatchObject({ forGuest: true, guestId: null, guest: null });
  });
});
