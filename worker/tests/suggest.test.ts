import { PROMPT_TEXT } from "@barista/shared/aiPrompt";
import { RESEARCH_FINDINGS } from "@barista/shared/research";
import { DEFAULT_RESEARCH } from "@barista/shared/researchSettings";
import { randomUUID } from "node:crypto";
import type { SuggestionPreview } from "@barista/shared/jobs";
import { beans, brewers, brewLogs, grinders, llmAnalyses, parameterSuggestions, recipeGrindSettings, recipes, recipeSteps, users, workspaces, type SuggestSource } from "@barista/shared/schema";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Redis } from "ioredis";
import { config } from "../src/config.js";
import { db } from "../src/db.js";
import { requestSuggestion, suggestionSent } from "../src/llm.js";
import { failSuggestion, processAiPreview, processParameterSuggestion } from "../src/processor.js";
import { loadSuggestContext, type SuggestRequest } from "../src/suggestContext.js";

// Real database, fake LLM.
vi.mock("../src/llm.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/llm.js")>()),
  requestSuggestion: vi.fn(),
}));
const llm = vi.mocked(requestSuggestion);
const RESULT = { recap: "Brewed twice on the House recipe.", reasoning: "Last cup was sour: a touch finer.", nextStep: "Watch the drawdown.", confidence: "medium" as const, grindSetting: 19, grindRpm: null, tempC: 94, ratio: 16,
  routes: [{ label: "A touch finer", why: "Sour.", findings: [], grindSetting: 19, grindRpm: null, tempC: 94, ratio: 16 }],
  alternatives: [],
};

const redis = new Redis(config.redis.url, config.redis.password ? { password: config.redis.password } : {});
afterAll(() => redis.disconnect());

let workspaceId: string;
let userId: string;
const id = { guji: "", kenya: "", v60: "", chemex: "", house: "", strong: "", chemexRecipe: "", c40: "", ode: "" };
const log: Record<string, string> = {};

// Two beans; a V60 with two recipes and a Chemex; brews on days 1..6:
//   day1 guji house c40 · day2 guji strong c40 · day3 guji chemex ode
//   day4 kenya house c40 · day5 guji house ode · day6 kenya chemex c40
beforeEach(async () => {
  llm.mockReset();
  workspaceId = randomUUID();
  userId = randomUUID();
  for (const k of Object.keys(id) as Array<keyof typeof id>) id[k] = randomUUID();
  await db.insert(users).values({ id: userId, email: "s@example.com", passwordHash: "x" });
  await db.insert(workspaces).values({ id: workspaceId, name: "W", slug: "w" });
  await db.insert(brewers).values([
    { id: id.v60, workspaceId, name: "V60" },
    { id: id.chemex, workspaceId, name: "Chemex" },
  ]);
  await db.insert(beans).values([
    { id: id.guji, workspaceId, roasterName: "Onyx", beanName: "Guji", roastLevel: "light", roastDate: new Date("2026-10-01T00:00:00Z") },
    { id: id.kenya, workspaceId, roasterName: "Sey", beanName: "Kenya", roastLevel: "light", country: "Kenya", roastDate: new Date("2026-10-02T00:00:00Z") },
  ]);
  await db.insert(recipes).values([
    { id: id.house, workspaceId, name: "House V60", brewerId: id.v60, targetDoseGrams: 15, targetWaterGrams: 250, targetTempC: 94 },
    { id: id.strong, workspaceId, name: "Strong V60", brewerId: id.v60, targetDoseGrams: 18, targetWaterGrams: 250 },
    { id: id.chemexRecipe, workspaceId, name: "Chemex 3-cup", brewerId: id.chemex, targetDoseGrams: 30, targetWaterGrams: 500 },
  ]);
  await db.insert(grinders).values([
    { id: id.c40, workspaceId, name: "C40", settingMin: 0, settingMax: 40 },
    { id: id.ode, workspaceId, name: "Ode" },
  ]);
  const brews: Array<[string, string, string, string, string]> = [
    ["day1", id.guji, id.house, id.v60, id.c40],
    ["day2", id.guji, id.strong, id.v60, id.c40],
    ["day3", id.guji, id.chemexRecipe, id.chemex, id.ode],
    ["day4", id.kenya, id.house, id.v60, id.c40],
    ["day5", id.guji, id.house, id.v60, id.ode],
    ["day6", id.kenya, id.chemexRecipe, id.chemex, id.c40],
  ];
  for (const [day, beanId, recipeId, brewerId, grinderId] of brews) {
    log[day] = randomUUID();
    await db.insert(brewLogs).values({
      id: log[day]!, workspaceId, userId, beanId, recipeId, brewerId, grinderId,
      timestamp: new Date(`2026-10-1${day.slice(3)}T08:00:00Z`),
      actualDoseGrams: 15, actualWaterGrams: 250, actualGrindSetting: 20, actualTimeSec: 180, rating: 3, tastingNotes: day,
    });
  }
});

