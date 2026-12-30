import { describe, expect, it } from "vitest";
import { TABLE_INFO } from "../src/backup.js";
import { MATCH_KEYS } from "../src/listImport.js";
import { addMember, brewerId, newBrewer, newBean, newBrewLog, newUser, newWorkspace, styleId, type TestUser } from "./helpers.js";

// A workspace with a recipe on two grinders, a drink of it, and a brew.
async function source() {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  const post = async (path: string, body: Record<string, unknown>) => {
    const res = await owner.agent.post(`${base}/${path}`).send(body);
    expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body;
  };
  const rdt = ((await owner.agent.get(`${base}/prep-tools`)).body.tools as Array<{ id: string; name: string }>).find((t) => t.name === "RDT")!.id;
  const c40 = (await post("grinders", { name: "C40" })).grinder.id as string;
  const ode = (await post("grinders", { name: "Ode" })).grinder.id as string;
  const recipe = (
    await post("recipes", {
      name: "House V60",
      brewerId: await newBrewer(owner, ws.id, "V60"),
      styleId: await styleId(owner, ws.id, "filter", "pour_over"),
      targetDoseGrams: 15,
      targetWaterGrams: 250,
      startTrigger: "lift",
      defaultGrinderId: c40,
      grindSettings: [{ grinderId: c40, setting: 20 }, { grinderId: ode, setting: 4 }],
      prepToolIds: [rdt],
      steps: [{ stepType: "prep", label: "Weigh the grounds", records: "grounds_out" }, { stepType: "bloom", durationSec: 30, targetWaterGrams: 45 }],
    })
  ).recipe.id as string;
  const syrup = (await post("ingredients", { name: "Vanilla syrup", ingredientType: "syrup" })).ingredient.id as string;
  const drink = (await post("drinks", { name: "The Atlas", kind: "filter", defaultRecipeId: recipe, ingredients: [{ ingredientId: syrup }] })).drink.id as string;
  const bean = await newBean(owner, ws.id);
  const log = await newBrewLog(owner, ws.id, bean, { recipeId: recipe, grinderId: c40, rating: 4 });
  return { owner, ws, base, recipe, drink, bean, log, c40 };
}

const exportOf = async (user: TestUser, base: string, body: Record<string, unknown>) => {
  const res = await user.agent.post(`${base}/export`).send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};
const names = (rows: Array<{ name?: string }>) => rows.map((r) => r.name).sort();

describe("export by list (docs/api/backup.md §2b)", () => {
  it("brings what the items need, and only that", async () => {
    const { owner, base } = await source();
    const file = await exportOf(owner, base, { lists: ["recipes"] });
    expect(file).toMatchObject({ format: "barista-backup", scope: "lists", lists: ["recipes"] });
    expect(names(file.tables.recipes)).toEqual(["House V60"]);
    expect(names(file.tables.brewers)).toEqual(["V60"]);
    expect(names(file.tables.grinders)).toEqual(["C40", "Ode"]);
    expect(file.tables.recipe_steps).toHaveLength(2);
    expect(file.tables.recipe_grind_settings).toHaveLength(2);
    expect(names(file.tables.prep_tools)).toEqual(["RDT"]);
    expect(file.tables.recipe_prep_tools).toHaveLength(1);
    expect(file.tables.brewer_methods).toHaveLength(1);
    expect(file.tables.recipe_styles).toHaveLength(1);
    for (const none of ["beans", "brew_logs", "drinks", "ingredients", "menu_items"]) expect(file.tables[none], none).toEqual([]);

    // A drink brings its recipe and ingredients; a brew its bean and recipe.
    const drinks = await exportOf(owner, base, { lists: ["drinks"] });
    expect(names(drinks.tables.ingredients)).toEqual(["Vanilla syrup"]);
    expect(names(drinks.tables.recipes)).toEqual(["House V60"]);
    const journal = await exportOf(owner, base, { lists: ["brew_logs"] });
    expect(journal.tables.beans).toHaveLength(1);
    expect(names(journal.tables.recipes)).toEqual(["House V60"]);
  });

  it("brings what was sent to the AI only when asked", async () => {
    const { owner, base, log } = await source();
    const { db } = await import("../src/db.js");
    const { llmAnalyses } = await import("@barista/shared/schema");
    const sent = { redactionVersion: 1 as const, sections: ["core"], system: "You are an expert.", input: {} };
    await db.insert(llmAnalyses).values({ id: crypto.randomUUID(), brewLogId: log, reasoning: "r", suggestedGrindDelta: "finer", suggestedTempDelta: 0, request: sent });
    expect((await exportOf(owner, base, { lists: ["brew_logs"] })).tables.llm_analyses[0]).not.toHaveProperty("request");
    expect((await exportOf(owner, base, { lists: ["brew_logs"], ids: { brew_logs: [log] }, aiRequests: true })).tables.llm_analyses[0].request).toEqual(sent);
  });

  it("can take only some items of a list", async () => {
    const { owner, base, c40 } = await source();
    const file = await exportOf(owner, base, { lists: ["grinders"], ids: { grinders: [c40] } });
    expect(names(file.tables.grinders)).toEqual(["C40"]);
    expect(file.tables.recipes).toEqual([]);
  });

  it("is for owners only", async () => {
    const { owner, ws, base } = await source();
    const barista = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    expect((await barista.agent.post(`${base}/export`).send({ lists: ["recipes"] })).status).toBe(403);
    expect((await barista.agent.post(`${base}/import/preview`).send({ file: {} })).status).toBe(403);
    expect((await owner.agent.post(`${base}/export`).send({ lists: ["menu"] })).status).toBe(400);
  });
});

