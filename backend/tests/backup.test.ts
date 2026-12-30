import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq, is } from "drizzle-orm";
import { getTableConfig, MySqlTable } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import * as schema from "@barista/shared/schema";
import { freezeYearInCoffee } from "@barista/shared/yearFreeze";
import { BACKUP_TABLES, BACKUP_VERSION, COLUMN_TYPES, NOT_BACKED_UP, TABLE_INFO } from "../src/backup.js";
import { db } from "../src/db.js";
import { addMember, brewerId, newBrewer, menuAdd, menuSection, newBean, newBrewLog, newUser, newWorkspace, styleId, type TestUser } from "./helpers.js";

// What was sent to the AI, saved with an analysis and a suggestion.
const SENT = { redactionVersion: 1 as const, sections: ["core", "end"], system: "You are an expert.", input: { brew: { rating: 4 } } };

// A workspace with something in every table a backup has.
async function populated() {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  const post = async (path: string, body: Record<string, unknown>) => {
    const res = await owner.agent.post(`${base}/${path}`).send(body);
    expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body;
  };
  expect((await owner.agent.patch(`${base}/settings`).send({ roastScale: "levels", hiddenFields: ["brew.tds"] })).status).toBe(200);
  expect((await owner.agent.patch(`${base}/menu`).send({ title: "Our bar", currency: "USD" })).status).toBe(200);

  const yeast = (await post("bean-processes", { name: "Yeast inoculated" })).process.id as string;
  await post("brewer-methods", { name: "Siphon", behaviour: "filter" });
  const c40 = (await post("grinders", { name: "C40", startingSetting: 22, startingPoints: [{ method: "filter", style: "cold_brew", setting: 30 }], typicalSettings: [{ method: "filter", style: null, from: 22, to: 28, url: "https://example.com/c40" }], offsetMode: "typed", offsetValue: -2.5, unavailableMethods: ["espresso"] })).grinder.id as string;
  const nano = (await post("roasting-machines", { name: "Nano 7", capacityGrams: 120 })).machine.id as string;
  const guji = (await post("green-coffees", { name: "Guji", processId: yeast, varieties: ["74110"], species: ["arabica"], originArea: "africa", weightBoughtGrams: 1000 })).greenCoffee.id as string;
  await post("roasts", { greenCoffeeId: guji, machineId: nano, greenGrams: 120, roastedGrams: 103, roastType: "filter", detailedRoastLevel: "city", firstCrackSec: 420, totalSec: 540 });
  const water = (await post("water-profiles", { name: "TWW", tdsPpm: 120 })).waterProfile.id as string;
  const carafe = (await post("vessels", { name: "Carafe", weightGrams: 312.5 })).vessel.id as string;
  await post("containers", { name: "Atmos", weightGrams: 386.25 });
  const sam = (await post("guests", { name: "Sam", notes: "oat milk" })).guest.id as string;
  const v60 = await newBrewer(owner, ws.id, "V60");
  await owner.agent.patch(`${base}/brewers/${v60}`).send({ startTrigger: "lift" });
  const stalled = (await post("brew-problems", { name: "Paper taste", methodKinds: ["espresso"], brewerIds: [v60] })).problem.id as string;
  const note = (
    await post("notes", {
      title: "Descaling",
      blocks: [
        { id: "t1", type: "text", text: "- Portafilter out\n- Rinse **twice**" },
        { id: "c1", type: "calculator", title: "Descaler", inputs: [{ key: "water", label: "Water", unit: "L", value: 1.8 }], results: [{ key: "powder", label: "Powder", unit: "g", formula: "water * 20", decimals: 0 }] },
      ],
    })
  ).note.id as string;
  await owner.agent.patch(`${base}/notes/${note}`).send({ pinned: true });
  const wdt = (await post("prep-tools", { name: "Needle", methodKinds: ["espresso"], brewerIds: [v60] })).tool.id as string;
  const recipe = (
    await post("recipes", {
      name: "House V60",
      brewerId: v60,
      styleId: await styleId(owner, ws.id, "filter", "pour_over"),
      targetDoseGrams: 15,
      targetWaterGrams: 250,
      startTrigger: "either",
      defaultGrinderId: c40,
      grindSettings: [{ grinderId: c40, setting: 20 }],
      prepToolIds: [wdt],
      steps: [
        { stepType: "prep", label: "Weigh the beans", records: "beans_in" },
        { stepType: "bloom", durationSec: 30, targetWaterGrams: 45 },
        { stepType: "pour", durationSec: 60, targetWaterGrams: 250 },
      ],
    })
  ).recipe.id as string;
  await post("recipes", { name: "House V60, finer", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250, parentRecipeId: recipe });
  const syrup = (await post("ingredients", { name: "Vanilla syrup", ingredientType: "syrup" })).ingredient.id as string;
  const category = (await post("drink-categories", { name: "Signature" })).category.id as string;
  const drink = (await post("drinks", { name: "The Atlas", kind: "filter", defaultRecipeId: recipe, categoryId: category, ingredients: [{ ingredientId: syrup }] })).drink.id as string;
  await post("drinks", { name: "Atlas iced", kind: "filter", parentDrinkId: drink });
  const section = await menuSection(owner, ws.id, "Coffee");
  await menuAdd(owner, ws.id, section, { itemType: "drink", drinkId: drink });
  await menuAdd(owner, ws.id, section, { itemType: "beans", beanFields: ["origin"] });
  const croissant = (await post("menu/other-items", { name: "Almond croissant", description: "Baked daily" })).otherItems[0].id as string;
  await menuAdd(owner, ws.id, section, { itemType: "other", otherItemId: croissant, sizes: [{ label: "One", price: 3.5 }, { label: "Two", price: 6 }] });

  const bean = await newBean(owner, ws.id, { roastDate: "2026-10-01", varieties: ["Geisha"], species: ["arabica"], review: "Floral, would buy again" });
  await owner.agent.post(`${base}/beans/${bean}/freeze`).send({ date: "2026-10-05" });
  const log = await newBrewLog(owner, ws.id, bean, {
    recipeId: recipe,
    grinderId: c40,
    waterProfileId: water,
    actualYieldGrams: 225,
    vesselId: carafe,
    vesselWeightGrams: 312.5,
    drinkId: drink,
    toolIds: [wdt],
    problemIds: [stalled],
    guestIds: [sam], // who it was for (backlog 67)
    unnamedGuests: 1,
    flavors: ["fruity.citrus.lemon", "sweet"],
    marks: [{ kind: "step_end", stepOrder: 1, atSec: 31.5 }],
    rating: 3.5, // a half step survives the round trip
    tastingNotes: "Sweet",
  });
  // A cold brew batch with a serving (docs/api/brew-servings.md §6c).
  const fridge = (await post("recipes", { name: "Fridge", brewerId: v60, styleId: await styleId(owner, ws.id, "filter", "cold_brew"), targetDoseGrams: 40, targetWaterGrams: 400 })).recipe.id as string;
  const batch = await newBrewLog(owner, ws.id, bean, { recipeId: fridge, timestamp: "2026-10-02T08:00:00.000Z", actualDoseGrams: 40, actualWaterGrams: 400, actualYieldGrams: 310 });
  // An experiment of the workspace's own template, and one of a built-in
  // whose options name recipes (docs/api/experiments.md §6d), with a brew.
  const template = (await post("experiment-templates", { name: "Hot or not", variable: "temperature", options: [{ key: "a", label: "88 °C", tempC: 88 }, { key: "b", label: "93 °C", tempC: 93 }] })).template.id as string;
  await post("experiments", { templateId: template, beanId: bean, recipeId: recipe, mode: "sideBySide", blind: true, options: [{ key: "a", label: "88 °C", tempC: 88 }, { key: "b", label: "93 °C", tempC: 93 }] });
  const run = (await post("experiments", { templateKey: "bloomLength", beanId: bean, recipeId: recipe, mode: "spread", options: [{ key: "a", label: "30 s bloom", recipeId: recipe }, { key: "b", label: "90 s bloom", recipeId: fridge }] })).experiment.id as string;
  await owner.agent.patch(`${base}/brew-logs/${log}`).send({ experimentId: run, experimentOption: "a", sweetness: 4, clarity: 5 });
  await owner.agent.patch(`${base}/experiments/${run}`).send({ status: "concluded", preferredOption: "a", note: "Short bloom" });
  // A variation of it, with a grinder and baseline (the self-reference and the new references).
  await post("experiments", { variationOfId: run, beanId: bean, recipeId: recipe, mode: "spread", grinderId: c40, baseline: { tempC: 90, grindSetting: 20, waterProfileId: water }, options: [{ key: "a", label: "30 s bloom", recipeId: recipe }, { key: "b", label: "90 s bloom", recipeId: fridge }] });
  await post(`brew-logs/${batch}/servings`, { concentrateGrams: 120, diluentGrams: 90, dilutedWith: "milk", rating: 4.5, tastingNotes: "Rich", flavors: ["sweet"], guestId: sam });
  await db.insert(schema.llmAnalyses).values({ id: randomUUID(), brewLogId: log, reasoning: "Fine", suggestedGrindDelta: "finer", suggestedTempDelta: 1, request: SENT });
  await db.insert(schema.parameterSuggestions).values({ id: randomUUID(), beanId: bean, recipeId: recipe, brewerId: v60, grinderId: c40, source: "beanRecipe", maxBrews: 5, status: "done", reasoning: "Stay", batchDoseGrams: 15, batchWaterGrams: 250, grindSetting: 20, tempC: 94, ratio: 16.5, confidence: "low", request: SENT });
  await db.insert(schema.recaps).values({ id: randomUUID(), workspaceId: ws.id, userId: owner.id, kind: "monthly", periodStart: "2026-10-01", scope: "mine", status: "done", summary: "A steady month.", highlights: ["Try a finer grind"] });
  await owner.agent.patch(`${base}/grinders/${c40}`).send({ archived: true });
  return { owner, ws, base };
}