const request = (source: SuggestSource, over: Partial<SuggestRequest> = {}): SuggestRequest => ({
  beanId: id.guji, recipeId: id.house, brewerId: id.v60, grinderId: id.c40, source, maxBrews: 5,
  batchDoseGrams: null, batchWaterGrams: null, batchIceGrams: null, batchYieldGrams: null, alternativesAsked: null, onlyMine: false, requestedBy: userId, ...over,
});
const previewJob = (source: SuggestSource, over: Partial<SuggestRequest> = {}): SuggestionPreview => ({ ...request(source, over), note: null, requestedBy: userId });
const notes = async (r: SuggestRequest, options = {}) => (await loadSuggestContext(r, options))!.brews.map((b) => b.tastingNotes);

describe("which earlier brews Suggest parameters sends (docs/api/analysis.md §8b)", () => {
  it.each([
    ["bag", ["day5", "day3", "day2", "day1"]],
    ["bagRecipe", ["day5", "day1"]],
    ["bagBrewer", ["day5", "day2", "day1"]],
    ["bean", ["day5", "day3", "day2", "day1"]], // only one bag of Guji yet
    ["beanRecipe", ["day5", "day1"]],
    ["beanBrewer", ["day5", "day2", "day1"]],
    ["brewer", ["day5", "day4", "day2", "day1"]],
    ["recipe", ["day5", "day4", "day1"]],
  ] as const)("%s: %j, newest first", async (source, expected) => {
    expect(await notes(request(source))).toEqual(expected);
  });

  it("at most maxBrews, without brews still steeping, and only rated ones when asked", async () => {
    expect(await notes(request("bean", { maxBrews: 2 }))).toEqual(["day5", "day3"]);
    await db.update(brewLogs).set({ steeping: true }).where(eq(brewLogs.id, log.day5!));
    await db.update(brewLogs).set({ rating: null }).where(eq(brewLogs.id, log.day3!));
    expect(await notes(request("bean"))).toEqual(["day3", "day2", "day1"]);
    expect(await notes(request("bean"), { ratedOnly: true })).toEqual(["day2", "day1"]);
    expect(await notes(request("bean"), { before: new Date("2026-10-13T00:00:00Z") })).toEqual(["day2", "day1"]);
  });

  it("sends the batch asked with, else the recipe's", async () => {
    expect((await loadSuggestContext(request("bean", { batchDoseGrams: 22.5, batchWaterGrams: 375 })))!.batch).toEqual({ doseGrams: 22.5, waterGrams: 375, iceGrams: null, yieldGrams: null, ratio: 16.67 });
    expect((await loadSuggestContext(request("bean", { batchDoseGrams: 20, batchWaterGrams: 200, batchIceGrams: 100 })))!.batch.ratio).toBe(15); // the ice counts
    expect((await loadSuggestContext(request("bean")))!.batch).toEqual({ doseGrams: 15, waterGrams: 250, iceGrams: null, yieldGrams: null, ratio: 16.67 });
    expect((await loadSuggestContext(request("bean", { recipeId: null })))!.batch).toEqual({ doseGrams: null, waterGrams: null, iceGrams: null, yieldGrams: null, ratio: null });
  });

  it("bag: this exact bean; bean: every bag of its coffee, by roaster and name, in this workspace only", async () => {
    const bag2 = randomUUID();
    const ws2 = randomUUID();
    const elsewhere = randomUUID();
    await db.insert(workspaces).values({ id: ws2, name: "Other", slug: "other" });
    await db.insert(beans).values([
      { id: bag2, workspaceId, roasterName: " onyx", beanName: "GUJI ", roastLevel: "light", batchNumber: "2", roastDate: new Date("2026-10-08T00:00:00Z") },
      { id: elsewhere, workspaceId: ws2, roasterName: "Onyx", beanName: "Guji" },
    ]);
    const brew = (beanId: string, ws: string, day: string) => ({
      id: randomUUID(), workspaceId: ws, userId, beanId, recipeId: id.house, brewerId: id.v60, grinderId: id.c40,
      timestamp: new Date(`2026-10-1${day}T08:00:00Z`), actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 180, rating: 3, tastingNotes: `day${day}`,
    });
    await db.insert(brewLogs).values([brew(bag2, workspaceId, "7"), brew(elsewhere, ws2, "8")]);

    expect(await notes(request("bagRecipe"))).toEqual(["day5", "day1"]);
    expect(await notes(request("beanRecipe"))).toEqual(["day7", "day5", "day1"]);
    expect(await notes(request("bean"))).toEqual(["day7", "day5", "day3", "day2", "day1"]);
    expect(await notes(request("beanBrewer"))).toEqual(["day7", "day5", "day2", "day1"]);
    // From the newer bag, the older bag's brews are its coffee's too.
    expect(await notes(request("bagRecipe", { beanId: bag2 }))).toEqual(["day7"]);
    expect(await notes(request("beanRecipe", { beanId: bag2 }))).toEqual(["day7", "day5", "day1"]);

    const [day7, day5] = (await loadSuggestContext(request("beanRecipe")))!.brews;
    expect(day7).toMatchObject({ sameBag: false, sameBean: true, bean: { beanName: "GUJI ", batchNumber: "2" } });
    expect(day5).toMatchObject({ sameBag: true, sameBean: true, bean: null });
  });

  it("sends none when the source needs a recipe or brewer that's gone", async () => {
    expect(await notes(request("bagRecipe", { recipeId: null }))).toEqual([]);
    expect(await notes(request("beanRecipe", { recipeId: null }))).toEqual([]);
    expect(await notes(request("brewer", { brewerId: null }))).toEqual([]);
  });

  it("marks each brew like the one being set up or not, names another bean, and attaches its latest analysis", async () => {
    const analysis = { brewLogId: log.day1!, reasoning: "Sour.", suggestedGrindDelta: "finer", suggestedTempDelta: 1 };
    await db.insert(llmAnalyses).values([
      { id: randomUUID(), ...analysis, reasoning: "Older.", createdAt: new Date("2026-10-11T09:00:00Z") },
      { id: randomUUID(), ...analysis, nextStep: "Grind finer.", helpful: true, createdAt: new Date("2026-10-11T10:00:00Z") },
    ]);
    const context = (await loadSuggestContext(request("recipe")))!;
    expect(context).toMatchObject({
      source: "recipe",
      bean: { beanName: "Guji" },
      recipe: { name: "House V60", targetTempC: 94 },
      brewer: { name: "V60", kind: "filter" },
      grinder: { name: "C40", settingMin: 0, settingMax: 40 },
    });
    expect(context.roastAgeDays).toBeGreaterThan(20); // today, not at a brew
    const [day5, day4, day1] = context.brews;
    expect(day5).toMatchObject({ sameBag: true, sameBean: true, sameRecipe: true, sameGrinder: false, bean: null, analysis: null, grinder: { name: "Ode" } });
    expect(day4).toMatchObject({ sameBag: false, sameBean: false, sameGrinder: true, bean: { beanName: "Kenya", country: "Kenya" }, roastAgeDays: 12 }); // its own bean's age
    expect(day1?.analysis).toEqual({
      reasoning: "Sour.", nextStep: "Grind finer.", confidence: null, suggestedGrindDelta: "finer", suggestedTempDelta: 1,
      suggestedRpmDelta: null, suggestedDoseDelta: null, suggestedYieldDelta: null, helpful: true,
    });
  });
});