describe("import by list", () => {
  it("matches what the workspace has by name, adds the rest, and the preview says so", async () => {
    const { owner, base } = await source();
    const file = await exportOf(owner, base, { lists: ["recipes"] });
    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    await newBrewer(other, target.id, "V60");
    const theirC40 = (await other.agent.post(`${tbase}/grinders`).send({ name: "c40" })).body.grinder.id as string;

    const preview = await other.agent.post(`${tbase}/import/preview`).send({ file });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const byTable = Object.fromEntries((preview.body.tables as Array<{ table: string }>).map((t) => [t.table, t]));
    expect(byTable.recipes).toEqual({ table: "recipes", added: ["House V60"], matched: [] });
    expect(byTable.grinders).toEqual({ table: "grinders", added: ["Ode"], matched: [{ name: "C40", existing: "c40" }] });
    expect(byTable.brewers).toEqual({ table: "brewers", added: [], matched: [{ name: "V60", existing: "V60" }] });
    expect(byTable.prep_tools).toEqual({ table: "prep_tools", added: [], matched: [{ name: "RDT", existing: "RDT" }] });
    expect(preview.body.details).toEqual({ recipe_steps: 2, recipe_grind_settings: 2, recipe_prep_tools: 1 });
    expect((await other.agent.get(`${tbase}/recipes`)).body.recipes).toEqual([]); // nothing written yet

    const done = await other.agent.post(`${tbase}/import`).send({ file });
    expect(done.status).toBe(200);
    expect({ tables: done.body.tables, details: done.body.details }).toEqual({ tables: preview.body.tables, details: preview.body.details });
    const [recipe] = (await other.agent.get(`${tbase}/recipes`)).body.recipes;
    expect(recipe).toMatchObject({ name: "House V60", startTrigger: "lift", brewer: { name: "V60" }, defaultGrinderId: theirC40, style: { brewsLike: "pour_over" } });
    expect(recipe.grindSettings.map((g: { grinderName: string }) => g.grinderName).sort()).toEqual(["Ode", "c40"]);
    expect(recipe.steps.map((s: { records: string | null }) => s.records)).toEqual(["grounds_out", null]);
    const theirRdt = (await other.agent.get(`${tbase}/prep-tools`)).body.tools.find((t: { name: string }) => t.name === "RDT").id;
    expect(recipe.prepToolIds).toEqual([theirRdt]);

    // Again: everything's there now. As copies: a renamed recipe.
    const again = await other.agent.post(`${tbase}/import`).send({ file });
    expect(again.body.tables.find((t: { table: string }) => t.table === "recipes")).toEqual({ table: "recipes", added: [], matched: [{ name: "House V60", existing: "House V60" }] });
    const copies = await other.agent.post(`${tbase}/import`).send({ file, duplicates: "copy" });
    expect(copies.body.tables.find((t: { table: string }) => t.table === "recipes").added).toEqual(["House V60 (2)"]);
    // What a copy needs is still reused, not copied.
    expect(names((await other.agent.get(`${tbase}/grinders`)).body.grinders)).toEqual(["Ode", "c40"]);
    expect(names((await other.agent.get(`${tbase}/recipes`)).body.recipes)).toEqual(["House V60", "House V60 (2)"]);
  });

  it("test_GRIND_DIAL_32_refuses_a_grinder_that_counts_in_turns_on_one_side_only", async () => {
    const { owner, base, c40 } = await source();
    const plainFile = await exportOf(owner, base, { lists: ["recipes"] });
    const turnsFile = { ...plainFile, tables: { ...plainFile.tables, grinders: plainFile.tables.grinders.map((g: { id: string }) => (g.id === c40 ? { ...g, dialStyle: "turns", clicksPerTurn: 60 } : g)) } };
    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    const { id } = (await other.agent.post(`${tbase}/grinders`).send({ name: "c40", dialStyle: "numbers", clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3 })).body.grinder;
    const send = (path: string, file: unknown, extra = {}) => other.agent.post(`${tbase}/${path}`).send({ file, ...extra });

    for (const path of ["import/preview", "import"]) {
      const res = await send(path, plainFile);
      expect(res.status, path).toBe(409);
      expect(res.body.error).toBe("c40 counts in turns here but not in the file. Give both the same dial style first.");
    }
    // A file from before dial styles has plain numbers.
    const old = { ...plainFile, tables: { ...plainFile.tables, grinders: plainFile.tables.grinders.map(({ dialStyle: _d, numbersBackwards: _b, ...g }: Record<string, unknown>) => g) } };
    expect((await send("import", old)).status).toBe(409);
    expect((await other.agent.get(`${tbase}/recipes`)).body.recipes).toEqual([]);
    expect(names((await other.agent.get(`${tbase}/grinders`)).body.grinders)).toEqual(["c40"]);

    // Workspace setup goes through the same import, with a plain number grinder.
    const methods = (await other.agent.get(`${tbase}/brewer-methods`)).body.methods as Array<{ id: string; builtin: string }>;
    const setup = await other.agent.post(`${tbase}/setup`).send({
      brewers: [],
      customBrewers: [{ name: "Dripper", methodId: methods.find((m) => m.builtin === "filter")!.id }],
      grinder: { name: "C40", startingPoints: [] },
    });
    expect(setup.status, JSON.stringify(setup.body)).toBe(409);
    expect((await other.agent.get(`${tbase}/brewers`)).body.brewers).toEqual([]);

    // Both in turns: fine, also when they write them differently.
    expect((await send("import", turnsFile)).status).toBe(200);
    // As a copy, the file's grinder doesn't meet the one here.
    expect((await send("import/preview", plainFile, { lists: ["recipes"], duplicates: "copy" })).status).toBe(409);
    const grindersOnly = await exportOf(owner, base, { lists: ["grinders"] });
    expect((await send("import/preview", grindersOnly, { duplicates: "copy" })).status).toBe(200);

    // The other way round.
    await other.agent.delete(`${tbase}/grinders/${id}`);
    await other.agent.post(`${tbase}/grinders`).send({ name: "C40" });
    const res = await send("import", turnsFile);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("C40 counts in turns in the file but not here. Give both the same dial style first.");
  });

  it("vessels export picked ones, import by name, and a brew brings its own", async () => {
    const { owner, ws, base, bean } = await source();
    const vessel = async (name: string, weightGrams: number) => (await owner.agent.post(`${base}/vessels`).send({ name, weightGrams })).body.vessel.id as string;
    const carafe = await vessel("Carafe", 312.5);
    await vessel("Mug", 280);
    const picked = await exportOf(owner, base, { lists: ["vessels"], ids: { vessels: [carafe] } });
    expect(names(picked.tables.vessels)).toEqual(["Carafe"]);

    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    await other.agent.post(`${tbase}/vessels`).send({ name: "carafe", weightGrams: 100 });
    const done = await other.agent.post(`${tbase}/import`).send({ file: await exportOf(owner, base, { lists: ["vessels"] }) });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const listed = (await other.agent.get(`${tbase}/vessels`)).body.vessels as Array<{ name: string; weightGrams: number }>;
    expect(listed.map((v) => [v.name, v.weightGrams])).toEqual([["carafe", 100], ["Mug", 280]]); // matched by name, the rest added

    const log = await newBrewLog(owner, ws.id, bean, { actualYieldGrams: 225, vesselId: carafe, vesselWeightGrams: 312.5 });
    const third = await newUser();
    const thirdWs = await newWorkspace(third);
    const brews = await exportOf(owner, base, { lists: ["brew_logs"], ids: { brew_logs: [log] } });
    expect(names(brews.tables.vessels)).toEqual(["Carafe"]);
    expect((await third.agent.post(`/api/workspaces/${thirdWs.id}/import`).send({ file: brews })).status).toBe(200);
    const imported = (await third.agent.get(`/api/workspaces/${thirdWs.id}/brew-logs`)).body.brewLogs;
    expect(imported[0]).toMatchObject({ actualYieldGrams: 225, vesselWeightGrams: 312.5, vessel: { name: "Carafe" } });
  });

  it("a prep tool brings the brewers it's offered for, matched by name", async () => {
    const { owner, ws, base } = await source();
    const v60 = await brewerId(owner, ws.id, "V60");
    const tool = (await owner.agent.post(`${base}/prep-tools`).send({ name: "Paper sandwich", methodKinds: ["espresso"], brewerIds: [v60] })).body.tool.id as string;
    const file = await exportOf(owner, base, { lists: ["prep_tools"], ids: { prep_tools: [tool] } });
    expect(names(file.tables.prep_tools)).toEqual(["Paper sandwich"]);
    expect(names(file.tables.brewers)).toEqual(["V60"]);
    expect(file.tables.prep_tool_brewers).toHaveLength(1);

    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    const theirV60 = await newBrewer(other, target.id, "V60");
    expect((await other.agent.post(`${tbase}/import`).send({ file })).status).toBe(200);
    const imported = (await other.agent.get(`${tbase}/prep-tools`)).body.tools.find((t: { name: string }) => t.name === "Paper sandwich");
    expect(imported).toMatchObject({ methodKinds: ["espresso"], brewerIds: [theirV60] });
  });

  it("a brew problem brings the brewers it's offered for, matched by name", async () => {
    const { owner, ws, base } = await source();
    const v60 = await brewerId(owner, ws.id, "V60");
    const problem = (await owner.agent.post(`${base}/brew-problems`).send({ name: "Paper taste", methodKinds: ["espresso"], brewerIds: [v60] })).body.problem.id as string;
    const file = await exportOf(owner, base, { lists: ["brew_problems"], ids: { brew_problems: [problem] } });
    expect(names(file.tables.brew_problems)).toEqual(["Paper taste"]);
    expect(names(file.tables.brewers)).toEqual(["V60"]);
    expect(file.tables.brew_problem_brewers).toHaveLength(1);

    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    const theirV60 = await newBrewer(other, target.id, "V60");
    expect((await other.agent.post(`${tbase}/import`).send({ file })).status).toBe(200);
    const imported = (await other.agent.get(`${tbase}/brew-problems`)).body.problems.find((p: { name: string }) => p.name === "Paper taste");
    expect(imported).toMatchObject({ methodKinds: ["espresso"], brewerIds: [theirV60] });
  });

  it("notes export picked ones, import matched by title, and copy with the title numbered", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}`;
    const note = async (title: string, text: string) => (await owner.agent.post(`${base}/notes`).send({ title, blocks: [{ id: "t1", type: "text", text }] })).body.note.id as string;
    const descaling = await note("Descaling", "20 g citric acid per 1 L");
    await note("Burr cleaning", "Every 3 months");
    const picked = await exportOf(owner, base, { lists: ["notes"], ids: { notes: [descaling] } });
    expect(picked.tables.notes.map((n: { title: string }) => n.title)).toEqual(["Descaling"]);

    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    await other.agent.post(`${tbase}/notes`).send({ title: "descaling", blocks: [{ id: "t1", type: "text", text: "theirs" }] });
    const done = await other.agent.post(`${tbase}/import`).send({ file: await exportOf(owner, base, { lists: ["notes"] }) });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.tables.find((t: { table: string }) => t.table === "notes")).toEqual({ table: "notes", added: ["Burr cleaning"], matched: [{ name: "Descaling", existing: "descaling" }] });
    const listed = (await other.agent.get(`${tbase}/notes`)).body.notes as Array<{ title: string; blocks: Array<{ text: string }> }>;
    expect(listed.map((n) => [n.title, n.blocks[0]!.text]).sort()).toEqual([["Burr cleaning", "Every 3 months"], ["descaling", "theirs"]]);

    const copy = await owner.agent.post(`${base}/import`).send({ file: picked, lists: ["notes"], duplicates: "copy" });
    expect(copy.body.tables.find((t: { table: string }) => t.table === "notes").added).toEqual(["Descaling (2)"]);
  });

  it("a bean copied back into its own workspace gets its bean name numbered, its process reused", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}`;
    const bean = await newBean(owner, ws.id, { roasterName: "Test Roaster", beanName: "Test Bean" });
    const file = await exportOf(owner, base, { lists: ["beans"], ids: { beans: [bean] } });
    const preview = await owner.agent.post(`${base}/import/preview`).send({ file, lists: ["beans"] });
    expect(preview.body.tables.find((t: { table: string }) => t.table === "beans")).toEqual({ table: "beans", added: [], matched: [{ name: "Test Roaster Test Bean", existing: "Test Roaster Test Bean" }] });
    const copy = await owner.agent.post(`${base}/import`).send({ file, lists: ["beans"], duplicates: "copy" });
    expect(copy.body.tables.find((t: { table: string }) => t.table === "beans").added).toEqual(["Test Roaster Test Bean (2)"]);
    await owner.agent.post(`${base}/import`).send({ file, lists: ["beans"], duplicates: "copy" });
    const beans = (await owner.agent.get(`${base}/beans`)).body.beans as Array<{ roasterName: string; beanName: string }>;
    expect(beans.map((b) => `${b.roasterName} | ${b.beanName}`).sort()).toEqual(["Test Roaster | Test Bean", "Test Roaster | Test Bean (2)", "Test Roaster | Test Bean (3)"]);
  });

  it("two bags of the same bean (different roast dates) stay two beans, each with its own brews", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}`;
    const early = await newBean(owner, ws.id, { roasterName: "R", beanName: "Test Bean", roastDate: "2026-10-01" });
    const late = await newBean(owner, ws.id, { roasterName: "R", beanName: "Test Bean", roastDate: "2026-10-15" });
    await newBrewLog(owner, ws.id, early, { rating: 3, timestamp: "2026-10-05T08:00:00Z" });
    await newBrewLog(owner, ws.id, late, { rating: 5, timestamp: "2026-10-20T08:00:00Z" });
    const file = await exportOf(owner, base, { lists: ["brew_logs"] });

    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    const preview = await other.agent.post(`${tbase}/import/preview`).send({ file });
    expect(preview.body.tables.find((t: { table: string }) => t.table === "beans")).toEqual({
      table: "beans",
      added: expect.arrayContaining(["R Test Bean (roasted 2026-10-01)", "R Test Bean (roasted 2026-10-15)"]),
      matched: [],
    });
    await other.agent.post(`${tbase}/import`).send({ file });
    const beans = (await other.agent.get(`${tbase}/beans`)).body.beans as Array<{ id: string; roastDate: string }>;
    expect(beans.map((b) => b.roastDate.slice(0, 10)).sort()).toEqual(["2026-10-01", "2026-10-15"]);
    const logs = (await other.agent.get(`${tbase}/brew-logs`)).body.brewLogs as Array<{ beanId: string; rating: number }>;
    const roastOf = (l: { beanId: string }) => beans.find((b) => b.id === l.beanId)!.roastDate.slice(0, 10);
    expect(logs.map((l) => [l.rating, roastOf(l)]).sort()).toEqual([[3, "2026-10-01"], [5, "2026-10-15"]]);

    // Back into the workspace that has both: each bag matches its own.
    for (const [id, day] of [[early, "2026-10-01"], [late, "2026-10-15"]] as const) {
      const one = await exportOf(owner, base, { lists: ["beans"], ids: { beans: [id] } });
      const again = await owner.agent.post(`${base}/import/preview`).send({ file: one });
      expect(again.body.tables.find((t: { table: string }) => t.table === "beans")).toEqual({ table: "beans", added: [], matched: [{ name: `R Test Bean (roasted ${day})`, existing: `R Test Bean (roasted ${day})` }] });
    }
  });

  it("never adds the same brew twice, and gives imported brews to the importer", async () => {
    const { owner, base } = await source();
    const file = await exportOf(owner, base, { lists: ["brew_logs"] });
    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    await other.agent.post(`${tbase}/import`).send({ file });
    await other.agent.post(`${tbase}/import`).send({ file, duplicates: "copy" });
    const logs = (await other.agent.get(`${tbase}/brew-logs`)).body.brewLogs;
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ rating: 4, brewedBy: { email: other.email }, recipe: { name: "House V60" }, grinder: { name: "C40" } });
  });

  it("STEP-TEMPS-17: a version 7 list file's pour temp on a wait becomes its kettle setting", async () => {
    const { owner, base } = await source();
    const file = await exportOf(owner, base, { lists: ["recipes"] });
    const steps = file.tables.recipe_steps.map((s: { stepType: string }) => (s.stepType === "bloom" ? { ...s, stepType: "wait", targetWaterGrams: null, targetTempC: 90, kettleSetC: null } : s));
    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    const res = await other.agent.post(`${tbase}/import`).send({ file: { ...file, version: 7, tables: { ...file.tables, recipe_steps: steps } } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await other.agent.get(`${tbase}/recipes`)).body.recipes[0].steps[1]).toMatchObject({ stepType: "wait", targetTempC: null, kettleSetC: 90 });
  });

  it("STEP-TEMPS-17: a version 8 list file's step temps follow the target if its recipe's did", async () => {
    const { owner, base } = await source();
    const file = await exportOf(owner, base, { lists: ["recipes"] });
    const recipes = file.tables.recipes.map((r: object) => ({ ...r, targetTempC: 94, stepTempsFollowBrew: true }));
    const steps = file.tables.recipe_steps.map(({ tempOffsetC: _t, kettleOffsetC: _k, ...s }: Record<string, unknown>) => (s.stepType === "bloom" ? { ...s, targetTempC: 85, kettleSetC: 94 } : s));
    const other = await newUser();
    const tbase = `/api/workspaces/${(await newWorkspace(other)).id}`;
    const res = await other.agent.post(`${tbase}/import`).send({ file: { ...file, version: 8, tables: { ...file.tables, recipes, recipe_steps: steps } } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await other.agent.get(`${tbase}/recipes`)).body.recipes[0].steps[1]).toMatchObject({ stepType: "bloom", targetTempC: null, tempOffsetC: -9, kettleSetC: null, kettleOffsetC: 0 });
  });

  it("takes a list at a time from a whole backup", async () => {
    const { owner, ws } = await source();
    const backup = (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body;
    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    const res = await other.agent.post(`${tbase}/import`).send({ file: backup, lists: ["drinks"] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.lists).toEqual(["drinks"]);
    expect(names((await other.agent.get(`${tbase}/drinks`)).body.drinks)).toEqual(["The Atlas"]);
    expect(names((await other.agent.get(`${tbase}/ingredients`)).body.ingredients)).toEqual(["Vanilla syrup"]);
    expect((await other.agent.get(`${tbase}/beans`)).body.beans).toEqual([]);
    expect((await other.agent.get(`${tbase}/brew-logs`)).body.brewLogs).toEqual([]);
  });

  it("refuses a bad file or a list the file doesn't have, writing nothing", async () => {
    const { owner, base } = await source();
    const file = await exportOf(owner, base, { lists: ["grinders"] });
    const other = await newUser();
    const target = await newWorkspace(other);
    const tbase = `/api/workspaces/${target.id}`;
    expect((await other.agent.post(`${tbase}/import`).send({ file: { format: "nope" } })).status).toBe(400);
    const missing = await other.agent.post(`${tbase}/import`).send({ file, lists: ["recipes"] });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toMatch(/no recipes/);
    const broken = { ...file, tables: { ...file.tables, grinders: [{ ...file.tables.grinders[0], burrType: "square" }] } };
    expect((await other.agent.post(`${tbase}/import`).send({ file: broken })).status).toBe(400);
    expect((await other.agent.get(`${tbase}/grinders`)).body.grinders).toEqual([]);
  });

  it("every top-level table has a match key", () => {
    const top = TABLE_INFO.filter((t) => t.scope === "workspace").map((t) => t.name);
    expect(top.filter((name) => !MATCH_KEYS[name])).toEqual([]);
  });
});
