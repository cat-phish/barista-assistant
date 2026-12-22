import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import starterJson from "../src/starter/starter.json" with { type: "json" };
import { addMember, newBrewer, newBean, newBrewLog, newUser, newWorkspace } from "./helpers.js";

describe("workspaces", () => {
  it("SETUP-7, SETUP-8, SETUP-12: creation seeds defaults without adding brewers or touching other workspaces", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const list = await owner.agent.get("/api/workspaces");
    expect(list.body.workspaces).toMatchObject([{ id: ws.id, role: "owner", isPublicMenuEnabled: false }]);
    const base = `/api/workspaces/${ws.id}`;
    expect((await owner.agent.get(`${base}/brewers`)).body.brewers).toEqual([]);
    for (const [path, key] of [["brewer-methods", "methods"], ["bean-processes", "processes"], ["recipe-styles", "styles"], ["prep-tools", "tools"], ["brew-problems", "problems"]]) {
      expect((await owner.agent.get(`${base}/${path}`)).body[key].length).toBeGreaterThan(0);
    }
    await owner.agent.post(`${base}/brewers`).send({ name: "My brewer" }).expect(201);
    await newWorkspace(owner);
    expect((await owner.agent.get(`${base}/brewers`)).body.brewers).toMatchObject([{ name: "My brewer" }]);
  });

  it("rejects duplicate and malformed slugs", async () => {
    const owner = await newUser();
    await newWorkspace(owner, "taken-slug");
    expect((await owner.agent.post("/api/workspaces").send({ name: "x", slug: "taken-slug" })).status).toBe(409);
    expect((await owner.agent.post("/api/workspaces").send({ name: "x", slug: "Not A Slug" })).status).toBe(400);
  });

  it("only owners can change settings", async () => {
    const owner = await newUser();
    const barista = await newUser();
    const ws = await newWorkspace(owner);
    await addMember(owner, ws.id, barista, "barista");
    expect((await barista.agent.patch(`/api/workspaces/${ws.id}`).send({ isPublicMenuEnabled: true })).status).toBe(403);
    const ok = await owner.agent.patch(`/api/workspaces/${ws.id}`).send({ isPublicMenuEnabled: true });
    expect(ok.body.workspace.isPublicMenuEnabled).toBe(true);
  });
});