describe("best match (auto, docs/api/analysis.md §8b)", () => {
  const matched = async (r: SuggestRequest) => (await loadSuggestContext(r))!.brews.map((b) => [b.tastingNotes, b.match]);

  it("fills tier by tier, nearest first, each brew once, sent newest first", async () => {
    // Guji on House V60: this recipe, then the V60, then any, then Kenya (light too) on the V60.
    expect(await matched(request("auto", { maxBrews: 10 }))).toEqual([
      ["day5", "bagRecipe"],
      ["day4", "similarBean"],
      ["day3", "bean"],
      ["day2", "beanBrewer"],
      ["day1", "bagRecipe"],
    ]);
  });

  it("this bag's brews on the recipe before the coffee's other bags'", async () => {
    const bag2 = randomUUID();
    await db.insert(beans).values({ id: bag2, workspaceId, roasterName: "Onyx", beanName: "Guji", roastLevel: "light", batchNumber: "2" });
    await db.insert(brewLogs).values({
      id: randomUUID(), workspaceId, userId, beanId: bag2, recipeId: id.house, brewerId: id.v60,
      timestamp: new Date("2026-10-20T08:00:00Z"), actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 180, tastingNotes: "bag2",
    });
    // Room for 2: both of this bag's House brews, not the newer one of the other bag.
    expect(await matched(request("auto", { maxBrews: 2 }))).toEqual([
      ["day5", "bagRecipe"],
      ["day1", "bagRecipe"],
    ]);
    expect((await matched(request("auto", { maxBrews: 3 })))[0]).toEqual(["bag2", "beanRecipe"]);
  });

  it("each tier only fills what's left of maxBrews", async () => {
    expect(await matched(request("auto", { maxBrews: 3 }))).toEqual([
      ["day5", "bagRecipe"],
      ["day2", "beanBrewer"],
      ["day1", "bagRecipe"],
    ]);
  });

  it("a first brew of a coffee on a recipe falls back to its other brews, then similar beans", async () => {
    expect(await matched(request("auto", { beanId: id.kenya, recipeId: id.strong, maxBrews: 10 }))).toEqual([
      ["day6", "bean"],
      ["day5", "similarBean"],
      ["day4", "beanBrewer"],
      ["day2", "similarBean"],
      ["day1", "similarBean"],
    ]);
  });

  it("similar beans: the same roast level and process only, the same country first", async () => {
    const dark = randomUUID();
    const kenyan = randomUUID();
    await db.insert(beans).values([
      { id: dark, workspaceId, roasterName: "X", beanName: "Dark", roastLevel: "dark" },
      { id: kenyan, workspaceId, roasterName: "Y", beanName: "Nyeri", roastLevel: "light", country: " kenya" },
    ]);
    await db.insert(brewLogs).values([
      { id: randomUUID(), workspaceId, userId, beanId: dark, recipeId: id.house, brewerId: id.v60, timestamp: new Date("2026-10-20T08:00:00Z"), actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 180, tastingNotes: "dark" },
      { id: randomUUID(), workspaceId, userId, beanId: id.guji, recipeId: id.house, brewerId: id.v60, timestamp: new Date("2026-10-21T08:00:00Z"), actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 180, tastingNotes: "guji" },
      { id: randomUUID(), workspaceId, userId, beanId: kenyan, recipeId: id.house, brewerId: id.v60, timestamp: new Date("2026-10-19T08:00:00Z"), actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 180, tastingNotes: "nyeri" },
    ]);
    // Kenya on House V60 with room for 4: its own day4 and day6, then Nyeri (Kenya too) before the newer Guji brew; never the dark roast.
    expect(await matched(request("auto", { beanId: id.kenya, maxBrews: 4 }))).toEqual([
      ["guji", "similarBean"],
      ["nyeri", "similarBean"],
      ["day6", "bean"],
      ["day4", "bagRecipe"],
    ]);
    expect((await matched(request("auto", { beanId: id.kenya, maxBrews: 3 }))).map(([n]) => n)).toEqual(["nyeri", "day6", "day4"]);
  });

  it("Only mine: the asker's own brews, in the pool and the history", async () => {
    const other = randomUUID();
    await db.insert(users).values({ id: other, email: "o@example.com", passwordHash: "x" });
    await db.update(brewLogs).set({ userId: other }).where(eq(brewLogs.id, log.day5!));
    const ctx = (await loadSuggestContext(request("auto", { onlyMine: true, maxBrews: 10 })))!;
    expect(ctx.brews.map((b) => b.tastingNotes)).toEqual(["day4", "day3", "day2", "day1"]);
    expect(ctx.history.brews).toBe(3);
    expect((await loadSuggestContext(request("auto", { onlyMine: false, maxBrews: 10 })))!.history.brews).toBe(4);
  });

  it("an explicit source has no fallback and no match", async () => {
    expect(await matched(request("beanRecipe", { beanId: id.kenya, recipeId: id.strong }))).toEqual([]);
  });

  it("sends the coffee's history counted, whatever the source", async () => {
    const { history } = (await loadSuggestContext(request("bagRecipe", { maxBrews: 1 })))!;
    expect(history).toMatchObject({ brews: 4, firstAt: "2026-10-11T08:00:00.000Z", lastAt: "2026-10-15T08:00:00.000Z" });
    expect(history.recipes.map((r) => [r.name, r.brews, r.current])).toEqual([
      ["House V60", 2, true],
      ["Chemex 3-cup", 1, false],
      ["Strong V60", 1, false],
    ]);
    expect(history.brewers.map((b) => [b.name, b.brews, b.current])).toEqual([
      ["V60", 3, true],
      ["Chemex", 1, false],
    ]);
    expect(history.recipes[0]!.best).toMatchObject({ grindSetting: 20, grinder: "Ode", rating: 3 }); // equal ratings: the newest
    // A brewer row mixes recipes, so its best says whose grind it is.
    expect(history.brewers[1]!.best.recipe).toBe("Chemex 3-cup");
  });
});