// What the workspace looks like through the API, without IDs (they differ
// after a restore) and with lists in a stable order.
const LISTS = ["bean-processes", "brewer-methods", "recipe-styles", "grinders", "roasting-machines", "green-coffees", "roasts", "water-profiles", "guests", "containers", "prep-tools", "brew-problems", "notes", "brewers", "beans", "recipes", "ingredients", "drink-categories", "drinks", "menu", "brew-logs"];
function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "id" && !/Ids?$/.test(key) && key !== "total")
      .map(([key, v]) => [key, strip(v)]),
  );
}
const sorted = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(sorted).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) : value;
async function workspaceOf(user: TestUser, workspaceId: string) {
  const list = (await user.agent.get("/api/workspaces")).body.workspaces as Array<Record<string, unknown> & { id: string }>;
  return list.find((w) => w.id === workspaceId)!;
}
async function snapshot(user: TestUser, workspaceId: string) {
  const out: Record<string, unknown> = {};
  for (const list of LISTS) {
    const res = await user.agent.get(`/api/workspaces/${workspaceId}/${list}`);
    expect(res.status, list).toBe(200);
    out[list] = Object.fromEntries(Object.entries(res.body as Record<string, unknown>).map(([k, v]) => [k, sorted(strip(v))]));
  }
  const logs = (await user.agent.get(`/api/workspaces/${workspaceId}/brew-logs`)).body.brewLogs as Array<{ id: string }>;
  out.servings = await Promise.all(logs.map(async (l) => sorted(strip((await user.agent.get(`/api/workspaces/${workspaceId}/brew-logs/${l.id}/servings`)).body.servings))));
  out.analyses = await Promise.all(logs.map(async (l) => strip((await user.agent.get(`/api/workspaces/${workspaceId}/brew-logs/${l.id}`)).body.brewLog.latestAnalysis)));
  const ws = await workspaceOf(user, workspaceId);
  out.workspace = { settings: ws.settings, menuTitle: ws.menuTitle, menuCurrency: ws.menuCurrency };
  return out;
}