describe("workspace setup (docs/api/workspaces.md §2)", () => {
  it("SETUP-5, SETUP-6, SETUP-9, SETUP-11: installs selected recipes, custom equipment and grind points", async () => {
    const owner = await newUser();
    const { id } = await newWorkspace(owner);
    const base = `/api/workspaces/${id}`;
    const { body: { methods } } = await owner.agent.get(`${base}/brewer-methods`).expect(200);
    const filter = methods.find((method: { builtin: string }) => method.builtin === "filter");
    const custom = (await owner.agent.post(`${base}/brewer-methods`).send({ name: "Siphon", behaviour: "filter" }).expect(201)).body.method;
    const payload = {
      brewers: ["V60", "Espresso machine"],
      customBrewers: [{ name: "My siphon", methodId: custom.id }],
      grinder: { name: "C40", startingPoints: [{ methodId: filter.id, setting: 21 }] },
    };
    await owner.agent.post(`${base}/setup`).send(payload).expect(200);
    const { body: { brewers } } = await owner.agent.get(`${base}/brewers`).expect(200);
    expect(brewers.map((brewer: { name: string }) => brewer.name).sort()).toEqual(["Espresso machine", "My siphon", "V60"]);
    expect(brewers).toContainEqual(expect.objectContaining({ name: "My siphon", methodId: custom.id, kind: "filter" }));
    const { body: { grinders: [grinder] } } = await owner.agent.get(`${base}/grinders`).expect(200);
    expect(grinder).toMatchObject({ name: "C40", startingPoints: [{ method: "filter", style: null, setting: 21 }] });
    const { body: { recipes } } = await owner.agent.get(`${base}/recipes`).expect(200);
    expect(recipes).toHaveLength(2);
    expect(recipes).toContainEqual(expect.objectContaining({
      name: "V60, 15 g to 250 g", targetDoseGrams: 15, targetWaterGrams: 250, targetTempC: 93,
      defaultGrinderId: grinder.id, archivedAt: null,
      grindSettings: [expect.objectContaining({ grinderId: grinder.id, setting: 21 })],
      steps: expect.arrayContaining([expect.objectContaining({ stepType: "bloom", durationSec: 40, targetWaterGrams: 45 })]),
    }));
    expect(recipes).toContainEqual(expect.objectContaining({ name: "Espresso 1:2", expectedYieldGrams: 36, grindSettings: [] }));
    const rerun = await owner.agent.post(`${base}/setup`).send(payload).expect(200);
    expect(rerun.body.tables.every((table: { added: string[] }) => table.added.length === 0)).toBe(true);
  });

  it("SETUP-9: installs the whole starter catalog once across simultaneous requests", async () => {
    const owner = await newUser();
    const { id } = await newWorkspace(owner);
    const base = `/api/workspaces/${id}`;
    const payload = {
      brewers: ["V60", "Kalita Wave", "Chemex", "AeroPress", "French press", "Moka pot", "Espresso machine"],
      customBrewers: [],
    };
    await Promise.all([
      owner.agent.post(`${base}/setup`).send(payload).expect(200),
      owner.agent.post(`${base}/setup`).send(payload).expect(200),
    ]);
    const { body: { recipes } } = await owner.agent.get(`${base}/recipes`).expect(200);
    expect(recipes).toHaveLength(payload.brewers.length);
    expect(recipes.map((recipe: { brewer: { name: string }; steps: unknown[]; grindSettings: unknown[] }) => {
      expect(recipe.steps.length).toBeGreaterThan(0);
      expect(recipe.grindSettings).toEqual([]);
      return recipe.brewer.name;
    }).sort()).toEqual(payload.brewers.sort());
  });

  it("SETUP-13: a database conflict rolls back the grinder and every selected brewer and recipe", async () => {
    const owner = await newUser();
    const { id } = await newWorkspace(owner);
    const base = `/api/workspaces/${id}`;
    await newBrewer(owner, id, "Chémex");
    // The database collation also matches accents, so the insert can still fail after planning.
    await owner.agent.post(`${base}/setup`).send({
      brewers: ["V60", "Chemex"], customBrewers: [], grinder: { name: "C40", startingPoints: [] },
    }).expect(409);
    expect((await owner.agent.get(`${base}/brewers`)).body.brewers).toMatchObject([{ name: "Chémex" }]);
    expect((await owner.agent.get(`${base}/recipes`)).body.recipes).toEqual([]);
    expect((await owner.agent.get(`${base}/grinders`)).body.grinders).toEqual([]);
  });

  it("SETUP-9: adds a missing recipe to existing equipment without changing it", async () => {
    const owner = await newUser();
    const { id } = await newWorkspace(owner);
    const base = `/api/workspaces/${id}`;
    const { body: { brewer } } = await owner.agent.post(`${base}/brewers`).send({ name: "v60", notes: "Keep this" }).expect(201);
    await owner.agent.post(`${base}/setup`).send({ brewers: ["V60"], customBrewers: [] }).expect(200);
    expect((await owner.agent.get(`${base}/brewers`)).body.brewers).toMatchObject([brewer]);
    expect((await owner.agent.get(`${base}/recipes`)).body.recipes).toMatchObject([{ name: "V60, 15 g to 250 g", brewer: { id: brewer.id } }]);
  });

  it("SETUP-9, SETUP-13: refuses non-owners and invalid selections without writing anything", async () => {
    const owner = await newUser();
    const member = await newUser();
    const outsider = await newUser();
    const { id } = await newWorkspace(owner);
    const other = await newWorkspace(outsider);
    const base = `/api/workspaces/${id}`;
    const { body: { methods: [foreignMethod] } } = await outsider.agent.get(`/api/workspaces/${other.id}/brewer-methods`).expect(200);
    await addMember(owner, id, member, "barista");
    const payload = { brewers: ["V60"], customBrewers: [], grinder: { name: "C40", startingPoints: [] } };
    await member.agent.post(`${base}/setup`).send(payload).expect(403);
    await outsider.agent.post(`${base}/setup`).send(payload).expect(404);
    await owner.agent.post(`${base}/setup`).send({ ...payload, brewers: ["V60", "Unknown"] }).expect(400);
    await owner.agent.post(`${base}/setup`).send({ ...payload, customBrewers: [{ name: "Foreign", methodId: foreignMethod.id }] }).expect(400);
    await owner.agent.post(`${base}/setup`).send({ ...payload, grinder: { name: "C40", startingPoints: [{ methodId: foreignMethod.id, setting: 21 }] } }).expect(400);
    for (const list of ["brewers", "recipes", "grinders"]) {
      expect((await owner.agent.get(`${base}/${list}`)).body[list]).toEqual([]);
    }
    await owner.agent.post(`${base}/setup`).send({ brewers: [], customBrewers: [] }).expect(200);
    expect((await owner.agent.get(`${base}/brewers`)).body.brewers).toEqual([]);
  });
});