describe("a recipe with no saved starting grind (llm-contract.md §9b)", () => {
  const starts = async (over: Partial<SuggestRequest> = {}) =>
    (await loadSuggestContext(request("bagRecipe", { beanId: id.kenya, recipeId: id.strong, ...over })))!.recipe!.grindStartingPoints;

  it("gets the grind of its best brew on this grinder, any coffee", async () => {
    await db.update(brewLogs).set({ actualGrindSetting: 17 }).where(eq(brewLogs.id, log.day2!)); // Guji on Strong; Kenya never was
    expect(await starts()).toEqual([{ grinderName: "C40", setting: 17 }]);
    expect(await starts({ grinderId: id.ode })).toEqual([]); // never brewed on it
  });

  it("GRIND-DIAL-24: on a dial with turns, never an old setting: not as the best brew's, a saved one or the history's", async () => {
    await db.update(grinders).set({ dialStyle: "turns", clicksPerTurn: 60 }).where(eq(grinders.id, id.c40));
    await db.update(brewLogs).set({ actualGrindSetting: 2.75, rating: 5 }).where(eq(brewLogs.id, log.day2!));
    expect(await starts()).toEqual([]);
    const { history } = (await loadSuggestContext(request("bean")))!;
    expect(history.recipes.find((r) => r.name === "Strong V60")!.best).toMatchObject({ grindSetting: null, grinder: "C40" });
    // A lower rated brew with a setting that can be read is used instead of it, or of a saved old one.
    await db.update(brewLogs).set({ recipeId: id.strong, actualGrindSetting: 162 }).where(eq(brewLogs.id, log.day1!));
    await db.insert(recipeGrindSettings).values({ id: randomUUID(), recipeId: id.strong, grinderId: id.c40, setting: 2.75 });
    expect(await starts()).toEqual([{ grinderName: "C40", setting: 162, settingUnit: "clicks from zero" }]);
  });

  it("keeps the saved one", async () => {
    await db.insert(recipeGrindSettings).values({ id: randomUUID(), recipeId: id.strong, grinderId: id.c40, setting: 15 });
    expect(await starts()).toEqual([{ grinderName: "C40", setting: 15 }]);
  });
});

