import { describe, expect, it } from "vitest";
import { addMember, newBrewer, newBean, newBrewLog, newUser, newWorkspace, type TestUser } from "./helpers.js";
import { eq } from "drizzle-orm";
import { parameterSuggestions } from "@barista/shared/schema";
import { db } from "../src/db.js";
import { connection, parameterSuggestionQueue } from "../src/queue.js";

// "Suggest parameters" (docs/api/analysis.md §8b).
async function setup(): Promise<{ owner: TestUser; ws: string; bean: string; recipe: string; v60: string; base: string }> {
  const owner = await newUser("owner");
  const ws = (await newWorkspace(owner)).id;
  const v60 = await newBrewer(owner, ws, "V60");
  const recipe = (await owner.agent.post(`/api/workspaces/${ws}/recipes`).send({ name: "House", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250 })).body.recipe.id as string;
  return { owner, ws, bean: await newBean(owner, ws), recipe, v60, base: `/api/workspaces/${ws}/parameter-suggestions` };
}

describe("parameter suggestions", () => {
  const spent = async (userId: string) => Number((await connection.get(`aibudget:${new Date().toISOString().slice(0, 10)}:u:${userId}`)) ?? 0);
  const age = (id: string) => db.update(parameterSuggestions).set({ createdAt: new Date(Date.now() - 11 * 60_000) }).where(eq(parameterSuggestions.id, id));

  it("one still pending after 10 minutes is failed and refunded, once", async () => {
    const { owner, bean, base } = await setup();
    const ask = async () => (await owner.agent.post(base).send({ beanId: bean, source: "bean" })).body.suggestion.id as string;
    const stale = await ask();
    const fresh = await ask();
    expect(await spent(owner.id)).toBe(4);
    await age(stale);
    expect((await owner.agent.get(`${base}/${stale}`)).body.suggestion).toMatchObject({ status: "failed", error: "The suggestion stopped before it finished" });
    await owner.agent.get(`${base}/${stale}`);
    expect(await spent(owner.id)).toBe(2);
    expect((await owner.agent.get(`${base}/${fresh}`)).body.suggestion.status).toBe("pending");
  });

  it("asking again settles an abandoned one; one never charged isn't refunded", async () => {
    const { owner, bean, base } = await setup();
    const ask = async () => (await owner.agent.post(base).send({ beanId: bean, source: "bean" })).body.suggestion.id as string;
    const abandoned = await ask();
    await age(abandoned);
    await ask();
    expect(await spent(owner.id)).toBe(2);
    const [row] = await db.select().from(parameterSuggestions).where(eq(parameterSuggestions.id, abandoned));
    expect(row?.status).toBe("failed");
    // As a backup import would leave it: pending, with no charge behind it.
    const imported = crypto.randomUUID();
    await db.insert(parameterSuggestions).values({ ...row!, id: imported, status: "pending" });
    expect((await owner.agent.get(`${base}/${imported}`)).body.suggestion.status).toBe("failed");
    expect(await spent(owner.id)).toBe(2);
  });

  it("saves a pending request with the workspace's defaults and the recipe's brewer, and queues it", async () => {
    const { owner, bean, recipe, v60, base } = await setup();
    const res = await owner.agent.post(base).send({ beanId: bean, recipeId: recipe });
    expect(res.status).toBe(202);
    expect(res.body.suggestion).toMatchObject({ beanId: bean, recipeId: recipe, brewerId: v60, grinderId: null, source: "auto", maxBrews: 5, onlyMine: true, status: "pending", recap: null, matches: null, reasoning: null, requestedBy: owner.id, note: null });
    // A one-off note goes with it (docs/api/auth.md §1c).
    expect((await owner.agent.post(base).send({ beanId: bean, source: "bean", note: "For iced" })).body.suggestion).toMatchObject({ note: "For iced" });
    expect((await owner.agent.post(base).send({ beanId: bean, source: "bean", note: "x".repeat(501) })).status).toBe(400);
    const job = await parameterSuggestionQueue.getJob(`suggest-${res.body.suggestion.id}`);
    expect(job?.data).toEqual({ suggestionId: res.body.suggestion.id });
    expect(job?.opts).toMatchObject({ attempts: 3, removeOnComplete: true, removeOnFail: true });

    expect((await owner.agent.get(`${base}/${res.body.suggestion.id}`)).body.suggestion).toEqual(res.body.suggestion);
  });

  it("saves the batch as planned, which the AI keeps", async () => {
    const { owner, bean, recipe, base } = await setup();
    const res = await owner.agent.post(base).send({ beanId: bean, recipeId: recipe, batch: { doseGrams: 22.04, waterGrams: 330, iceGrams: null } });
    expect(res.status).toBe(202);
    expect(res.body.suggestion).toMatchObject({ batchDoseGrams: 22, batchWaterGrams: 330, batchIceGrams: null, batchYieldGrams: null, ratio: null });
    expect((await owner.agent.post(base).send({ beanId: bean, batch: { doseGrams: 0 } })).status).toBe(400);
    expect((await owner.agent.post(base).send({ beanId: bean, batch: { cups: 2 } })).status).toBe(400);
  });

  it("takes the source and count asked for, else the workspace's (Settings → AI)", async () => {
    const { owner, ws, bean, recipe, base } = await setup();
    expect((await owner.agent.post(base).send({ beanId: bean, recipeId: recipe, source: "recipe", maxBrews: 12 })).body.suggestion).toMatchObject({ source: "recipe", maxBrews: 12 });
    expect((await owner.agent.patch(`/api/workspaces/${ws}/settings`).send({ suggestSource: "bean", suggestMaxBrews: 3 })).status).toBe(200);
    expect((await owner.agent.post(base).send({ beanId: bean })).body.suggestion).toMatchObject({ source: "bean", maxBrews: 3, recipeId: null, brewerId: null });
    expect((await owner.agent.patch(`/api/workspaces/${ws}/settings`).send({ suggestSource: "bag" })).status).toBe(200);
    expect((await owner.agent.post(base).send({ beanId: bean })).body.suggestion).toMatchObject({ source: "bag" });
    // Only mine unticked: everyone's brews (a coffee shop).
    expect((await owner.agent.post(base).send({ beanId: bean, source: "bean", mine: false })).body.suggestion).toMatchObject({ onlyMine: false });
    // Best match needs no recipe or brewer.
    expect((await owner.agent.post(base).send({ beanId: bean, source: "auto" })).body.suggestion).toMatchObject({ source: "auto", recipeId: null });
    expect((await owner.agent.patch(`/api/workspaces/${ws}/settings`).send({ suggestMaxBrews: 21 })).status).toBe(400);
    expect((await owner.agent.patch(`/api/workspaces/${ws}/settings`).send({ suggestSource: "anything" })).status).toBe(400);
  });

  it("asks for the alternatives picked, else the workspace's (Settings → AI)", async () => {
    const { owner, ws, bean, recipe, base } = await setup();
    expect((await owner.agent.post(base).send({ beanId: bean, recipeId: recipe })).body.suggestion).toMatchObject({ alternativesAsked: [], alternatives: null });
    expect((await owner.agent.post(base).send({ beanId: bean, recipeId: recipe, alternatives: ["bean", "recipe"] })).body.suggestion).toMatchObject({ alternativesAsked: ["bean", "recipe"] });
    expect((await owner.agent.patch(`/api/workspaces/${ws}/settings`).send({ suggestAlternatives: ["brewer"] })).status).toBe(200);
    expect((await owner.agent.post(base).send({ beanId: bean, recipeId: recipe })).body.suggestion).toMatchObject({ alternativesAsked: ["brewer"] });
    expect((await owner.agent.post(base).send({ beanId: bean, recipeId: recipe, alternatives: [] })).body.suggestion).toMatchObject({ alternativesAsked: [] });
    for (const bad of [["drink"], ["bean", "bean"], "bean"]) {
      expect((await owner.agent.post(base).send({ beanId: bean, alternatives: bad })).status, JSON.stringify(bad)).toBe(400);
      expect((await owner.agent.patch(`/api/workspaces/${ws}/settings`).send({ suggestAlternatives: bad })).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("refuses a source it can't pick brews for, and things from another workspace", async () => {
    const { owner, bean, recipe, base } = await setup();
    const other = await newUser();
    const otherWs = (await newWorkspace(other)).id;
    const foreignBean = await newBean(other, otherWs);
    const foreignGrinder = (await other.agent.post(`/api/workspaces/${otherWs}/grinders`).send({ name: "C40" })).body.grinder.id as string;

    expect((await owner.agent.post(base).send({ beanId: bean, source: "recipe" })).body.error).toMatch(/pick a recipe/);
    expect((await owner.agent.post(base).send({ beanId: bean, source: "brewer" })).body.error).toMatch(/pick a brewer/);
    for (const source of ["bagRecipe", "beanRecipe"]) expect((await owner.agent.post(base).send({ beanId: bean, source })).body.error, source).toMatch(/pick a recipe/);
    for (const source of ["bagBrewer", "beanBrewer"]) expect((await owner.agent.post(base).send({ beanId: bean, source })).body.error, source).toMatch(/pick a brewer/);
    expect((await owner.agent.post(base).send({ beanId: foreignBean })).body.error).toMatch(/beanId/);
    expect((await owner.agent.post(base).send({ beanId: bean, recipeId: recipe, grinderId: foreignGrinder })).body.error).toMatch(/grinderId/);
    expect((await owner.agent.post(base).send({ beanId: bean, maxBrews: 0 })).status).toBe(400);
    expect((await owner.agent.post(base).send({ beanId: bean, extra: 1 })).status).toBe(400);
    expect(await parameterSuggestionQueue.getWaitingCount()).toBe(0);
  });

  it("what was sent is read on its own, once the worker saved it (docs/api/analysis.md §8c)", async () => {
    const { owner, ws, bean, base } = await setup();
    const viewer = await newUser();
    const outsider = await newUser();
    await addMember(owner, ws, viewer, "viewer");
    const id = (await owner.agent.post(base).send({ beanId: bean, source: "bean" })).body.suggestion.id as string;
    expect((await owner.agent.get(`${base}/${id}`)).body.suggestion).toMatchObject({ hasRequest: false });
    expect((await owner.agent.get(`${base}/${id}/request`)).body).toEqual({ request: null });

    const sent = { sections: ["suggestCore", "end"], system: "Suggest.", input: { batch: { doseGrams: 15 } } };
    await db.update(parameterSuggestions).set({ status: "done", request: { ...sent, input: { preferences: { mine: ["private preference"], recentVotes: ["private vote"] } } } }).where(eq(parameterSuggestions.id, id));
    expect((await viewer.agent.get(`${base}/${id}/request`)).body).toEqual({ request: null });
    expect((await owner.agent.get(`${base}/${id}`)).body.suggestion).toMatchObject({ hasRequest: false, status: "done" });

    const saved = { ...sent, redactionVersion: 1 as const };
    await db.update(parameterSuggestions).set({ request: saved }).where(eq(parameterSuggestions.id, id));
    const done = (await owner.agent.get(`${base}/${id}`)).body.suggestion;
    expect(done).toMatchObject({ hasRequest: true });
    expect(done).not.toHaveProperty("request");
    expect((await viewer.agent.get(`${base}/${id}/request`)).body).toEqual({ request: sent });
    expect((await outsider.agent.get(`${base}/${id}/request`)).status).toBe(404);
  });

  it("a brew records the suggestion and route it used (docs/api/brew-logs.md §6)", async () => {
    const { owner, ws, bean, recipe, base } = await setup();
    const id = (await owner.agent.post(base).send({ beanId: bean, recipeId: recipe })).body.suggestion.id as string;
    const logs = `/api/workspaces/${ws}/brew-logs`;
    const brew = { beanId: bean, recipeId: recipe, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 };
    expect((await owner.agent.post(logs).send({ ...brew, suggestionId: id, suggestionRoute: 0 })).body.error).toMatch(/no values/); // still pending
    const route = { label: "Finer", why: "Sour.", findings: [], grindSetting: 19, grindRpm: null, tempC: 94, ratio: null };
    await db.update(parameterSuggestions).set({ status: "done", routes: [route, { ...route, label: "Longer ratio", ratio: 17 }] }).where(eq(parameterSuggestions.id, id));
    expect((await owner.agent.get(`${base}/${id}`)).body.suggestion.routes).toHaveLength(2);

    const logId = await newBrewLog(owner, ws, bean, { recipeId: recipe, suggestionId: id, suggestionRoute: 1 });
    expect((await owner.agent.get(`${logs}/${logId}`)).body.brewLog).toMatchObject({ suggestionId: id, suggestionRoute: 1 });
    for (const [bad, error] of [
      [{ suggestionId: id }, /together/],
      [{ suggestionId: id, suggestionRoute: null }, /or neither/],
      [{ suggestionId: id, suggestionRoute: 2 }, /no such route/],
      [{ suggestionId: "00000000-0000-4000-8000-000000000000", suggestionRoute: 0 }, /not a suggestion/],
    ] as const) {
      const res = await owner.agent.post(logs).send({ ...brew, ...bad });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(error);
    }
    // Another workspace's suggestion isn't this one's.
    const other = await setup();
    const theirs = (await other.owner.agent.post(other.base).send({ beanId: other.bean, recipeId: other.recipe })).body.suggestion.id as string;
    await db.update(parameterSuggestions).set({ status: "done" }).where(eq(parameterSuggestions.id, theirs));
    expect((await owner.agent.post(logs).send({ ...brew, suggestionId: theirs, suggestionRoute: 0 })).body.error).toMatch(/not a suggestion/);
    // Cleared by an edit; a suggestion from before routes has route 0 only.
    expect((await owner.agent.patch(`${logs}/${logId}`).send({ suggestionId: null, suggestionRoute: null })).status).toBe(200);
    await db.update(parameterSuggestions).set({ routes: null }).where(eq(parameterSuggestions.id, id));
    expect((await owner.agent.patch(`${logs}/${logId}`).send({ suggestionId: id, suggestionRoute: 1 })).body.error).toMatch(/no such route/);
    expect((await owner.agent.patch(`${logs}/${logId}`).send({ suggestionId: id, suggestionRoute: 0 })).status).toBe(200);
    // A deleted suggestion leaves the brew, without the link (the route alone means nothing).
    await db.delete(parameterSuggestions).where(eq(parameterSuggestions.id, id));
    expect((await owner.agent.get(`${logs}/${logId}`)).body.brewLog).toMatchObject({ suggestionId: null, suggestionRoute: 0 });
  });

  it("the person who asked likes or dislikes it, or one route (§8b Feedback)", async () => {
    const { owner, ws, bean, recipe, base } = await setup();
    const id = (await owner.agent.post(base).send({ beanId: bean, recipeId: recipe })).body.suggestion.id as string;
    const url = `${base}/${id}/feedback`;
    expect((await owner.agent.put(url).send({ route: null, vote: "up" })).status).toBe(409); // still pending
    const route = { label: "Finer", why: "Sour.", findings: [], grindSetting: 19, grindRpm: null, tempC: 94, ratio: null };
    await db.update(parameterSuggestions).set({ status: "done", routes: [route, { ...route, label: "Cooler", tempC: 90 }] }).where(eq(parameterSuggestions.id, id));

    let res = await owner.agent.put(url).send({ route: 1, vote: "down", reason: "  I never want cooler water " });
    expect(res.status).toBe(200);
    expect(res.body.suggestion.feedback).toEqual({ suggestion: null, routes: [null, { vote: "down", reason: "I never want cooler water" }] });
    res = await owner.agent.put(url).send({ route: null, vote: "up" });
    expect(res.body.suggestion.feedback).toEqual({ suggestion: { vote: "up", reason: null }, routes: [null, { vote: "down", reason: "I never want cooler water" }] });
    // Taking both back leaves nothing.
    await owner.agent.put(url).send({ route: 1, vote: null });
    res = await owner.agent.put(url).send({ route: null, vote: null });
    expect(res.body.suggestion.feedback).toBeNull();

    for (const bad of [{ route: 2, vote: "up" }, { route: 3, vote: "up" }, { route: null, vote: "meh" }, { vote: "up" }, { route: 0, vote: "up", reason: "x".repeat(301) }]) {
      expect((await owner.agent.put(url).send(bad)).status).toBe(400);
    }
    // A suggestion from before routes has route 0 only.
    await db.update(parameterSuggestions).set({ routes: null }).where(eq(parameterSuggestions.id, id));
    expect((await owner.agent.put(url).send({ route: 1, vote: "up" })).body.error).toMatch(/no such route/);
    expect((await owner.agent.put(url).send({ route: 0, vote: "up" })).status).toBe(200);

    // Other members can read it but not rate it; outsiders don't find it.
    const member = await newUser();
    await addMember(owner, ws, member, "barista");
    expect((await member.agent.put(url).send({ route: null, vote: "down" })).status).toBe(403);
    expect((await (await newUser()).agent.put(url).send({ route: null, vote: "down" })).status).toBe(404);
  });

  it("viewers can read one but not ask; outsiders get a 404 either way", async () => {
    const { owner, ws, bean, base } = await setup();
    const viewer = await newUser();
    const outsider = await newUser();
    await addMember(owner, ws, viewer, "viewer");
    const id = (await owner.agent.post(base).send({ beanId: bean, source: "bean" })).body.suggestion.id as string;

    expect((await viewer.agent.post(base).send({ beanId: bean, source: "bean" })).status).toBe(403);
    expect((await viewer.agent.get(`${base}/${id}`)).status).toBe(200);
    expect((await outsider.agent.get(`${base}/${id}`)).status).toBe(404);
    expect((await outsider.agent.post(base).send({ beanId: bean, source: "bean" })).status).toBe(404);
    // Another workspace's URL doesn't reach it either.
    const outsiderWs = (await newWorkspace(outsider)).id;
    expect((await outsider.agent.get(`/api/workspaces/${outsiderWs}/parameter-suggestions/${id}`)).status).toBe(404);
  });
});

// The coffee's history, counted, for the panel above Suggest parameters (§8b, "suggest-history").
describe("suggest history", () => {
  it("counts every bag of the coffee by recipe and brewer, the best brew's settings, the current ones marked", async () => {
    const { owner, ws, bean, recipe, v60 } = await setup();
    const bag2 = await newBean(owner, ws, { roasterName: " onyx", beanName: "SOUTHERN WEATHER " });
    const other = await newBean(owner, ws, { beanName: "Other" });
    const chemex = (await owner.agent.post(`/api/workspaces/${ws}/brewers`).send({ name: "Chemex", kind: "filter" })).body.brewer.id as string;
    const chemexRecipe = (await owner.agent.post(`/api/workspaces/${ws}/recipes`).send({ name: "3-cup", brewerId: chemex, targetDoseGrams: 30, targetWaterGrams: 500 })).body.recipe.id as string;
    const c40 = (await owner.agent.post(`/api/workspaces/${ws}/grinders`).send({ name: "C40" })).body.grinder.id as string;
    await newBrewLog(owner, ws, bean, { recipeId: recipe, grinderId: c40, timestamp: "2026-10-01T08:00:00.000Z", rating: 3, actualGrindSetting: 20, actualTempC: 93 });
    await newBrewLog(owner, ws, bag2, { recipeId: recipe, grinderId: c40, timestamp: "2026-10-05T08:00:00.000Z", rating: 4.5, actualGrindSetting: 18, actualTempC: 95 });
    await newBrewLog(owner, ws, bean, { recipeId: chemexRecipe, timestamp: "2026-10-03T08:00:00.000Z" });
    await newBrewLog(owner, ws, other, { recipeId: recipe, timestamp: "2026-10-06T08:00:00.000Z" });

    const res = await owner.agent.get(`/api/workspaces/${ws}/beans/${bean}/suggest-history`).query({ recipeId: recipe, brewerId: v60 });
    expect(res.status).toBe(200);
    expect(res.body.history).toMatchObject({ brews: 3, firstAt: "2026-10-01T08:00:00.000Z", lastAt: "2026-10-05T08:00:00.000Z" });
    expect(res.body.history.recipes[0]).toEqual({
      id: recipe, name: "House", brewer: "V60", brews: 2, lastAt: "2026-10-05T08:00:00.000Z", bestRating: 4.5, current: true,
      best: { grindSetting: 18, grinder: "C40", grinderDial: { dialStyle: "plain", clicksPerTurn: null, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false }, tempC: 95, rating: 4.5, at: "2026-10-05T08:00:00.000Z" },
    });
    // Unrated: the latest brew's settings, no best rating.
    expect(res.body.history.recipes[1]).toMatchObject({ name: "3-cup", brewer: "Chemex", brews: 1, bestRating: null, current: false, best: { rating: null } });
    expect(res.body.history.brewers.map((b: { name: string; brews: number; current: boolean }) => [b.name, b.brews, b.current])).toEqual([
      ["V60", 2, true],
      ["Chemex", 1, false],
    ]);
  });

  it("GRIND-DIAL-10: the best brew's setting comes with its grinder's dial, none without a grinder", async () => {
    const { owner, ws, bean, recipe } = await setup();
    const k6 = (await owner.agent.post(`/api/workspaces/${ws}/grinders`).send({ name: "K6", dialStyle: "turns", clicksPerTurn: 60 })).body.grinder.id as string;
    await newBrewLog(owner, ws, bean, { recipeId: recipe, grinderId: k6, rating: 4, actualGrindSetting: 162 });
    const best = async () => (await owner.agent.get(`/api/workspaces/${ws}/beans/${bean}/suggest-history`)).body.history.recipes[0].best;
    expect(await best()).toMatchObject({ grindSetting: 162, grinder: "K6", grinderDial: { dialStyle: "turns", clicksPerTurn: 60 } });
    await newBrewLog(owner, ws, bean, { recipeId: recipe, rating: 5, actualGrindSetting: 20 });
    expect(await best()).toMatchObject({ grindSetting: 20, grinder: null, grinderDial: null });
  });

  it("only the caller's brews unless mine=0", async () => {
    const { owner, ws, bean, recipe } = await setup();
    const barista = await newUser();
    await addMember(owner, ws, barista, "barista");
    await newBrewLog(owner, ws, bean, { recipeId: recipe });
    await newBrewLog(barista, ws, bean, { recipeId: recipe });
    const url = `/api/workspaces/${ws}/beans/${bean}/suggest-history`;
    expect((await barista.agent.get(url)).body.history.brews).toBe(1);
    expect((await barista.agent.get(url).query({ mine: "0" })).body.history.brews).toBe(2);
    expect((await barista.agent.get(url).query({ mine: "yes" })).status).toBe(400);
  });

  it("any member reads it; another workspace's bean is a 404", async () => {
    const { owner, ws, bean } = await setup();
    const viewer = await newUser();
    const outsider = await newUser();
    await addMember(owner, ws, viewer, "viewer");
    expect((await viewer.agent.get(`/api/workspaces/${ws}/beans/${bean}/suggest-history`)).body.history).toEqual({ brews: 0, firstAt: null, lastAt: null, recipes: [], brewers: [] });
    expect((await outsider.agent.get(`/api/workspaces/${ws}/beans/${bean}/suggest-history`)).status).toBe(404);
    const otherWs = (await newWorkspace(outsider)).id;
    expect((await outsider.agent.get(`/api/workspaces/${otherWs}/beans/${bean}/suggest-history`)).status).toBe(404);
  });
});