describe("starter extras (docs/specs/features/F-STARTER-EXTRAS.md)", () => {
  const KASUYA = "4:6 method (Tetsu Kasuya), 20 g to 300 g";
  const WENDELBOE = "AeroPress (Tim Wendelboe), 14 g to 200 g";
  type Row = Record<string, unknown>;
  const tables = starterJson.tables as unknown as Record<string, Row[]>;
  const named = tables.recipes.filter((recipe) => recipe.id !== recipe.brewerId);

  it("STARTER-EXTRAS-1, -2: six named recipes under their brewers, credited in the name", () => {
    const brewerName = (id: unknown) => tables.brewers.find((brewer) => brewer.id === id)?.name;
    expect(named.map((recipe) => [brewerName(recipe.brewerId), recipe.name])).toEqual([
      ["V60", KASUYA],
      ["V60", "Ultimate V60 (James Hoffmann), 30 g to 500 g"],
      ["French press", "French press (James Hoffmann), 30 g to 500 g"],
      ["AeroPress", "AeroPress (James Hoffmann), 11 g to 200 g"],
      ["AeroPress", WENDELBOE],
      ["V60", "V60 (Scott Rao), 20 g to 330 g"],
    ]);
    for (const recipe of named) {
      expect(recipe.name).toBe(String(recipe.name).replace(/, .*$/, `, ${recipe.targetDoseGrams} g to ${recipe.targetWaterGrams} g`));
    }
  });

  it("STARTER-EXTRAS-3, -4, -9: own wording only: no links, no official or endorsed claims", () => {
    const text = JSON.stringify(tables);
    expect(text).not.toMatch(/https?:|www\.|official|endorse/i);
    expect(tables.water_profiles.map((water) => water.name)).toEqual(["Third Wave Water", "SCA target water"]);
    expect(tables.water_profiles.find((water) => water.name === "SCA target water")!.notes).toMatch(/target values of the SCA/);
    expect(tables.drink_categories.map((category) => category.name)).toEqual(["Espresso drinks", "Filter", "Iced"]);
  });

  it("STARTER-EXTRAS-7, -10, -11: fresh install adds the ticked named recipe, water and category", async () => {
    const owner = await newUser();
    const { id } = await newWorkspace(owner);
    const base = `/api/workspaces/${id}`;
    const { body: { methods } } = await owner.agent.get(`${base}/brewer-methods`).expect(200);
    const filter = methods.find((method: { builtin: string }) => method.builtin === "filter");
    await owner.agent.post(`${base}/setup`).send({
      brewers: ["AeroPress"], customBrewers: [],
      grinder: { name: "C40", startingPoints: [{ methodId: filter.id, setting: 18 }] },
      namedRecipes: [WENDELBOE], waterProfiles: ["Third Wave Water"], drinkCategories: ["Filter"],
    }).expect(200);
    const { body: { recipes } } = await owner.agent.get(`${base}/recipes`).expect(200);
    expect(recipes.map((recipe: { name: string }) => recipe.name).sort()).toEqual([WENDELBOE, "AeroPress standard"]);
    expect(recipes.find((recipe: { name: string }) => recipe.name === WENDELBOE)).toMatchObject({
      targetDoseGrams: 14, targetWaterGrams: 200, grindSettings: [expect.objectContaining({ setting: 18 })],
    });
    const { body: { waterProfiles } } = await owner.agent.get(`${base}/water-profiles`).expect(200);
    expect(waterProfiles).toMatchObject([{ name: "Third Wave Water", isDefault: false }]);
    const { body: { categories } } = await owner.agent.get(`${base}/drink-categories`).expect(200);
    expect(categories.map((category: { name: string }) => category.name)).toEqual(["Filter"]);
  });

  it("STARTER-EXTRAS-14, -15, -11: rerun reuses by name and adds categories after the last", async () => {
    const owner = await newUser();
    const { id } = await newWorkspace(owner);
    const base = `/api/workspaces/${id}`;
    const { body: { brewer } } = await owner.agent.post(`${base}/brewers`).send({ name: "V60" }).expect(201);
    const { body: { waterProfile } } = await owner.agent.post(`${base}/water-profiles`).send({ name: "Third Wave Water", tdsPpm: 80, isDefault: true }).expect(201);
    for (const name of ["Coffee", "Tea"]) await owner.agent.post(`${base}/drink-categories`).send({ name }).expect(201);
    await owner.agent.post(`${base}/setup`).send({
      brewers: [], customBrewers: [], namedRecipes: [KASUYA], waterProfiles: ["Third Wave Water"], drinkCategories: ["Iced", "Filter"],
    }).expect(200);
    expect((await owner.agent.get(`${base}/recipes`)).body.recipes).toMatchObject([{ name: KASUYA, brewer: { id: brewer.id } }]);
    expect((await owner.agent.get(`${base}/water-profiles`)).body.waterProfiles).toMatchObject([{ id: waterProfile.id, tdsPpm: 80, isDefault: true }]);
    const { body: { categories } } = await owner.agent.get(`${base}/drink-categories`).expect(200);
    expect(categories.map((category: { name: string }) => category.name)).toEqual(["Coffee", "Tea", "Filter", "Iced"]);
    expect(new Set(categories.map((category: { position: number }) => category.position)).size).toBe(4);
    const rerun = await owner.agent.post(`${base}/setup`).send({
      brewers: [], customBrewers: [], namedRecipes: [KASUYA], waterProfiles: ["Third Wave Water"], drinkCategories: ["Iced"],
    }).expect(200);
    expect(rerun.body.tables.every((table: { added: string[] }) => table.added.length === 0)).toBe(true);
  });

  it("STARTER-EXTRAS-15: a named recipe adds its missing brewer, not that brewer's generic recipe", async () => {
    const owner = await newUser();
    const { id } = await newWorkspace(owner);
    const base = `/api/workspaces/${id}`;
    await owner.agent.post(`${base}/setup`).send({ brewers: [], customBrewers: [], namedRecipes: [WENDELBOE] }).expect(200);
    expect((await owner.agent.get(`${base}/brewers`)).body.brewers).toMatchObject([{ name: "AeroPress" }]);
    expect((await owner.agent.get(`${base}/recipes`)).body.recipes).toMatchObject([{ name: WENDELBOE }]);
  });

  it("STARTER-EXTRAS-16: unknown names and failed installs write nothing", async () => {
    const owner = await newUser();
    const { id } = await newWorkspace(owner);
    const base = `/api/workspaces/${id}`;
    const payload = { brewers: [], customBrewers: [], namedRecipes: [WENDELBOE], waterProfiles: ["Third Wave Water"], drinkCategories: ["Iced"] };
    for (const bad of [{ namedRecipes: ["V60, 15 g to 250 g"] }, { waterProfiles: ["Tap"] }, { drinkCategories: ["Tea"] }]) {
      await owner.agent.post(`${base}/setup`).send({ ...payload, ...bad }).expect(400);
    }
    await newBrewer(owner, id, "Aéropress");
    await owner.agent.post(`${base}/setup`).send(payload).expect(409);
    expect((await owner.agent.get(`${base}/recipes`)).body.recipes).toEqual([]);
    expect((await owner.agent.get(`${base}/water-profiles`)).body.waterProfiles).toEqual([]);
    expect((await owner.agent.get(`${base}/drink-categories`)).body.categories).toEqual([]);
  });
});