describe("the typical grind range (docs/specs/features/F-GRINDER-DATA.md)", () => {
  // Kenya on Strong, on the Ode: that recipe was never brewed on it.
  const typical = async (over: Partial<SuggestRequest> = {}, options = {}) =>
    (await loadSuggestContext(request("bean", { beanId: id.kenya, recipeId: id.strong, grinderId: id.ode, ...over }), options))!.typicalGrind;
  const filter = { method: "filter" as const, style: null, from: 22, to: 28, url: null };
  const ode = (set: Partial<typeof grinders.$inferInsert>) => db.update(grinders).set(set).where(eq(grinders.id, id.ode));
  const sent = async (over: Partial<SuggestRequest> = {}) =>
    (await processAiPreview({ kind: "suggest", suggestion: previewJob("bean", { beanId: id.kenya, recipeId: id.strong, grinderId: id.ode, ...over }) }))!.input;
  beforeEach(() => ode({ typicalSettings: [filter], offsetMode: "typed", offsetValue: 2 }));

  it("test_GRINDER_DATA_20_only_without_a_brew_or_starting_point_on_the_grinder", async () => {
    expect(await sent()).toMatchObject({ typicalGrind: { from: 24, to: 30 } });
    expect(await sent()).not.toHaveProperty("grindUnknown");
    expect(await typical({ recipeId: id.house })).toBeNull(); // brewed on the Ode on day 5
    expect(await sent({ recipeId: id.house })).not.toHaveProperty("typicalGrind");
    expect(await typical({ recipeId: null })).toBeNull();
    expect(await typical({ grinderId: null })).toBeNull();
    await db.insert(recipeGrindSettings).values({ id: randomUUID(), recipeId: id.strong, grinderId: id.ode, setting: 25 });
    expect(await typical()).toBeNull();
    expect(await sent()).not.toHaveProperty("typicalGrind");
  });

  it("test_GRINDER_DATA_18_20_no_row_for_the_method_leaves_the_grind_unknown", async () => {
    await ode({ typicalSettings: [{ ...filter, method: "espresso" }] });
    expect(await typical()).toBeNull();
    expect(await sent()).toHaveProperty("grindUnknown", true);
    await ode({ typicalSettings: null });
    expect(await typical()).toBeNull();
  });

  it("test_GRINDER_DATA_22_shifted_by_the_offset_and_kept_on_the_dial", async () => {
    expect(await typical()).toEqual({ from: 24, to: 30 });
    await ode({ offsetMode: "off", offsetValue: null });
    expect(await typical()).toEqual({ from: 22, to: 28 });
    await ode({ offsetMode: "typed", offsetValue: 0.1, typicalSettings: [{ ...filter, from: 0.2, to: 0.7 }] });
    expect(await typical()).toEqual({ from: 0.3, to: 0.8 }); // not 0.30000000000000004
    await ode({ offsetValue: -25, typicalSettings: [filter] });
    expect(await typical()).toEqual({ from: 0, to: 3 });
    await ode({ offsetValue: 2, settingMin: 25, settingMax: 29 });
    expect(await typical()).toEqual({ from: 25, to: 29 });
    await ode({ offsetValue: 10 }); // 32-38: all of it is off the dial
    expect(await typical()).toBeNull();
    await ode({ offsetValue: -40, settingMin: null, settingMax: null });
    expect(await typical()).toBeNull();
    // On a dial with turns and no settingMax, the range stops at 9999 clicks.
    await ode({ dialStyle: "turns", clicksPerTurn: 60, offsetValue: 20, settingMin: null, settingMax: null, typicalSettings: [{ ...filter, from: 9970, to: 9990 }] });
    expect(await typical()).toEqual({ from: 9990, to: 9999 });
    await ode({ offsetValue: 40 });
    expect(await typical()).toBeNull();
  });

  it("test_GRINDER_DATA_22_27_a_learned_offset_from_other_recipes_brews", async () => {
    // Three well-rated brews of the House recipe on the Ode at 27: 2 coarser than the middle, 25.
    await ode({ offsetMode: "learned", offsetValue: null });
    await db.update(brewLogs).set({ recipeId: id.house, brewerId: id.v60, grinderId: id.ode, actualGrindSetting: 27, rating: 4 }).where(inArray(brewLogs.id, [log.day1!, log.day3!, log.day5!]));
    expect(await typical()).toEqual({ from: 24, to: 30 });
    // Rebuilding an old suggestion doesn't learn from later brews.
    expect(await typical({}, { before: new Date("2026-10-14T00:00:00Z") })).toEqual({ from: 22, to: 28 });
  });

  it("test_GRINDER_DATA_23_grinder_details_off_sends_neither_and_leaves_the_grind_unknown", async () => {
    await db.update(workspaces).set({ settings: { aiHidden: ["grinderDetails"] } }).where(eq(workspaces.id, workspaceId));
    const input = await sent();
    expect(input).toHaveProperty("grindUnknown", true);
    expect(JSON.stringify(input)).not.toMatch(/typicalGrind|typicalSettings|offsetMode|offsetValue/);
  });
});