describe("workspace backup and restore (docs/api/backup.md §2b)", () => {
  it("the docs' example file has the current version", () => {
    const docs = readFileSync(new URL("../../docs/api/backup.md", import.meta.url), "utf8");
    expect(docs).toContain(`"format": "barista-backup",\n  "version": ${BACKUP_VERSION},`);
  });

  it("restores into a new workspace that looks the same, with new IDs", async () => {
    const { owner, ws, base } = await populated();
    const res = await owner.agent.get(`${base}/backup?aiRequests=true`); // everything there is
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(new RegExp(`attachment; filename="${ws.slug}-backup-\\d{4}-\\d{2}-\\d{2}\\.json"`));
    const backup = res.body;
    expect(backup).toMatchObject({ format: "barista-backup", version: BACKUP_VERSION, workspace: { slug: ws.slug, menuTitle: "Our bar" } });
    // The test workspace has rows in every table, so the comparison below covers them all.
    // (Photos only go in a .zip with their files: a JSON file has none.)
    for (const t of TABLE_INFO) if (t.name !== "bean_photos") expect(backup.tables[t.name]?.length, t.name).toBeGreaterThan(0);
    expect(backup.tables.bean_photos).toEqual([]);
    expect(backup.tables.brew_logs[0]).toMatchObject({ brewedBy: owner.email });
    expect(backup.tables.brew_logs[0]).not.toHaveProperty("userId");
    expect(backup.tables.brew_logs[0]).not.toHaveProperty("workspaceId");

    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Copy", slug: `copy-${ws.slug}`, backup });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const copyId = restored.body.workspaceId as string;
    expect(copyId).not.toBe(ws.id);

    expect(await snapshot(owner, copyId)).toEqual(await snapshot(owner, ws.id));
    // IDs are left out above, so check the prep tool still points at the copy's V60.
    const needle = (await owner.agent.get(`/api/workspaces/${copyId}/prep-tools`)).body.tools.find((t: { name: string }) => t.name === "Needle");
    expect(needle.brewerIds).toEqual([await brewerId(owner, copyId, "V60")]);
    const paper = (await owner.agent.get(`/api/workspaces/${copyId}/brew-problems`)).body.problems.find((p: { name: string }) => p.name === "Paper taste");
    expect(paper.brewerIds).toEqual([await brewerId(owner, copyId, "V60")]);
    const copyRecipe = (await owner.agent.get(`/api/workspaces/${copyId}/recipes`)).body.recipes.find((r: { name: string }) => r.name !== "Fridge");
    expect(copyRecipe.prepToolIds).toEqual([needle.id]);
    expect(copyRecipe.startTrigger).toBe("either");
    expect(copyRecipe.steps[0].records).toBe("beans_in");
    expect((await owner.agent.get(`/api/workspaces/${copyId}/brewers`)).body.brewers.find((b: { name: string }) => b.name === "V60").startTrigger).toBe("lift");
    const copy = await workspaceOf(owner, copyId);
    expect(copy).toMatchObject({ name: "Copy", slug: `copy-${ws.slug}`, isPublicMenuEnabled: false });
    // New IDs throughout: nothing in the copy points into the original.
    const copyBackup = (await owner.agent.get(`/api/workspaces/${copyId}/backup?aiRequests=true`)).body;
    const originalIds = new Set(Object.values(backup.tables as Record<string, Array<{ id?: string }>>).flatMap((rows) => rows.map((r) => r.id)));
    expect(JSON.stringify(copyBackup.tables).match(/[0-9a-f]{8}-[0-9a-f-]{27}/g)?.some((id) => originalIds.has(id))).toBe(false);
  });

  it("leaves out what was sent to the AI unless asked, and restores it when it's there", async () => {
    const { owner, base } = await populated();
    const plain = (await owner.agent.get(`${base}/backup`)).body;
    expect(plain.tables.llm_analyses[0]).not.toHaveProperty("request");
    expect(plain.tables.parameter_suggestions[0]).not.toHaveProperty("request");
    expect((await owner.agent.get(`${base}/backup?aiRequests=maybe`)).status).toBe(400);

    const full = (await owner.agent.get(`${base}/backup?aiRequests=true`)).body;
    expect(full.tables.llm_analyses[0].request).toEqual(SENT);
    expect(full.tables.parameter_suggestions[0].request).toEqual(SENT);
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "With AI", slug: `ai-${randomUUID().slice(0, 8)}`, backup: full });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const copy = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/backup?aiRequests=true`)).body;
    expect(copy.tables.llm_analyses[0].request).toEqual(SENT);

    const { redactionVersion: _version, ...legacy } = SENT;
    full.tables.llm_analyses[0].request = { ...legacy, system: "old private instructions" };
    full.tables.parameter_suggestions[0].request = { ...legacy, input: { preferences: { mine: ["old private preference"] } } };
    const oldRestore = await owner.agent.post("/api/workspaces/restore").send({ name: "Legacy AI", slug: `old-${randomUUID().slice(0, 8)}`, backup: full });
    expect(oldRestore.status, JSON.stringify(oldRestore.body)).toBe(201);
    const oldBase = `/api/workspaces/${oldRestore.body.workspaceId}`;
    const oldCopy = (await owner.agent.get(`${oldBase}/backup?aiRequests=true`)).body;
    expect(oldCopy.tables.llm_analyses[0]).toMatchObject({ reasoning: "Fine", request: null });
    expect(oldCopy.tables.parameter_suggestions[0]).toMatchObject({ reasoning: "Stay", request: null });
    const exported = await owner.agent.post(`${oldBase}/export`).send({ lists: ["brew_logs"], aiRequests: true });
    expect(exported.status, JSON.stringify(exported.body)).toBe(200);
    expect(exported.body.tables.llm_analyses[0]).toMatchObject({ reasoning: "Fine", request: null });

    // Checked like any column.
    full.tables.llm_analyses[0].request = { system: 1 };
    expect((await owner.agent.post("/api/workspaces/restore").send({ name: "Bad", slug: `bad-${randomUUID().slice(0, 8)}`, backup: full })).status).toBe(400);
  });

  it("gives every restored brew to the person restoring", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const barista = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    await newBrewLog(barista, ws.id, await newBean(owner, ws.id));
    const backup = (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body;
    expect(backup.tables.brew_logs[0].brewedBy).toBe(barista.email);

    const other = await newUser();
    const restored = await other.agent.post("/api/workspaces/restore").send({ name: "Mine", slug: `mine-${ws.slug}`, backup });
    expect(restored.status).toBe(201);
    const logs = (await other.agent.get(`/api/workspaces/${restored.body.workspaceId}/brew-logs`)).body.brewLogs;
    expect(logs[0].brewedBy.email).toBe(other.email);
    const members = (await other.agent.get(`/api/workspaces/${restored.body.workspaceId}/members`)).body.members as Array<{ email: string; role: string }>;
    expect(members.map((m) => [m.email, m.role])).toEqual([[other.email, "owner"]]);
  });

  it("keeps written recap summaries, and restores only the restorer's own (docs/api/recaps.md §11c)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const barista = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    const recap = (userId: string, status: "done" | "failed" | "none", summary: string | null) => ({
      id: randomUUID(), workspaceId: ws.id, userId, kind: "monthly" as const, periodStart: "2026-10-01", scope: "mine" as const,
      status, summary, highlights: summary ? ["Try a finer grind"] : null,
    });
    await db.insert(schema.recaps).values([
      recap(owner.id, "done", "A steady month."),
      recap(barista.id, "done", "The barista's month."),
      { ...recap(owner.id, "failed", null), kind: "weekly" as const, periodStart: "2026-11-02" },
    ]);
    const backup = (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body;
    expect(backup.tables.recaps.map((r: { summary: string; brewedBy: string }) => [r.brewedBy, r.summary]).sort()).toEqual(
      [[owner.email, "A steady month."], [barista.email, "The barista's month."]].sort(),
    );

    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Recaps", slug: `recaps-${ws.slug}`, backup });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const got = await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/recaps?kind=monthly&periodStart=2026-10-01&scope=mine`);
    expect(got.body.recap).toMatchObject({ status: "done", summary: "A steady month.", highlights: ["Try a finer grind"] });
    expect(await db.select().from(schema.recaps).where(eq(schema.recaps.workspaceId, restored.body.workspaceId))).toHaveLength(1);
  });

  it("keeps Your Year in Coffee's frozen copies, and restores them as they were (docs/api/recaps.md §11c)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const bean = await newBean(owner, ws.id);
    await newBrewLog(owner, ws.id, bean, { timestamp: "2025-03-01T08:00:00.000Z", utcOffsetMinutes: 0 });
    const year = (wsId: string) => owner.agent.get(`/api/workspaces/${wsId}/recaps/year-in-coffee/2025?scope=mine`);
    const frozen = await freezeYearInCoffee(db, ws.id, owner.id, 2025, "mine", "2025-12-07"); // as the worker does
    expect(frozen.figures.recap.brews).toBe(1);
    await newBrewLog(owner, ws.id, bean, { timestamp: "2025-04-01T08:00:00.000Z", utcOffsetMinutes: 0 }); // after it froze

    const backup = (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body;
    expect(backup.tables.recaps).toHaveLength(1);
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Year", slug: `year-${ws.slug}`, backup });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    expect((await year(restored.body.workspaceId)).body).toEqual({ year: frozen, frozen: true });
  });

  it("is for owners only", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const barista = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    expect((await barista.agent.get(`/api/workspaces/${ws.id}/backup`)).status).toBe(403);
    expect((await (await newUser()).agent.get(`/api/workspaces/${ws.id}/backup`)).status).toBe(404);
  });

  it("restores a file from before vessels, and one with them", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const before = {
      ...backup,
      tables: {
        ...backup.tables,
        vessels: undefined,
        brew_logs: backup.tables.brew_logs.map(({ vesselId: _id, vesselWeightGrams: _grams, ...r }: Record<string, unknown>) => r),
      },
    };
    const old = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: before });
    expect(old.status, JSON.stringify(old.body)).toBe(201);
    const oldLogs = (await owner.agent.get(`/api/workspaces/${old.body.workspaceId}/brew-logs`)).body.brewLogs;
    expect(oldLogs[0]).toMatchObject({ actualYieldGrams: 225, vesselId: null, vesselWeightGrams: null, vessel: null });

    const same = await owner.agent.post("/api/workspaces/restore").send({ name: "New", slug: `new-${randomUUID().slice(0, 8)}`, backup });
    expect(same.status, JSON.stringify(same.body)).toBe(201);
    const logs = (await owner.agent.get(`/api/workspaces/${same.body.workspaceId}/brew-logs`)).body.brewLogs;
    expect(logs[0]).toMatchObject({ actualYieldGrams: 225, vesselWeightGrams: 312.5, vessel: { name: "Carafe" } });
  });

  it("restores a version 1 file, where a prep tool had one methodKind", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const v1 = {
      ...backup,
      version: 1,
      tables: {
        ...backup.tables,
        prep_tool_brewers: undefined,
        prep_tools: backup.tables.prep_tools.map(({ methodKinds, ...r }: Record<string, unknown> & { methodKinds: string[] }) => ({ ...r, methodKind: methodKinds[0] ?? null })),
      },
    };
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: v1 });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const tools = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/prep-tools`)).body.tools as Array<{ name: string; methodKinds: string[]; brewerIds: string[] }>;
    expect(tools.find((t) => t.name === "Needle")).toMatchObject({ methodKinds: ["espresso"], brewerIds: [] });
    expect(tools.find((t) => t.name === "RDT")).toMatchObject({ methodKinds: [] });
  });

  it("restores a version 4 file, where a brew problem had one methodKind", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const v4 = {
      ...backup,
      version: 4,
      tables: {
        ...backup.tables,
        brew_problem_brewers: undefined,
        brew_problems: backup.tables.brew_problems.map(({ methodKinds, ...r }: Record<string, unknown> & { methodKinds: string[] }) => ({ ...r, methodKind: methodKinds[0] ?? null })),
      },
    };
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: v4 });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const problems = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/brew-problems`)).body.problems as Array<{ name: string; methodKinds: string[]; brewerIds: string[] }>;
    expect(problems.find((p) => p.name === "Paper taste")).toMatchObject({ methodKinds: ["espresso"], brewerIds: [] });
    expect(problems.find((p) => p.name === "Fast drawdown")).toMatchObject({ methodKinds: ["filter"] });
    expect(problems.find((p) => p.name === "Scale not tared")).toMatchObject({ methodKinds: [] });
  });

  it("restores a version 5 file, where a roast had restDays, and keeps a resting bean resting", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    // The roast in populated() rests 7 days (filter), so its bean is resting.
    const resting = backup.tables.beans.find((b: { restingUntil: string | null }) => b.restingUntil !== null);
    expect(resting).toBeDefined();
    const v5 = { ...backup, version: 5, tables: { ...backup.tables, roasts: backup.tables.roasts.map((r: Record<string, unknown>) => ({ ...r, restDays: 7 })) } };
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: v5 });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const beans = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/beans`)).body.beans as Array<{ beanName: string; restingUntil: string | null; restingBy: string | null }>;
    expect(beans.find((b) => b.beanName === resting.beanName)).toMatchObject({ restingUntil: resting.restingUntil, restingBy: owner.id });
  });

  it("restores a version 2 file, where the bean sources meant this bag (docs/api/backup.md §2b)", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const v2 = (settings: Record<string, unknown>) => ({
      ...backup,
      version: 2,
      workspace: { ...backup.workspace, settings },
      tables: { ...backup.tables, parameter_suggestions: backup.tables.parameter_suggestions.map((r: Record<string, unknown>) => ({ ...r, source: "beanRecipe" })) },
    });
    const restore = async (file: unknown) => {
      const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: file });
      expect(restored.status, JSON.stringify(restored.body)).toBe(201);
      return (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/backup`)).body;
    };
    const onDefault = await restore(v2({ roastScale: "levels" }));
    expect(onDefault.workspace.settings).toMatchObject({ roastScale: "levels", suggestSource: "bagRecipe" });
    expect(onDefault.tables.parameter_suggestions.map((r: { source: string }) => r.source)).toEqual(["bagRecipe"]);
    expect((await restore(v2({ suggestSource: "bean" }))).workspace.settings.suggestSource).toBe("bag");
    expect((await restore(v2({ suggestSource: "recipe" }))).workspace.settings.suggestSource).toBe("recipe");
  });

  it("restores a version 3 file, before steps said whether they scale (docs/api/backup.md §2b)", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const steps = ["bloom", "swirl", "press"].map((stepType, i) => ({ ...backup.tables.recipe_steps[0], id: randomUUID(), stepOrder: i + 1, stepType, scalesWithBatch: undefined }));
    const v3 = { ...backup, version: 3, tables: { ...backup.tables, recipe_steps: steps } };
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: v3 });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const after = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/backup`)).body;
    expect(after.tables.recipe_steps.map((r: { stepType: string; scalesWithBatch: boolean }) => [r.stepType, r.scalesWithBatch]).sort()).toEqual([["bloom", true], ["press", true], ["swirl", false]]);
  });

  it("STEP-TEMPS-17: a version 7 file's pour temps on steps that don't pour move as migration 0154 did", async () => {
    const { owner, base } = await populated();
    const gaggia = (await owner.agent.post(`${base}/brewers`).send({ name: "Gaggia", kind: "espresso" })).body.brewer.id;
    expect((await owner.agent.post(`${base}/recipes`).send({ name: "Shot", brewerId: gaggia, targetDoseGrams: 18, expectedYieldGrams: 36 })).status).toBe(201);
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const recipeId = (name: string) => backup.tables.recipes.find((r: { name: string }) => r.name === name).id;
    const step = (name: string, stepOrder: number, stepType: string, targetTempC: number | null, kettleSetC?: number | null) => {
      const { kettleSetC: _kettle, ...row } = backup.tables.recipe_steps[0];
      return { ...row, id: randomUUID(), recipeId: recipeId(name), stepOrder, stepType, records: null, targetTempC, ...(kettleSetC === undefined ? {} : { kettleSetC }) };
    };
    const steps = [
      step("House V60", 1, "bloom", 85, null), step("House V60", 2, "wait", 90, null), step("House V60", 3, "swirl", 90, 92), step("House V60", 4, "stir", 88), step("House V60", 5, "press", null, 91),
      step("Shot", 1, "preinfusion", 90, null), step("Shot", 2, "soak", 91, null),
    ];
    const v7 = { ...backup, version: 7, tables: { ...backup.tables, recipe_steps: steps } };
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: v7 });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const after = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/recipes`)).body.recipes as Array<{ name: string; steps: Array<{ stepType: string; targetTempC: number | null; kettleSetC: number | null }> }>;
    const temps = (name: string) => after.find((r) => r.name === name)!.steps.map((s) => [s.stepType, s.targetTempC, s.kettleSetC]);
    expect(temps("House V60")).toEqual([["bloom", 85, null], ["wait", null, 90], ["swirl", null, 92], ["stir", null, 88], ["press", null, 91]]);
    expect(temps("Shot")).toEqual([["preinfusion", 90, null], ["soak", null, null]]);
  });

  it("STEP-TEMPS-17: an older file's step temps become offsets as migration 0155 did", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const [house] = backup.tables.recipes.filter((r: { name: string }) => r.name === "House V60");
    const { tempOffsetC: _t, kettleOffsetC: _k, ...row } = backup.tables.recipe_steps[0];
    const step = (recipeId: string, stepOrder: number, stepType: string, targetTempC: number | null, kettleSetC: number | null) => ({ ...row, id: randomUUID(), recipeId, stepOrder, stepType, records: null, targetTempC, kettleSetC });
    const [off, noTarget, before] = [randomUUID(), randomUUID(), randomUUID()];
    const { parentRecipeId: _p, ...copy } = house;
    const recipes = [
      { ...house, targetTempC: 94, stepTempsFollowBrew: true },
      { ...copy, id: off, name: "Off", targetTempC: 94, stepTempsFollowBrew: false },
      { ...copy, id: noTarget, name: "No target", targetTempC: null, stepTempsFollowBrew: true },
      { ...copy, id: before, name: "Before the checkbox", targetTempC: 94 },
    ];
    const others = backup.tables.recipes.filter((r: { id: string }) => r.id !== house.id);
    // Version 7: the wait still has a pour temp, which moves to its kettle setting first (STEP-TEMPS-15).
    for (const version of [7, 8]) {
      const [pourTemp, kettle] = version === 7 ? [90, null] : [null, 90];
      const steps = recipes.flatMap((r) => [step(r.id, 1, "bloom", 85, null), step(r.id, 2, "wait", pourTemp, kettle), step(r.id, 3, "pour", 93, 94)]);
      const file = { ...backup, version, tables: { ...backup.tables, recipes: [...others, ...recipes], recipe_steps: steps } };
      const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: file });
      expect(restored.status, JSON.stringify(restored.body)).toBe(201);
      const after = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/recipes`)).body.recipes as Array<{ name: string; steps: Array<Record<string, unknown>> }>;
      const temps = (name: string) => after.find((r) => r.name === name)!.steps.map((s) => [s.targetTempC, s.tempOffsetC, s.kettleSetC, s.kettleOffsetC]);
      expect(temps("House V60"), `${version}`).toEqual([[null, -9, null, null], [null, null, null, -4], [null, -1, null, 0]]);
      for (const name of ["Off", "No target", "Before the checkbox"]) expect(temps(name), `${name}, ${version}`).toEqual([[85, null, null, null], [null, null, 90, null], [93, null, 94, null]]);
    }
  });

  it("STEP-TEMPS-17: brews' old recipe copies restore as they are, and new ones keep their offsets", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    type Log = { recipeCopy: { steps: Array<Record<string, unknown>> } | null };
    const withCopies = (change: (copy: NonNullable<Log["recipeCopy"]>) => object) => ({
      ...backup,
      tables: { ...backup.tables, brew_logs: backup.tables.brew_logs.map((r: Log) => (r.recipeCopy ? { ...r, recipeCopy: change(r.recipeCopy) } : r)) },
    });
    const old = withCopies(({ steps, ...copy }) => ({ ...copy, stepTempsFollowBrew: true, steps: steps.map(({ tempOffsetC: _t, kettleOffsetC: _k, ...s }) => s) }));
    const now = withCopies(({ steps, ...copy }) => ({ ...copy, steps: steps.map((s) => ({ ...s, targetTempC: null, tempOffsetC: -3.33, kettleOffsetC: null })) }));
    for (const file of [old, now]) {
      const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Copies", slug: `copies-${randomUUID().slice(0, 8)}`, backup: file });
      expect(restored.status, JSON.stringify(restored.body)).toBe(201);
      const after = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/backup`)).body;
      const copies = (logs: Log[]) => sorted(logs.map((l) => l.recipeCopy));
      expect(copies(after.tables.brew_logs)).toEqual(copies(file.tables.brew_logs));
    }
  });

  it("restores a file from before start triggers as none, with the same version", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const without = (rows: Array<Record<string, unknown>>) => rows.map(({ startTrigger: _gone, ...r }) => r);
    const old = { ...backup, tables: { ...backup.tables, brewers: without(backup.tables.brewers), recipes: without(backup.tables.recipes) } };
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: old });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const after = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/backup`)).body;
    expect([...after.tables.brewers, ...after.tables.recipes].every((r: { startTrigger: string | null }) => r.startTrigger === null)).toBe(true);
  });

  it("restores a file from before steps recorded a weight as none, with the same version", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const steps = backup.tables.recipe_steps.map(({ records: _gone, ...s }: Record<string, unknown>) => s);
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: { ...backup, tables: { ...backup.tables, recipe_steps: steps } } });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const after = (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/backup`)).body;
    expect(after.tables.recipe_steps).toHaveLength(steps.length);
    expect(after.tables.recipe_steps.every((s: { records: string | null }) => s.records === null)).toBe(true);
  });

  it("test_GRIND_DIAL_31_keeps_the_dial_and_restores_an_older_file_as_plain_number", async () => {
    const { owner, base } = await populated();
    const dial = { dialStyle: "numbers", clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
    await owner.agent.post(`${base}/grinders`).send({ name: "JX", ...dial, startingSetting: 34 });
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const restoredJx = async (file: unknown) => {
      const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: file });
      expect(restored.status, JSON.stringify(restored.body)).toBe(201);
      return (await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/grinders`)).body.grinders.find((g: { name: string }) => g.name === "JX");
    };
    expect(await restoredJx(backup)).toMatchObject({ ...dial, startingSetting: 34 });
    const grinders = backup.tables.grinders.map((g: Record<string, unknown>) => Object.fromEntries(Object.entries(g).filter(([key]) => !(key in dial) && !key.startsWith("offset"))));
    expect(await restoredJx({ ...backup, tables: { ...backup.tables, grinders } })).toMatchObject({ offsetMode: "learned", offsetValue: null, dialStyle: "plain", clicksPerTurn: null, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false });
  });

  it("test_GRINDER_DATA_16_keeps_typical_settings_also_with_an_end_the_new_dial_couldnt_read", async () => {
    const { owner, base } = await populated();
    const row = (from: number, to: number) => ({ method: "filter", style: null, from, to, url: "https://example.com/k6" });
    const id = (await owner.agent.post(`${base}/grinders`).send({ name: "K6", typicalSettings: [row(2.1, 2.75)] })).body.grinder.id as string;
    const typicalOf = async (path: string) => (await owner.agent.get(`${path}/grinders`)).body.grinders.find((g: { name: string }) => g.name === "K6").typicalSettings;
    const changed = await owner.agent.patch(`${base}/grinders/${id}`).send({ dialStyle: "turns", clicksPerTurn: 60, oldSettings: "read" });
    expect(changed.body.grinder.typicalSettings).toEqual([row(130, 2.75)]); // to is an old setting now
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Copy", slug: `copy-${randomUUID().slice(0, 8)}`, backup });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    expect(await typicalOf(`/api/workspaces/${restored.body.workspaceId}`)).toEqual([row(130, 2.75)]);
  });

  it("keeps quick tastes, refuses a pair's both sides, and restores a file from before them (F-EASY-MODE)", async () => {
    const { owner, base } = await populated();
    const id = (await owner.agent.get(`${base}/brew-logs`)).body.brewLogs[0].id as string;
    expect((await owner.agent.patch(`${base}/brew-logs/${id}`).send({ quickTastes: ["too_sour", "too_weak"] })).status).toBe(200);
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const restore = (change: (row: Record<string, unknown>) => Record<string, unknown>) =>
      owner.agent.post("/api/workspaces/restore").send({ name: "Copy", slug: `copy-${randomUUID().slice(0, 8)}`, backup: { ...backup, tables: { ...backup.tables, brew_logs: backup.tables.brew_logs.map(change) } } });
    const tastesIn = async (workspaceId: string) =>
      ((await owner.agent.get(`/api/workspaces/${workspaceId}/brew-logs`)).body.brewLogs as Array<{ quickTastes: string[] | null }>).flatMap((l) => l.quickTastes ?? []);
    const same = await restore((r) => r);
    expect(same.status, JSON.stringify(same.body)).toBe(201);
    expect(await tastesIn(same.body.workspaceId)).toEqual(["too_sour", "too_weak"]);
    const old = await restore(({ quickTastes: _gone, ...r }) => r);
    expect(old.status, JSON.stringify(old.body)).toBe(201);
    expect(await tastesIn(old.body.workspaceId)).toEqual([]);
    expect((await restore((r) => ({ ...r, quickTastes: ["too_sour", "not_sour_enough"] }))).status).toBe(400);
  });

  it("restores brews from a file before brews kept their style with their recipe's", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const styles = new Map(backup.tables.recipes.map((r: { id: string; styleId: string | null }) => [r.id, r.styleId]));
    expect(backup.tables.brew_logs.every((r: { recipeId: string; styleId: string | null }) => r.styleId === styles.get(r.recipeId))).toBe(true);
    const old = { ...backup, tables: { ...backup.tables, brew_logs: backup.tables.brew_logs.map(({ styleId: _gone, ...r }: Record<string, unknown>) => r) } };
    const res = await owner.agent.post("/api/workspaces/restore").send({ name: "Old", slug: `old-${randomUUID().slice(0, 8)}`, backup: old });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const logs = (await owner.agent.get(`/api/workspaces/${res.body.workspaceId}/brew-logs`)).body.brewLogs as Array<{ style: { brewsLike: string } | null; recipe: { style: { brewsLike: string } | null } | null }>;
    expect(logs.map((l) => l.style?.brewsLike).sort()).toEqual(logs.map((l) => l.recipe?.style?.brewsLike).sort());
    expect(logs.some((l) => l.style?.brewsLike === "cold_brew")).toBe(true);
  });

  it("keeps each brew's recipe copy, and restores a file from before copies as none (docs/api/backup.md §2b)", async () => {
    const { owner, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const copies = backup.tables.brew_logs.map((r: { recipeCopy: unknown }) => r.recipeCopy);
    expect(copies.some((c: unknown) => c !== null)).toBe(true);
    const restore = (file: unknown) => owner.agent.post("/api/workspaces/restore").send({ name: "Copy", slug: `copy-${randomUUID().slice(0, 8)}`, backup: file });
    const same = await restore(backup);
    expect(same.status, JSON.stringify(same.body)).toBe(201);
    const restoredCopies = (await owner.agent.get(`/api/workspaces/${same.body.workspaceId}/backup`)).body.tables.brew_logs.map((r: { recipeCopy: unknown }) => r.recipeCopy);
    expect(sorted(restoredCopies)).toEqual(sorted(copies));

    const old = await restore({ ...backup, tables: { ...backup.tables, brew_logs: backup.tables.brew_logs.map(({ recipeCopy: _gone, ...r }: Record<string, unknown>) => r) } });
    expect(old.status, JSON.stringify(old.body)).toBe(201);
    const after = (await owner.agent.get(`/api/workspaces/${old.body.workspaceId}/backup`)).body;
    expect(after.tables.brew_logs.every((r: { recipeCopy: unknown }) => r.recipeCopy === null)).toBe(true);

    const bad = backup.tables.brew_logs.map((r: { recipeCopy: Record<string, unknown> | null }) => (r.recipeCopy ? { ...r, recipeCopy: { ...r.recipeCopy, methodKind: "teapot" } } : r));
    expect((await restore({ ...backup, tables: { ...backup.tables, brew_logs: bad } })).status).toBe(400);
  });

  // F-SETTINGS-BACKUP: each member's own charts, layout and research.
  const CHART = (tab = "brews") => ({ id: randomUUID(), kind: "explore", tab, x: "dose", y: "rating" });
  const RESEARCH = (note: string) => ({ settings: { leverOrder: { mode: "off", note } }, own: [] });
  const setMine = async (user: TestUser, wsId: string, charts: unknown[], layout: Record<string, unknown>) => {
    expect((await user.agent.put(`/api/workspaces/${wsId}/stats/charts`).send({ charts })).status).toBe(200);
    expect((await user.agent.put(`/api/workspaces/${wsId}/stats/layout`).send({ layout })).status).toBe(200);
  };
  const mine = async (user: TestUser, wsId: string) => (await user.agent.get(`/api/workspaces/${wsId}/stats/charts`)).body as { charts: unknown[]; layout: unknown };
  const researchOf = async (user: TestUser) => (await db.select({ r: schema.users.research }).from(schema.users).where(eq(schema.users.id, user.id)))[0]!.r;
  const restoreAs = async (user: TestUser, backup: unknown, slug: string) => {
    const res = await user.agent.post("/api/workspaces/restore").send({ name: "Copy", slug, backup });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { workspaceId: string; researchSkipped: boolean };
  };

  it("test_SETTINGS_BACKUP_1_2_writes_every_member_and_restores_only_the_restorers_charts_and_layout", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const barista = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    const ownerCharts = [CHART()];
    const baristaCharts = [CHART("beans"), CHART()];
    await setMine(owner, ws.id, ownerCharts, { overview: { hidden: ["overview.streak"] } });
    await setMine(barista, ws.id, baristaCharts, { beans: { tilesBelow: true } });
    expect((await barista.agent.put("/api/auth/me/research").send(RESEARCH("not for me"))).status).toBe(200);

    const backup = (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body;
    expect(backup.version).toBe(9);
    const byEmail = Object.fromEntries((backup.members as Array<{ email: string }>).map((m) => [m.email, m]));
    expect(Object.keys(byEmail).sort()).toEqual([owner.email, barista.email].sort());
    expect(byEmail[owner.email]).toEqual({ email: owner.email, insightCharts: ownerCharts, insightLayout: { overview: { hidden: ["overview.streak"] } }, research: null });
    expect(byEmail[barista.email]).toMatchObject({ insightCharts: baristaCharts, insightLayout: { beans: { tilesBelow: true } }, research: { settings: { leverOrder: { mode: "off" } } } });

    const restored = await restoreAs(owner, backup, `own-${ws.slug}`);
    expect(restored.researchSkipped).toBe(false);
    expect(await mine(owner, restored.workspaceId)).toEqual({ charts: ownerCharts, layout: { overview: { hidden: ["overview.streak"] } } });
    expect(await researchOf(owner)).toBeNull(); // the barista's research stays in the file
  });

  it("test_SETTINGS_BACKUP_2_points_an_explore_chart_at_the_restored_copy_of_its_grinder", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const grinder = async (name: string) => (await owner.agent.post(`/api/workspaces/${ws.id}/grinders`).send({ name })).body.grinder.id as string;
    await grinder("C40");
    const ode = await grinder("Ode");
    const gone = randomUUID(); // a grinder since deleted keeps its id
    await setMine(owner, ws.id, [{ ...CHART(), grinder: ode }, { ...CHART(), grinder: gone }, CHART()], {});

    const restored = await restoreAs(owner, (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body, `grind-${ws.slug}`);
    const grinders = (await owner.agent.get(`/api/workspaces/${restored.workspaceId}/grinders`)).body.grinders as Array<{ id: string; name: string }>;
    const charts = (await mine(owner, restored.workspaceId)).charts as Array<{ grinder?: string }>;
    expect(charts.map((c) => c.grinder)).toEqual([grinders.find((g) => g.name === "Ode")!.id, gone, undefined]);
  });

  it("test_SETTINGS_BACKUP_2a_writes_research_only_when_the_restorer_has_none_and_says_when_it_kept_theirs", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    expect((await owner.agent.put("/api/auth/me/research").send(RESEARCH("from the backup"))).status).toBe(200);
    const backup = (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body;
    const saved = await researchOf(owner);

    await db.update(schema.users).set({ research: null }).where(eq(schema.users.id, owner.id));
    expect((await restoreAs(owner, backup, `fill-${ws.slug}`)).researchSkipped).toBe(false);
    expect(await researchOf(owner)).toEqual(saved);

    expect((await owner.agent.put("/api/auth/me/research").send(RESEARCH("set since"))).status).toBe(200);
    const since = await researchOf(owner);
    expect((await restoreAs(owner, backup, `keep-${ws.slug}`)).researchSkipped).toBe(true);
    expect(await researchOf(owner)).toEqual(since);
  });

  it("test_SETTINGS_BACKUP_3_4_no_matching_entry_or_a_version_6_file_starts_charts_and_layout_empty", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    await setMine(owner, ws.id, [CHART()], { brews: { tilesBelow: true } });
    expect((await owner.agent.put("/api/auth/me/research").send(RESEARCH("owner's"))).status).toBe(200);
    const backup = (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body;

    const other = await newUser();
    const restored = await restoreAs(other, backup, `other-${ws.slug}`);
    expect(restored.researchSkipped).toBe(false);
    expect(await mine(other, restored.workspaceId)).toEqual({ charts: [], layout: {} });
    expect(await researchOf(other)).toBeNull();

    const { members: _members, ...v6 } = { ...backup, version: 6 };
    const old = await restoreAs(owner, v6, `v6-${ws.slug}`);
    expect(old.researchSkipped).toBe(false);
    expect(await mine(owner, old.workspaceId)).toEqual({ charts: [], layout: {} });
  });

  it("test_SETTINGS_BACKUP_5_refuses_a_members_entry_that_does_not_check_out", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const backup = (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body;
    const entry = backup.members[0];
    const withSecond = (change: Record<string, unknown>) => ({ ...backup, members: [entry, { ...entry, email: "second@example.com", ...change }] });
    const cases: Array<[unknown, string]> = [
      [{ ...backup, members: "everyone" }, "backup.members: must be a list"],
      [withSecond({ insightCharts: [{ kind: "pie" }] }), "backup.members[1].insightCharts: not valid"],
      [withSecond({ insightLayout: { kitchen: {} } }), "backup.members[1].insightLayout: not valid"],
      [withSecond({ research: { settings: {}, own: "lots" } }), "backup.members[1].research: not valid"],
      [withSecond({ email: 42 }), "backup.members[1].email: not valid"],
      [withSecond({ colour: "red" }), "backup.members[1].colour: not a field a backup has"],
    ];
    for (const [file, error] of cases) {
      const res = await owner.agent.post("/api/workspaces/restore").send({ name: "Copy", slug: `bad-${ws.slug}`, backup: file });
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      expect(res.body.error).toBe(error);
    }
  });

  it("test_SETTINGS_BACKUP_6_by_list_exports_leave_out_members_and_imports_ignore_them", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    await setMine(owner, ws.id, [CHART()], {});
    expect((await owner.agent.post(`/api/workspaces/${ws.id}/grinders`).send({ name: "C40" })).status).toBe(201);
    const exported = await owner.agent.post(`/api/workspaces/${ws.id}/export`).send({ lists: ["grinders"] });
    expect(exported.status, JSON.stringify(exported.body)).toBe(200);
    expect(exported.body).not.toHaveProperty("members");

    const backup = (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body;
    const target = await newWorkspace(owner);
    const imported = await owner.agent.post(`/api/workspaces/${target.id}/import`).send({ file: backup, lists: ["grinders"] });
    expect(imported.status, JSON.stringify(imported.body)).toBe(200);
    expect(await mine(owner, target.id)).toEqual({ charts: [], layout: {} });
  });

  it("refuses a bad file or a taken slug, and creates nothing", async () => {
    const { owner, ws, base } = await populated();
    const backup = (await owner.agent.get(`${base}/backup`)).body;
    const count = async () => ((await owner.agent.get("/api/workspaces")).body.workspaces as unknown[]).length;
    const before = await count();
    const restore = (file: unknown, slug = "fresh-copy") => owner.agent.post("/api/workspaces/restore").send({ name: "Copy", slug, backup: file });
    const changed = (table: string, change: Record<string, unknown>) => ({
      ...backup,
      tables: { ...backup.tables, [table]: backup.tables[table].map((r: Record<string, unknown>, i: number) => (i === 0 ? { ...r, ...change } : r)) },
    });

    const cases: Array<[unknown, RegExp]> = [
      [{ hello: "world" }, /not a Barista backup/],
      [{ ...backup, version: BACKUP_VERSION + 1 }, /newer version/],
      [{ ...backup, tables: { ...backup.tables, robots: [] } }, /tables\.robots/],
      [changed("grinders", { colour: "red" }), /tables\.grinders\[0\]\.colour/],
      [changed("grinders", { dialStyle: "rings" }), /tables\.grinders\[0\]\.dialStyle: must be one of/],
      [changed("grinders", { typicalSettings: [{ method: "filter", style: null, from: 22, to: 28, url: "javascript:alert(1)" }] }), /tables\.grinders\[0\]\.typicalSettings/],
      [changed("grinders", { offsetMode: "guess" }), /tables\.grinders\[0\]\.offsetMode: must be one of/],
      [changed("grinders", { offsetMode: "off" }), /tables\.grinders\[0\]\.offsetValue: only for a typed offset/],
      [changed("grinders", { offsetValue: 10001 }), /tables\.grinders\[0\]\.offsetValue: /],
      [changed("grinders", { offsetValue: 1.234 }), /tables\.grinders\[0\]\.offsetValue: /],
      [changed("grinders", { dialStyle: "turns" }), /tables\.grinders\[0\]\.clicksPerTurn: must be a whole number/],
      [changed("brewers", { kind: "teapot" }), /tables\.brewers\[0\]\.kind: must be one of/],
      [changed("brewers", { startTrigger: "drop" }), /tables\.brewers\[0\]\.startTrigger: must be one of/],
      [changed("recipes", { startTrigger: "drop" }), /tables\.recipes\[0\]\.startTrigger: must be one of/],
      [changed("recipe_steps", { records: "water" }), /tables\.recipe_steps\[0\]\.records: must be one of/],
      [changed("recipe_steps", { targetTempC: 90, tempOffsetC: -2 }), /tables\.recipe_steps\[0\]: tempOffsetC/],
      [changed("recipe_steps", { kettleSetC: null, kettleOffsetC: -101 }), /tables\.recipe_steps\[0\]: kettleOffsetC/],
      [{ ...backup, tables: { ...changed("recipe_steps", { kettleSetC: null, kettleOffsetC: 0 }).tables, recipes: backup.tables.recipes.map((r: object) => ({ ...r, targetTempC: null })) } }, /tables\.recipe_steps\[0\]: kettleOffsetC needs/],
      [changed("recipes", { brewerId: randomUUID() }), /tables\.recipes\[0\]\.brewerId: not in the file/],
      [changed("brew_logs", { actualDoseGrams: "lots" }), /actualDoseGrams: must be a number/],
      [changed("bean_freezes", { frozenOn: "yesterday" }), /frozenOn: must be a date/],
      [changed("brew_log_flavors", { label: "x".repeat(61) }), /tables\.brew_log_flavors\[0\]\.label/],
      [changed("menu_items", { beanFields: ["smell"] }), /tables\.menu_items\[0\]\.beanFields/],
      [{ ...backup, workspace: { ...backup.workspace, settings: { roastScale: "loud" } } }, /settings/],
    ];
    for (const [file, error] of cases) {
      const res = await restore(file);
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      expect(res.body.error).toMatch(error);
    }
    const twoC40 = { ...backup, tables: { ...backup.tables, grinders: [...backup.tables.grinders, { ...backup.tables.grinders[0], id: randomUUID() }] } };
    expect((await restore(twoC40)).status).toBe(409);
    expect((await restore(backup, ws.slug)).status).toBe(409);
    expect((await restore(backup, "Not A Slug")).status).toBe(400);
    expect(await count()).toBe(before);
  });
});

describe("what a backup covers", () => {
  it("every table is backed up or deliberately left out", () => {
    const tables = (Object.values(schema) as unknown[]).filter((v): v is MySqlTable => is(v, MySqlTable));
    const covered = new Set<MySqlTable>([...BACKUP_TABLES.map((t) => t.table), ...NOT_BACKED_UP]);
    expect(tables.filter((t) => !covered.has(t)).map((t) => getTableConfig(t).name)).toEqual([]);
  });

  it("tables only point at tables above them, and every column type can be restored", () => {
    TABLE_INFO.forEach((t, i) => {
      const above = new Set(TABLE_INFO.slice(0, i + 1).map((x) => x.name));
      for (const [key, target] of Object.entries(t.refs)) expect(above.has(target), `${t.name}.${key} -> ${target}`).toBe(true);
      if (t.scope !== "workspace") expect(t.refs[t.scope], `${t.name} scope`).toBeDefined();
      for (const [key, col] of Object.entries(t.columns)) expect(COLUMN_TYPES, `${t.name}.${key}`).toContain(col.columnType);
    });
  });

  it("rate-limits POST /:workspaceId/import/preview with heavyImportLimiter (S5)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const prev = process.env.HEAVY_IMPORT_LIMIT_PER_HOUR;
    process.env.HEAVY_IMPORT_LIMIT_PER_HOUR = "1";
    try {
      const first = await owner.agent.post(`/api/workspaces/${ws.id}/import/preview`).send({ file: {} });
      expect(first.status).toBe(400);
      const second = await owner.agent.post(`/api/workspaces/${ws.id}/import/preview`).send({ file: {} });
      expect(second.status).toBe(429);
    } finally {
      if (prev === undefined) delete process.env.HEAVY_IMPORT_LIMIT_PER_HOUR;
      else process.env.HEAVY_IMPORT_LIMIT_PER_HOUR = prev;
    }
  });
});