describe("changing the web address (slug)", () => {
  it("moves the public menu to the new address", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner, "old-address");
    await owner.agent.patch(`/api/workspaces/${ws.id}`).send({ isPublicMenuEnabled: true });
    const res = await owner.agent.patch(`/api/workspaces/${ws.id}`).send({ slug: "new-address" });
    expect(res.status).toBe(200);
    expect(res.body.workspace.slug).toBe("new-address");
    expect((await request(app).get("/api/public/menu/new-address")).status).toBe(200);
    expect((await request(app).get("/api/public/menu/old-address")).status).toBe(404);
  });

  it("rejects taken and malformed slugs, and non-owners", async () => {
    const owner = await newUser();
    const barista = await newUser();
    await newWorkspace(owner, "someone-else");
    const ws = await newWorkspace(owner, "mine-to-move");
    await addMember(owner, ws.id, barista, "barista");
    expect((await owner.agent.patch(`/api/workspaces/${ws.id}`).send({ slug: "someone-else" })).status).toBe(409);
    expect((await owner.agent.patch(`/api/workspaces/${ws.id}`).send({ slug: "No Spaces" })).status).toBe(400);
    expect((await barista.agent.patch(`/api/workspaces/${ws.id}`).send({ slug: "barista-move" })).status).toBe(403);
    // Saving the current slug unchanged is fine.
    expect((await owner.agent.patch(`/api/workspaces/${ws.id}`).send({ slug: "mine-to-move" })).status).toBe(200);
  });
});