describe("what else it may suggest (docs/api/analysis.md §8b)", () => {
  it("nothing unless asked", async () => {
    expect((await loadSuggestContext(request("bean")))!.options).toEqual({});
    expect((await loadSuggestContext(request("bean", { alternativesAsked: [] })))!.options).toEqual({});
  });

  it("the workspace's other active recipes and brewers with a recipe, and other beans with weight left", async () => {
    const ws2 = randomUUID();
    await db.insert(workspaces).values({ id: ws2, name: "Other", slug: "other" });
    const lone = randomUUID();
    const archived = randomUUID();
    await db.insert(brewers).values([
      { id: lone, workspaceId, name: "Aeropress" }, // no recipe
      { id: archived, workspaceId, name: "Clever", archivedAt: new Date() },
    ]);
    await db.insert(recipes).values({ id: randomUUID(), workspaceId, name: "Clever steep", brewerId: archived, targetDoseGrams: 18, targetWaterGrams: 300 });
    const [ethiopia, empty, gone, elsewhere] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await db.update(beans).set({ inventoryWeightGrams: 200 }).where(eq(beans.id, id.guji));
    await db.insert(beans).values([
      { id: ethiopia, workspaceId, roasterName: "Sey", beanName: "Ethiopia", inventoryWeightGrams: 120, roastDate: new Date("2026-10-08T00:00:00Z") },
      { id: empty, workspaceId, roasterName: "Sey", beanName: "Empty", inventoryWeightGrams: 0 },
      { id: gone, workspaceId, roasterName: "Sey", beanName: "Gone", inventoryWeightGrams: 100, archivedAt: new Date() },
      { id: elsewhere, workspaceId: ws2, roasterName: "Sey", beanName: "Elsewhere", inventoryWeightGrams: 100 },
    ]);
    const { options } = (await loadSuggestContext(request("bean", { alternativesAsked: ["recipe", "brewer", "bean"] }), { before: new Date("2026-10-18T09:00:00Z") }))!;
    expect(options.recipes?.map((r) => [r.ref, r.name, r.brewer])).toEqual([
      ["r1", "Chemex 3-cup", "Chemex"],
      ["r2", "Strong V60", "V60"],
    ]); // not this one, nor the archived brewer's
    expect(options.recipes?.[0]).toMatchObject({ id: id.chemexRecipe, targetDoseGrams: 30, targetWaterGrams: 500, methodKind: "filter" });
    expect(options.brewers).toEqual([{ ref: "b1", id: id.chemex, name: "Chemex", kind: "filter" }]); // not this one, the archived one, or one with no recipe
    expect(options.beans?.map((b) => [b.id, b.bean.beanName, b.gramsLeft, b.roastAgeDays])).toEqual([[ethiopia, "Ethiopia", 120, 10]]);
    // Only the kinds asked.
    expect(Object.keys((await loadSuggestContext(request("bean", { alternativesAsked: ["bean"] })))!.options)).toEqual(["beans"]);
  });
});

describe("the grinder's usual adjustment (docs/specs/features/F-USUAL-GRIND.md)", () => {
  // The asker's changes on the Ode: 5 of 0.5 on the V60 and 5 of 2 on espresso.
  const machine = randomUUID();
  beforeEach(async () => {
    const shot = randomUUID();
    await db.insert(brewers).values({ id: machine, workspaceId, name: "Silvia", kind: "espresso" });
    await db.insert(recipes).values({ id: shot, workspaceId, name: "Shot", brewerId: machine, targetDoseGrams: 18 });
    const brew = (recipeId: string, step: number) => (_: unknown, i: number) => ({
      id: randomUUID(), workspaceId, userId, beanId: id.guji, recipeId, grinderId: id.ode, actualGrindSetting: 4 + i * step,
      timestamp: new Date(Date.UTC(2026, 8, 1, 8, i)), actualDoseGrams: 15, actualTimeSec: 150,
    });
    await db.insert(brewLogs).values([...Array.from({ length: 6 }, brew(id.strong, 0.5)), ...Array.from({ length: 6 }, brew(shot, 2))]);
  });
  const usual = async (over: Partial<SuggestRequest> = {}, options: Parameters<typeof loadSuggestContext>[1] = {}) =>
    (await loadSuggestContext(request("bean", { grinderId: id.ode, ...over }), { profile: new Set(), ...options }))!.grinder!.usualAdjustment;

  it("test_USUAL_GRIND_9_learned_for_the_method_from_the_askers_brews", async () => {
    expect(await usual()).toBe(0.5);
    expect(await usual({ recipeId: null })).toBe(0.5);
    expect(await usual({ brewerId: null })).toBe(0.5);
    expect(await usual({ recipeId: null, brewerId: machine })).toBe(2);
    expect(await usual({ recipeId: null, brewerId: null })).toBeNull();
    const other = randomUUID();
    await db.insert(users).values({ id: other, email: "o@example.com", passwordHash: "x" });
    expect(await usual({ requestedBy: other })).toBeNull();
    expect(await usual({ requestedBy: null })).toBeNull();
    // Rebuilding an old suggestion doesn't learn from later brews.
    expect(await usual({}, { before: new Date(Date.UTC(2026, 8, 1, 8, 5)) })).toBeNull();
  });

  it("test_USUAL_GRIND_10_11_typed_wins_and_grinder_details_off_sends_neither", async () => {
    const sent = async () => (await processAiPreview({ kind: "suggest", suggestion: previewJob("bean", { grinderId: id.ode }) }))!.input;
    const ode = (usualAdjustment: number) => ({ grinders: { Ode: expect.objectContaining({ usualAdjustment }) } });
    expect((await sent()).equipment).toMatchObject(ode(0.5));
    await db.update(grinders).set({ usualAdjustment: 1.5 }).where(eq(grinders.id, id.ode));
    expect((await sent()).equipment).toMatchObject(ode(1.5));
    await db.update(workspaces).set({ settings: { aiHidden: ["grinderDetails"] } }).where(eq(workspaces.id, workspaceId));
    expect(JSON.stringify(await sent())).not.toContain("usualAdjustment");
    await db.update(grinders).set({ usualAdjustment: null }).where(eq(grinders.id, id.ode));
    expect(JSON.stringify(await sent())).not.toContain("usualAdjustment");
  });
});

describe("processAiPreview for a suggestion (docs/api/analysis.md §8d)", () => {
  it("is what asking would send, without calling the AI", async () => {
    await db.update(workspaces).set({ settings: { aiHidden: ["unratedHistory"] } }).where(eq(workspaces.id, workspaceId));
    await db.update(brewLogs).set({ rating: null }).where(eq(brewLogs.id, log.day5!));
    const preview = await processAiPreview({ kind: "suggest", suggestion: previewJob("beanRecipe") });
    const context = (await loadSuggestContext(request("beanRecipe"), { ratedOnly: true, profile: new Set(["unratedHistory"]) }))!;
    expect(preview).toEqual(suggestionSent(context, new Set(["unratedHistory"])));
    expect(preview!.input.profile).toEqual(expect.arrayContaining([expect.stringContaining("Rated brews by this barista")]));
    expect((preview!.input.brews as Array<{ tastingNotes: string }>).map((b) => b.tastingNotes)).toEqual(["day1"]); // the unrated one left out
    expect(llm).not.toHaveBeenCalled();
    expect(await processAiPreview({ kind: "suggest", suggestion: previewJob("bean", { beanId: randomUUID() }) })).toBeNull();
  });
});

describe("processParameterSuggestion", () => {
  const pending = async (over: Partial<typeof parameterSuggestions.$inferInsert> = {}) => {
    const suggestionId = randomUUID();
    await db.insert(parameterSuggestions).values({ id: suggestionId, beanId: id.guji, recipeId: id.house, brewerId: id.v60, grinderId: id.c40, source: "beanRecipe", maxBrews: 5, ...over });
    return suggestionId;
  };
  const row = async (suggestionId: string) => (await db.select().from(parameterSuggestions).where(eq(parameterSuggestions.id, suggestionId)))[0];

  it("sends the chosen brews and saves the values", async () => {
    llm.mockResolvedValue({ suggestion: RESULT, usage: null });
    const suggestionId = await pending();
    expect(await processParameterSuggestion({ suggestionId })).toEqual({ status: "saved", id: suggestionId });
    expect(llm.mock.calls[0]![1].brews.map((b) => b.tastingNotes)).toEqual(["day5", "day1"]);
    expect(await row(suggestionId)).toMatchObject({ ...RESULT, status: "done", brewCount: 2, matches: null, model: "test-model", error: null, completedAt: expect.any(Date) });
  });

  it("GRIND-DIAL-23: leaves the settings out when the grinder's dial changed while the AI was writing", async () => {
    const suggestionId = await pending();
    llm.mockImplementation(async () => {
      await db.update(grinders).set({ dialStyle: "turns", clicksPerTurn: 60 }).where(eq(grinders.id, id.c40));
      return { suggestion: RESULT, usage: null };
    });
    expect(await processParameterSuggestion({ suggestionId })).toEqual({ status: "saved", id: suggestionId });
    expect(await row(suggestionId)).toMatchObject({ status: "done", grindSetting: null, tempC: 94, ratio: 16, routes: [{ label: "A touch finer", grindSetting: null, tempC: 94 }] });
  });

  it("best match: saves how many brews came from each tier", async () => {
    llm.mockResolvedValue({ suggestion: RESULT, usage: null });
    const suggestionId = await pending({ source: "auto", maxBrews: 10 });
    await processParameterSuggestion({ suggestionId });
    expect(await row(suggestionId)).toMatchObject({ recap: RESULT.recap, matches: { bagRecipe: 2, beanBrewer: 1, bean: 1, similarBean: 1 } });
    // What was sent, saved with it (docs/api/analysis.md §8c).
    expect((await row(suggestionId))!.request).toEqual({ ...suggestionSent(llm.mock.calls[0]![1], new Set()), redactionVersion: 1 });
    expect((await row(suggestionId))!.request?.sections).toContain("suggestCore");
  });

  it("uses the asker's own prompt and the note (docs/api/auth.md §1c)", async () => {
    llm.mockResolvedValue({ suggestion: RESULT, usage: null });
    const prompt = { instructions: "Our guests like it strong.", overrides: {} };
    await db.update(users).set({ aiPrompt: prompt }).where(eq(users.id, userId));
    const suggestionId = await pending({ requestedBy: userId, note: "For iced coffee" });
    await processParameterSuggestion({ suggestionId });
    expect(llm.mock.calls[0]![3]).toEqual({ prompt, note: "For iced coffee", research: DEFAULT_RESEARCH });
    expect((await row(suggestionId))!.promptVersion).toMatch(/\+custom$/);
    expect((await row(suggestionId))!.request?.system).not.toContain("Our guests like it strong."); // SEC-22: saved without the person's own text
    expect((await row(suggestionId))!.request?.system).toContain("not shown to other members");
  });

  it("leaves out unrated brews and passes on what the workspace keeps from the AI", async () => {
    llm.mockResolvedValue({ suggestion: RESULT, usage: null });
    await db.update(workspaces).set({ settings: { aiHidden: ["unratedHistory", "water"] } }).where(eq(workspaces.id, workspaceId));
    await db.update(brewLogs).set({ rating: null }).where(eq(brewLogs.id, log.day5!));
    await processParameterSuggestion({ suggestionId: await pending() });
    expect(llm.mock.calls[0]![1].brews.map((b) => b.tastingNotes)).toEqual(["day1"]);
    expect(llm.mock.calls[0]![2]).toEqual(new Set(["unratedHistory", "water"]));
  });

  it("skips one that's gone or already settled, and records why one failed", async () => {
    expect(await processParameterSuggestion({ suggestionId: randomUUID() })).toEqual({ status: "skipped", reason: "suggestion no longer exists" });
    const done = await pending({ status: "done" });
    expect(await processParameterSuggestion({ suggestionId: done })).toEqual({ status: "skipped", reason: "already done" });
    expect(llm).not.toHaveBeenCalled();

    const failing = await pending();
    await redis.set(`aicharge:${failing}`, "{}", "EX", 60);
    await failSuggestion(failing, "The AI service couldn't be reached");
    expect(await redis.get(`aicharge:${failing}`)).toBeNull();
    expect(await row(failing)).toMatchObject({ status: "failed", error: "The AI service couldn't be reached" });
  });

  it("refunds a pending suggestion removed with its bean before calling the provider", async () => {
    const suggestionId = await pending({ requestedBy: userId });
    const day = "2026-10-01";
    const userKey = `aibudget:${day}:u:${userId}`;
    const workspaceKey = `aibudget:${day}:w:${workspaceId}`;
    await redis.set(userKey, 6, "EX", 60);
    await redis.set(workspaceKey, 8, "EX", 60);
    await redis.set(`aicharge:${suggestionId}`, JSON.stringify({ workspaceId, userId, cost: 2, day }), "EX", 60);
    await db.delete(beans).where(eq(beans.id, id.guji));
    expect(await processParameterSuggestion({ suggestionId })).toEqual({ status: "skipped", reason: "suggestion no longer exists" });
    expect(llm).not.toHaveBeenCalled();
    expect(await redis.mget(userKey, workspaceKey, `aicharge:${suggestionId}`)).toEqual(["4", "6", null]);
  });
});