describe("deleting a workspace", () => {
  it("needs ?confirm=<slug> and an owner", async () => {
    const owner = await newUser();
    const barista = await newUser();
    const ws = await newWorkspace(owner, "keep-me");
    await addMember(owner, ws.id, barista, "barista");
    expect((await owner.agent.delete(`/api/workspaces/${ws.id}`)).status).toBe(400);
    expect((await owner.agent.delete(`/api/workspaces/${ws.id}?confirm=KEEP-ME`)).status).toBe(400);
    expect((await barista.agent.delete(`/api/workspaces/${ws.id}?confirm=keep-me`)).status).toBe(403);
    expect((await owner.agent.get("/api/workspaces")).body.workspaces).toHaveLength(1);
  });

  it("deletes everything in it, including recipes (the old restrict-FK bug)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner, "doomed");
    const bean = await newBean(owner, ws.id);
    const v60 = await newBrewer(owner, ws.id, "V60");
    const recipe = await owner.agent.post(`/api/workspaces/${ws.id}/recipes`).send({
      name: "House V60",
      brewerId: v60,
      targetDoseGrams: 15,
      targetWaterGrams: 250,
      steps: [{ stepType: "bloom", durationSec: 45, targetWaterGrams: 50 }],
    });
    expect(recipe.status).toBe(201);
    await newBrewLog(owner, ws.id, bean, { recipeId: recipe.body.recipe.id });

    expect((await owner.agent.delete(`/api/workspaces/${ws.id}?confirm=doomed`)).status).toBe(204);
    expect((await owner.agent.get("/api/workspaces")).body.workspaces).toEqual([]);
    expect((await owner.agent.get(`/api/workspaces/${ws.id}/beans`)).status).toBe(404);
    // The slug is free again.
    expect((await owner.agent.post("/api/workspaces").send({ name: "Again", slug: "doomed" })).status).toBe(201);
  });
});