describe("step temps (docs/api/llm-contract.md §9b)", () => {
  it("says how far each earlier brew moved its step temps, and gives the recipe's at its target", async () => {
    await db.insert(recipeSteps).values({ id: randomUUID(), recipeId: id.house, stepOrder: 1, stepType: "bloom", durationSec: 45, advance: "tap", targetWaterGrams: 50, targetTempC: 85, kettleOffsetC: -2 });
    await db.update(brewLogs).set({ stepTempShiftC: 2 }).where(eq(brewLogs.id, log.day5!));
    const context = (await loadSuggestContext(request("recipe")))!;
    const target = context.recipe!.targetTempC!;
    expect(context.recipe!.steps).toMatchObject([{ targetTempC: 85, kettleSetC: target - 2, kettleFollows: true }]); // the next brew hasn't set a temp yet
    const [day5, day4] = context.brews;
    expect(day5?.stepTempShiftC).toBe(2);
    expect(day4?.stepTempShiftC).toBeNull();
  });
});

// Thin body got "Longer ratio" routes (BACKLOG.md item 15): the prompt
// must say which way the ratio moves for body.
describe("ratio direction for body (docs/api/llm-contract.md §9)", () => {
  it("leverOrder and the routes say thin means less water", () => {
    expect(RESEARCH_FINDINGS.find((f) => f.key === "leverOrder")?.text).toContain("weak or thin wants a shorter ratio");
    expect(PROMPT_TEXT.suggestOutput).toContain("less water against a finer grind for a thin one");
    expect(PROMPT_TEXT.suggestOutput).toContain("a longer one after a thin or weak cup");
  });
});