describe("members and roles", () => {
  it("a workspace can't lose its last owner (demote or remove)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    expect((await owner.agent.patch(`/api/workspaces/${ws.id}/members/${owner.id}`).send({ role: "barista" })).status).toBe(409);
    expect((await owner.agent.delete(`/api/workspaces/${ws.id}/members/${owner.id}`)).status).toBe(409);
  });

  it("only owners invite or change roles; anyone can leave", async () => {
    const owner = await newUser();
    const barista = await newUser();
    const viewer = await newUser();
    const ws = await newWorkspace(owner);
    await addMember(owner, ws.id, barista, "barista");
    await addMember(owner, ws.id, viewer, "viewer");
    expect((await barista.agent.post(`/api/workspaces/${ws.id}/members`).send({ email: "x@example.com", role: "viewer" })).status).toBe(403);
    expect((await barista.agent.delete(`/api/workspaces/${ws.id}/members/${viewer.id}`)).status).toBe(403);
    expect((await viewer.agent.delete(`/api/workspaces/${ws.id}/members/${viewer.id}`)).status).toBe(204);
    expect((await viewer.agent.get(`/api/workspaces/${ws.id}/beans`)).status).toBe(404);
  });

  // What Settings → Members does (docs/api/workspaces.md §2 Members).
  it("lists members by email for any member; owners add, change roles and remove", async () => {
    const owner = await newUser("zed");
    const barista = await newUser("amy");
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}/members`;

    await addMember(owner, ws.id, barista, "barista");
    // Inviting someone already in, or no one, answers the same and changes nothing.
    expect((await owner.agent.post(base).send({ email: barista.email, role: "viewer" })).status).toBe(202);
    expect((await owner.agent.post(base).send({ email: "nobody-here@example.com", role: "viewer" })).status).toBe(202);

    const list = await barista.agent.get(base);
    expect(list.body.members.map((m: { email: string }) => m.email)).toEqual([barista.email, owner.email]);

    const changed = await owner.agent.patch(`${base}/${barista.id}`).send({ role: "viewer" });
    expect(changed.body.member).toEqual({ userId: barista.id, email: barista.email, name: null, role: "viewer" });
    expect((await owner.agent.delete(`${base}/${barista.id}`)).status).toBe(204);
    expect((await owner.agent.get(base)).body.members).toHaveLength(1);
  });

  it("an owner can leave once another owner exists", async () => {
    const owner = await newUser();
    const second = await newUser();
    const ws = await newWorkspace(owner);
    await addMember(owner, ws.id, second, "owner");
    expect((await owner.agent.delete(`/api/workspaces/${ws.id}/members/${owner.id}`)).status).toBe(204);
    expect((await second.agent.delete(`/api/workspaces/${ws.id}/members/${second.id}`)).status).toBe(409);
  });
});

describe("permissions", () => {
  it("outsiders get 404 everywhere, never 403, so they can't tell what exists", async () => {
    const owner = await newUser();
    const outsider = await newUser();
    const ws = await newWorkspace(owner);
    const bean = await newBean(owner, ws.id);
    const log = await newBrewLog(owner, ws.id, bean);
    for (const path of [
      `/api/workspaces/${ws.id}/beans`,
      `/api/workspaces/${ws.id}/recipes`,
      `/api/workspaces/${ws.id}/brew-logs/${log}`,
      `/api/workspaces/${ws.id}/members`,
    ]) {
      expect((await outsider.agent.get(path)).status, path).toBe(404);
    }
    expect((await outsider.agent.post(`/api/workspaces/${ws.id}/beans`).send({ roasterName: "a", beanName: "b" })).status).toBe(404);
  });

  it("viewers read but can't write; baristas edit only their own brew logs", async () => {
    const owner = await newUser();
    const barista = await newUser();
    const otherBarista = await newUser();
    const viewer = await newUser();
    const ws = await newWorkspace(owner);
    await addMember(owner, ws.id, barista, "barista");
    await addMember(owner, ws.id, otherBarista, "barista");
    await addMember(owner, ws.id, viewer, "viewer");
    const bean = await newBean(owner, ws.id);
    const log = await newBrewLog(barista, ws.id, bean);
    const path = `/api/workspaces/${ws.id}/brew-logs/${log}`;

    expect((await viewer.agent.get(path)).status).toBe(200);
    expect((await viewer.agent.post(`/api/workspaces/${ws.id}/beans`).send({ roasterName: "a", beanName: "b" })).status).toBe(403);
    expect((await otherBarista.agent.patch(path).send({ rating: 1 })).status).toBe(403);
    expect((await otherBarista.agent.delete(path)).status).toBe(403);
    expect((await barista.agent.patch(path).send({ rating: 4 })).body.brewLog.rating).toBe(4);
    expect((await owner.agent.patch(path).send({ rating: 5 })).body.brewLog.rating).toBe(5);
  });
});
