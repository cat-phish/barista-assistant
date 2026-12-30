import type { Bean } from "@barista/shared/schema";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { BrewHistory, HistoryBest, HistoryRow } from "@barista/shared/brewHistory";
import { AI_DETAILS, type AiDetail } from "@barista/shared/aiDetails";
import type { BrewProfile } from "@barista/shared/brewProfile";
import type { Dial } from "@barista/shared/grindDial";
import type { BrewContext, BrewSummary, DrinkInfo, GrinderInfo, WaterInfo } from "../src/context.js";
import { toBeanReviewInput, toLlmInput, toPeriodInput, toSuggestInput } from "../src/prompt.js";
import type { PeriodBrew, PeriodContext, PeriodFigures } from "../src/periodContext.js";
import type { BeanReviewContext, ReviewBrew } from "../src/beanReview.js";
import type { BeanOption, BrewerInfo, BrewerOption, PastAnalysis, RecipeOption, SuggestBatch, SuggestBrew, SuggestContext } from "../src/suggestContext.js";

// Parity between what the AI is sent and what Settings → AI can switch off
// (docs/api/llm-contract.md §9, "What the AI sees"). Every field of the
// analysis context is either always sent or belongs to an AI_DETAILS key.
// A field added to (or removed from) the context fails the type check here
// until it's classified; then the tests below check the switch really drops
// it. A new key also needs its label in frontend/src/lib/aiDetails.ts and a
// line in §9.
type Sees = AiDetail | "always";
type Recipe = NonNullable<BrewContext["recipe"]>;
type Step = Recipe["steps"][number];

const CONTEXT: Record<keyof BrewContext, Sees> = {
  bean: "always", // field by field below
  recipe: "always",
  brew: "always",
  drink: "drink",
  profile: "brewProfile", // line by line in PROFILE
  preferences: "learnedPreferences",
  experiment: "experiments",
  experiments: "experiments",
  ratingScale: "always",
};

const BREW: Record<keyof BrewSummary, Sees> = {
  timestamp: "always",
  roastAgeDays: "always",
  daysFrozenBeforeBrew: "always",
  recipeName: "always",
  recipeStyle: "always",
  methodKind: "always",
  grinder: "always", // its name; details in GRINDER
  water: "water", // its name; figures in WATER
  machine: "machine",
  marks: "marks",
  prepTools: "prepTools",
  problems: "problems",
  flavors: "always", // with the tasting notes
  quickTastes: "always", // with the tasting notes too
  actualDoseGrams: "always",
  actualWaterGrams: "always",
  actualIceGrams: "always",
  targetDoseGrams: "always",
  targetWaterGrams: "always",
  targetIceGrams: "always",
  actualYieldGrams: "always",
  brewRatio: "always",
  tdsPercent: "tds",
  extractionYieldPercent: "tds",
  actualTempC: "temp",
  stepTempShiftC: "temp",
  actualGrindSetting: "always",
  grindRpm: "rpm",
  steeping: "always",
  beanWeightInGrams: "grinderWeights",
  groundWeightOutGrams: "grinderWeights",
  grinderRetentionGrams: "grinderWeights",
  actualTimeSec: "always",
  drink: "drink",
  rating: "always",
  tastingNotes: "always",
  drinkRating: "drink",
  drinkTastingNotes: "drink",
  steepTemp: "always",
  dilutionRatio: "always",
  dilutedWith: "always",
  jarWaterGrams: "always", // goes with the dilution: how strong the jar is
  servings: "servings",
  steepMinHours: "always",
  steepMaxHours: "always",
  expectedFinishMinSec: "always",
  expectedFinishMaxSec: "always",
};

const BEAN: Record<keyof BrewContext["bean"], Sees> = {
  roasterName: "always",
  beanName: "always",
  batchNumber: "batchNumber",
  process: "process",
  roastLevel: "roastLevel",
  detailedRoastLevel: "roastLevel",
  roastType: "roastType",
  blendType: "decafBlend",
  decaf: "decafBlend",
  roastDate: "always",
  flavorProfile: "flavorProfile",
  originArea: "origin",
  country: "origin",
  region: "origin",
  altitudeMasl: "altitude",
  varieties: "variety",
  species: "variety",
  roastWeightLossPercent: "weightLoss",
};

const RECIPE: Record<keyof Recipe, Sees> = {
  name: "always",
  brewer: "always",
  style: "always",
  methodKind: "always",
  targetDoseGrams: "always",
  targetWaterGrams: "always",
  targetIceGrams: "always",
  expectedYieldGrams: "always",
  expectedFinishMinSec: "always",
  expectedFinishMaxSec: "always",
  firstDropMinSec: "always",
  firstDropMaxSec: "always",
  targetTempC: "temp",
  steepMinHours: "always",
  steepMaxHours: "always",
  steepTemp: "always",
  dilutionRatio: "always",
  dilutionWith: "always",
  grindStartingPoints: "grindStartingPoints",
  flowUnit: "always",
  stepTimeScaling: "recipeSteps", // says the step times were scaled
  steps: "recipeSteps", // field by field in STEP
};

// Each step goes with recipeSteps; these are switched off on their own too.
const STEP: Record<keyof Step, Sees> = {
  stepOrder: "always",
  stepType: "always",
  label: "always",
  durationSec: "always",
  advance: "always",
  targetWaterGrams: "always",
  targetTempC: "temp",
  pressureBar: "always",
  pressureEndBar: "always",
  flowRate: "always",
  flowEndRate: "always",
  scalesWithBatch: "always", // only on a recipe with stepTimeScaling
  kettleSetC: "temp", // a temperature, like targetTempC
  tempFollows: "temp", // sent only when true, like kettleFollows
  kettleFollows: "temp",
  pourStyle: "always",
  pourRateGs: "always",
  noteBefore: "always",
  noteAfter: "always",
};

// All but the name and the unit also go with grinderDetails. The dial's own
// fields only give the unit (GRIND-DIAL-28).
const GRINDER: Record<Exclude<keyof GrinderInfo, keyof Dial> | "settingUnit", Sees> = {
  name: "always",
  settingUnit: "always",
  adjustment: "grinderDetails",
  settingMin: "grinderDetails",
  settingMax: "grinderDetails",
  stepSize: "grinderDetails",
  usualAdjustment: "grinderDetails",
  burrType: "grinderDetails",
  burrSizeMm: "grinderDetails",
  power: "grinderDetails",
  variableSpeed: "rpm",
  rpmMin: "rpm",
  rpmMax: "rpm",
};

// All of it also goes with water.
const WATER: Record<keyof WaterInfo, Sees> = {
  name: "water",
  tdsPpm: "waterMinerals",
  generalHardnessPpm: "waterMinerals",
  alkalinityPpm: "waterMinerals",
  calciumPpm: "waterMinerals",
  magnesiumPpm: "waterMinerals",
  sodiumPpm: "waterMinerals",
  potassiumPpm: "waterMinerals",
  bicarbonatePpm: "waterMinerals",
  chloridePpm: "waterMinerals",
  sulfatePpm: "waterMinerals",
  ph: "waterMinerals",
};

const DRINK: Record<keyof DrinkInfo, Sees> = { name: "drink", servingSize: "drink", ingredients: "drink" };

// Not fields: they decide which brews are analyzed (processor.test.ts) or,
// for "Suggest parameters", sent as history.
const NOT_FIELDS: AiDetail[] = ["unratedHistory", "analyzeUnrated"];

// Every field recorded, so nothing is dropped as empty.
const grinder: GrinderInfo = { name: "EK43", adjustment: "stepless", settingMin: 0, settingMax: 16, stepSize: 0.5, usualAdjustment: 1, burrType: "flat", burrSizeMm: 98, power: "electric", variableSpeed: true, rpmMin: 300, rpmMax: 1500, dialStyle: "turns", clicksPerTurn: 60, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false };
const water: WaterInfo = { name: "TWW", tdsPpm: 120, generalHardnessPpm: 80, alkalinityPpm: 40, calciumPpm: 30, magnesiumPpm: 10, sodiumPpm: 5, potassiumPpm: 2, bicarbonatePpm: 48, chloridePpm: 7, sulfatePpm: 9, ph: 7.2 };
const brew: BrewSummary = {
  timestamp: "2026-10-20T08:00:00.000Z", roastAgeDays: 10, daysFrozenBeforeBrew: 2, recipeName: "House", recipeStyle: { name: "Cold brew", brewsLike: "cold_brew" }, methodKind: "filter",
  grinder, water, machine: { name: "Linea", preinfusion: "manual", flowControl: "manual", pressureControl: "none" }, marks: [{ kind: "first_drop", stepOrder: null, atSec: 7 }],
  prepTools: ["WDT"], problems: ["Channeling"], flavors: ["Blueberry (Fruity › Berry)"], quickTastes: ["too sour / acidic"], actualDoseGrams: 60, actualWaterGrams: 500, actualIceGrams: 100, targetDoseGrams: 60, targetWaterGrams: 500, targetIceGrams: 100, actualYieldGrams: 420, brewRatio: 8.33, tdsPercent: 4.2, extractionYieldPercent: 19.5,
  actualTempC: 20, stepTempShiftC: 1, actualGrindSetting: 12, grindRpm: 900, steeping: true, beanWeightInGrams: 60.3, groundWeightOutGrams: 60, grinderRetentionGrams: 0.3, actualTimeSec: 57600,
  drink: { name: "Iced latte", ingredientTypes: ["milk"] }, rating: 4, tastingNotes: "Chocolate", drinkRating: 5, drinkTastingNotes: "Sweet", steepTemp: "fridge", dilutionRatio: 1,
  dilutedWith: "milk", jarWaterGrams: 100,
  servings: [{ timestamp: "2026-10-21T08:00:00.000Z", concentrateGrams: 100, diluentGrams: 100, dilutedWith: "water", rating: 4.5, tastingNotes: "Cocoa", flavors: ["Cocoa (Sweet)"] }],
  steepMinHours: 14, steepMaxHours: 20, expectedFinishMinSec: 100, expectedFinishMaxSec: 200,
} as BrewSummary;
// The brew profile (llm-contract.md §9, "Brew profile") goes as lines: each
// part, and the words its line is found by.
const PROFILE: Record<keyof BrewProfile, [Sees, string]> = {
  brews: ["always", "Rated brews by this barista"],
  rating: ["always", "mean rating 3.9."],
  best: ["tds", "rated 4.5+"],
  temp: ["temp", "kettle temperature"],
  time: ["always", "Usual total time"],
  roastAge: ["always", "by roast age"],
  routes: ["always", "suggested routes"],
};
const profile: BrewProfile = {
  brews: 40,
  rating: 3.9,
  best: { methodKind: "filter", brews: 6, tdsPercent: [1.3, 1.42], extractionYieldPercent: [19.5, 21] },
  temp: { brewer: "V60", roastLevel: "light", byTempC: [{ at: 92, brews: 3, rating: 3.6 }, { at: 94, brews: 4, rating: 4.2 }] },
  time: { recipe: "House", byDose: [{ doseGrams: 15, brews: 5, medianSec: 185 }] },
  roastAge: { byWeek: [{ at: 7, brews: 2, rating: 3.5 }, { at: 14, brews: 3, rating: 4.3 }] },
  routes: { brews: 3, rating: 4.1, otherRating: 3.7, recent: [{ label: "More water", rating: 4.5 }] },
};
const full: BrewContext = {
  bean: { roasterName: "Onyx", beanName: "Monarch", batchNumber: "7", process: "Washed", roastLevel: "light", detailedRoastLevel: "city", roastType: "filter", blendType: "blend", decaf: true, roastDate: "2026-10-10", flavorProfile: "Peach", originArea: "africa", country: "Ethiopia", region: "Guji", altitudeMasl: 2000, varieties: ["Heirloom"], species: ["arabica"], roastWeightLossPercent: 15 },
  recipe: {
    name: "House", brewer: "Toddy", style: { name: "Cold brew", brewsLike: "cold_brew" }, methodKind: "filter", targetDoseGrams: 60, targetWaterGrams: 500, targetIceGrams: 100, expectedYieldGrams: 420, expectedFinishMinSec: 100,
    expectedFinishMaxSec: 200, firstDropMinSec: 5, firstDropMaxSec: 9, targetTempC: 20, steepMinHours: 14, steepMaxHours: 20, steepTemp: "fridge", dilutionRatio: 1, dilutionWith: "milk",
    grindStartingPoints: [{ grinderName: "EK43", setting: 12 }], flowUnit: "ml_s", stepTimeScaling: 0.5,
    steps: [{ stepOrder: 1, stepType: "pour", label: "Fill", durationSec: 30, advance: "tap", targetWaterGrams: 500, targetTempC: 20, pressureBar: 9, pressureEndBar: 6, flowRate: 2, flowEndRate: 1 , scalesWithBatch: true, kettleSetC: 21, tempFollows: true, kettleFollows: true, pourStyle: "laminar", pourRateGs: 3, noteBefore: "Open switch", noteAfter: "Close switch"}],
  },
  brew,
  drink: { name: "Iced latte", servingSize: "12 fl oz", ingredients: [{ name: "Milk", ingredientType: "milk", amount: "200 g", note: null }] },
  profile,
  preferences: { mine: ["Prefers 19-20% EY (n=6)"], workspace: ["Decaf after 3pm"] },
  experiment: { name: "Water temperature", variable: "temperature", option: "93 °C", otherOptions: ["88 °C"], heldSteady: { ratio: 16 }, status: "open" },
  experiments: ["Water temperature (temperature), 2 finished runs: 93 °C preferred in 2 of 2, 2 cups."],
  ratingScale: "0.5-5",
} as BrewContext;

type Obj = Record<string, unknown>;
// Where each map's fields land in the input: [map, its object in the input].
const PLACES: Array<[string, Record<string, Sees>, (input: Obj) => Obj | undefined]> = [
  ["context", CONTEXT, (i) => i],
  ["brew", BREW, (i) => i.brew as Obj | undefined],
  ["bean", BEAN, (i) => i.bean as Obj | undefined],
  ["recipe", RECIPE, (i) => i.recipe as Obj | undefined],
  ["step", STEP, (i) => ((i.recipe as Obj | undefined)?.steps as Obj[] | undefined)?.[0]],
  ["grinder", GRINDER, (i) => ((i.equipment as Obj | undefined)?.grinders as Obj | undefined)?.EK43 as Obj | undefined],
  ["water", WATER, (i) => ((i.equipment as Obj | undefined)?.waters as Obj | undefined)?.TWW as Obj | undefined],
  ["drink", DRINK, (i) => i.drink as Obj | undefined],
];
// The grinder's and water's names are sent on the brew, as the key to their details.
const sent = (input: Obj, place: string, key: string): boolean => {
  if (place === "grinder" && key === "name") return (input.brew as Obj).grinder === "EK43";
  if (place === "water" && key === "name") return (input.brew as Obj | undefined)?.water === "TWW";
  return PLACES.find(([p]) => p === place)![2](input)?.[key] !== undefined;
};

describe("what the AI sees: every field always sent or switchable (llm-contract.md §9)", () => {
  const cases = PLACES.flatMap(([place, map]) => Object.entries(map).map(([key, sees]) => [place, key, sees] as const));

  it.each(cases.filter(([, , sees]) => sees === "always"))("%s.%s is always sent", (place, key) => {
    const everythingOff = new Set<AiDetail>(AI_DETAILS.filter((d) => !NOT_FIELDS.includes(d)));
    expect(sent(toLlmInput(full) as Obj, place, key)).toBe(true);
    // Except what a switch drops as a whole (the recipe's steps).
    if (place !== "step") expect(sent(toLlmInput(full, everythingOff) as Obj, place, key)).toBe(true);
  });

  it.each(cases.filter(([, , sees]) => sees !== "always"))("%s.%s goes with %s", (place, key, sees) => {
    expect(sent(toLlmInput(full) as Obj, place, key)).toBe(true);
    expect(sent(toLlmInput(full, new Set([sees as AiDetail])) as Obj, place, key)).toBe(false);
  });

  it("a dial's own fields are never sent, only the unit they give", () => {
    for (const input of [toLlmInput(full), toSuggestInput(suggest)]) expect(JSON.stringify(input)).not.toMatch(/dialStyle|clicksPerTurn|numbersPerTurn|clicksPerNumber|numbersBackwards|grinderDial/);
  });

  it("bean containerId is never sent to the AI", () => {
    const neverSent = ["containerId"] as const satisfies readonly (keyof Bean)[];
    expectTypeOf<Extract<keyof BrewContext["bean"], (typeof neverSent)[number]>>().toBeNever();
    for (const key of neverSent) expect(toLlmInput(full).bean).not.toHaveProperty(key);
  });

  it("every AI_DETAILS key switches something off", () => {
    const used = new Set(cases.map(([, , sees]) => sees));
    expect(AI_DETAILS.filter((d) => !used.has(d) && !NOT_FIELDS.includes(d))).toEqual([]);
  });
});

describe("the brew profile: each line always sent or switchable (llm-contract.md §9)", () => {
  const lines = (hidden: AiDetail[]) => (toLlmInput(full, new Set(hidden)) as Obj).profile as string[] | undefined;
  const has = (hidden: AiDetail[], words: string) => (lines(hidden) ?? []).some((l) => l.includes(words));
  const everythingOff = AI_DETAILS.filter((d) => !NOT_FIELDS.includes(d) && d !== "brewProfile");

  it.each(Object.entries(PROFILE))("%s", (_key, [sees, words]) => {
    expect(has([], words)).toBe(true);
    if (sees === "always") expect(has(everythingOff, words)).toBe(true);
    else expect(has([sees as AiDetail], words)).toBe(false);
  });

  it("goes in the suggestion's input too, and brewProfile drops all of it", () => {
    expect(lines(["brewProfile"])).toBeUndefined();
    expect((toSuggestInput(suggest) as Obj).profile).toEqual(lines([]));
    expect((toSuggestInput(suggest, new Set(["brewProfile"])) as Obj).profile).toBeUndefined();
  });
});

// "Suggest parameters" (§9b) sends the brew about to be made and earlier
// brews: these fields on top of the maps above (each earlier brew is a BREW,
// another bean's a BEAN, the recipe a RECIPE).
const SUGGEST: Record<keyof SuggestContext, Sees> = {
  source: "always",
  batch: "always", // field by field in BATCH
  bean: "always",
  roastAgeDays: "always",
  daysFrozen: "always",
  recipe: "always",
  brewer: "always", // field by field in BREWER
  grinder: "always", // its name; details in GRINDER
  typicalGrind: "grinderDetails",
  history: "always", // the coffee's counts, field by field in HISTORY
  brews: "always", // each like brew; unrated ones: unratedHistory
  options: "always", // only the kinds asked; field by field below
  profile: "brewProfile", // line by line in PROFILE
  preferences: "learnedPreferences",
  experiments: "experiments",
  ratingScale: "always",
};
// What else it may suggest. The ids are matched back from ref, not sent.
const RECIPE_OPTION: Record<Exclude<keyof RecipeOption, "id">, Sees> = {
  ref: "always",
  name: "always",
  brewer: "always",
  methodKind: "always",
  style: "always",
  targetDoseGrams: "always",
  targetWaterGrams: "always",
  targetIceGrams: "always",
  expectedYieldGrams: "always",
  targetTempC: "temp",
};
const BREWER_OPTION: Record<Exclude<keyof BrewerOption, "id">, Sees> = { ref: "always", name: "always", kind: "always" };
const BEAN_OPTION: Record<Exclude<keyof BeanOption, "id">, Sees> = {
  ref: "always",
  bean: "always", // field by field in BEAN
  roastAgeDays: "always",
  gramsLeft: "always", // whether there's enough for the batch
};
const EARLIER: Record<Exclude<keyof SuggestBrew, keyof BrewSummary>, Sees> = {
  sameBag: "always",
  sameBean: "always",
  sameRecipe: "always",
  sameGrinder: "always",
  bean: "always", // another bean's, field by field in BEAN
  analysis: "always", // field by field in ANALYSIS
  match: "always", // best match's tier
};
// The coffee's history (§9b): counts, not notes. The ids stay in the worker.
const HISTORY: Record<keyof BrewHistory, Sees> = { brews: "always", firstAt: "always", lastAt: "always", recipes: "always", brewers: "always" };
const HISTORY_ROW: Record<Exclude<keyof HistoryRow, "id">, Sees> = {
  name: "always",
  brewer: "always", // a recipe's
  brews: "always",
  lastAt: "always",
  bestRating: "always",
  current: "always",
  best: "always", // field by field in HISTORY_BEST
};
// grinderDial only gives the unit.
const HISTORY_BEST: Record<Exclude<keyof HistoryBest, "grinderDial"> | "settingUnit", Sees> = { grindSetting: "always", settingUnit: "always", grinder: "always", tempC: "temp", rating: "always", at: "always", recipe: "always" };
const ANALYSIS: Record<keyof PastAnalysis, Sees> = {
  reasoning: "always",
  nextStep: "always",
  confidence: "always",
  suggestedGrindDelta: "always",
  suggestedTempDelta: "always",
  suggestedRpmDelta: "always",
  suggestedDoseDelta: "always",
  suggestedYieldDelta: "always",
  helpful: "always",
};
// The batch about to be brewed, which the AI keeps: it suggests the ratio.
const BATCH: Record<keyof SuggestBatch, Sees> = { doseGrams: "always", waterGrams: "always", iceGrams: "always", yieldGrams: "always", ratio: "always" };
// An espresso machine's controls go with machine.
const BREWER: Record<keyof BrewerInfo, Sees> = { name: "always", kind: "always", preinfusion: "machine", flowControl: "machine", pressureControl: "machine" };

const pastAnalysis: PastAnalysis = { reasoning: "Sour.", nextStep: "Finer.", confidence: "low", suggestedGrindDelta: "finer", suggestedTempDelta: 1, suggestedRpmDelta: 50, suggestedDoseDelta: 0.5, suggestedYieldDelta: 2, helpful: true };
const suggest: SuggestContext = {
  source: "recipe",
  batch: { doseGrams: 20, waterGrams: 200, iceGrams: 100, yieldGrams: 36, ratio: 15 }, // every field, though no batch has them all
  bean: full.bean,
  roastAgeDays: 12,
  daysFrozen: 2,
  recipe: { ...full.recipe!, grindStartingPoints: [] }, // typicalGrind is only sent without one
  brewer: { name: "Linea", kind: "espresso", preinfusion: "manual", flowControl: "manual", pressureControl: "manual" },
  grinder,
  typicalGrind: { from: 24, to: 30 },
  history: {
    brews: 3,
    firstAt: "2026-08-01T07:00:00.000Z",
    lastAt: "2026-10-01T07:00:00.000Z",
    recipes: [
      {
        id: "recipe-1",
        name: "House",
        brewer: "V60",
        brews: 3,
        lastAt: "2026-10-01T07:00:00.000Z",
        bestRating: 4.5,
        current: true,
        best: { grindSetting: 18, grinder: "EK43", grinderDial: grinder, tempC: 94, rating: 4.5, at: "2026-09-01T07:00:00.000Z" },
      },
    ],
    brewers: [
      { id: "brewer-1", name: "V60", brews: 3, lastAt: "2026-10-01T07:00:00.000Z", bestRating: 4.5, current: true, best: { grindSetting: 18, grinder: "C40", tempC: 94, rating: 4.5, at: "2026-09-01T07:00:00.000Z", recipe: "House" } },
    ],
  },
  brews: [{ ...brew, sameBag: false, sameBean: false, sameRecipe: true, sameGrinder: true, bean: full.bean, analysis: pastAnalysis, match: "similarBean" } as SuggestBrew],
  options: {
    recipes: [
      {
        ref: "r1",
        id: "recipe-2",
        name: "Kalita",
        brewer: "Wave",
        methodKind: "filter",
        style: { name: "Pour over", brewsLike: "pour_over" },
        targetDoseGrams: 20,
        targetWaterGrams: 320,
        targetIceGrams: 10,
        expectedYieldGrams: 280,
        targetTempC: 93,
      },
    ],
    brewers: [{ ref: "b1", id: "brewer-2", name: "Origami", kind: "filter" }],
    beans: [{ ref: "n1", id: "bean-2", bean: full.bean, roastAgeDays: 9, gramsLeft: 120 }],
  },
  profile,
  preferences: { mine: ["Prefers 19-20% EY (n=6)"], workspace: [], recentVotes: [{ vote: "down", on: "Cooler water", changes: "90 °C", reason: "never cooler" }] },
  experiments: full.experiments,
  ratingScale: "0.5-5",
};
const SUGGEST_PLACES: Array<[string, Record<string, Sees>, (input: Obj) => Obj | undefined]> = [
  ["suggest", SUGGEST, (i) => i],
  ["earlier", { ...BREW, ...EARLIER }, (i) => (i.brews as Obj[] | undefined)?.[0]],
  ["earlier bean", BEAN, (i) => (i.brews as Obj[] | undefined)?.[0]?.bean as Obj | undefined],
  ["analysis", ANALYSIS, (i) => (i.brews as Obj[] | undefined)?.[0]?.analysis as Obj | undefined],
  ["brewer", BREWER, (i) => i.brewer as Obj | undefined],
  ["batch", BATCH, (i) => i.batch as Obj | undefined],
  ["history", HISTORY, (i) => i.history as Obj | undefined],
  ["history row", HISTORY_ROW, (i) => ((i.history as Obj | undefined)?.recipes as Obj[] | undefined)?.[0]],
  ["history best", HISTORY_BEST, (i) => {
    const h = i.history as Obj | undefined;
    const best = (rows: unknown) => (rows as Obj[] | undefined)?.[0]?.best as Obj | undefined;
    return h && { ...best(h.recipes), ...best(h.brewers) }; // recipe is only on a brewer row's
  }],
  ["recipe option", RECIPE_OPTION, (i) => ((i.options as Obj | undefined)?.recipes as Obj[] | undefined)?.[0]],
  ["brewer option", BREWER_OPTION, (i) => ((i.options as Obj | undefined)?.brewers as Obj[] | undefined)?.[0]],
  ["bean option", BEAN_OPTION, (i) => ((i.options as Obj | undefined)?.beans as Obj[] | undefined)?.[0]],
  ["option bean", BEAN, (i) => ((i.options as Obj | undefined)?.beans as Obj[] | undefined)?.[0]?.bean as Obj | undefined],
];
const suggestSent = (input: Obj, place: string, key: string): boolean => {
  const at = SUGGEST_PLACES.find(([p]) => p === place)![2](input);
  if (place === "earlier" && key === "grinder") return at?.grinder === "EK43"; // by name
  if (place === "earlier" && key === "water") return at?.water === "TWW";
  return at?.[key] !== undefined;
};

describe("what Suggest parameters sends: every field always sent or switchable (llm-contract.md §9b)", () => {
  const cases = SUGGEST_PLACES.flatMap(([place, map]) => Object.entries(map).map(([key, sees]) => [place, key, sees] as const));

  it.each(cases.filter(([, , sees]) => sees === "always"))("%s.%s is always sent", (place, key) => {
    const everythingOff = new Set<AiDetail>(AI_DETAILS.filter((d) => !NOT_FIELDS.includes(d)));
    expect(suggestSent(toSuggestInput(suggest) as Obj, place, key)).toBe(true);
    expect(suggestSent(toSuggestInput(suggest, everythingOff) as Obj, place, key)).toBe(true);
  });

  it.each(cases.filter(([, , sees]) => sees !== "always"))("%s.%s goes with %s", (place, key, sees) => {
    expect(suggestSent(toSuggestInput(suggest) as Obj, place, key)).toBe(true);
    expect(suggestSent(toSuggestInput(suggest, new Set([sees as AiDetail])) as Obj, place, key)).toBe(false);
  });
});

// A bean review (docs/api/llm-contract.md §9d): the brews and the bean as the
// analysis sends them, so only what it adds is classified here.
const REVIEW: Record<keyof BeanReviewContext, Sees> = { bean: "always", brews: "always", ratingScale: "always" };
const REVIEW_BREW: Record<Exclude<keyof ReviewBrew, keyof BrewSummary>, Sees> = { brewer: "always" };

describe("what a bean review sends (llm-contract.md §9d)", () => {
  const context: BeanReviewContext = { bean: full.bean, brews: [{ ...brew, brewer: "V60" }], ratingScale: "0.5-5" };

  it("classifies its own fields as always sent", () => {
    const input = toBeanReviewInput(context) as Obj;
    for (const key of Object.keys(REVIEW)) expect(input[key], key).toBeDefined();
    for (const key of Object.keys(REVIEW_BREW)) expect((input.brews as Obj[])[0]![key], key).toBeDefined();
  });

  it("drops what the workspace hides, as the analysis does", () => {
    const bean = (hidden: AiDetail[]) => toBeanReviewInput(context, new Set(hidden)).bean as Obj;
    expect(bean([]).country).toBeDefined();
    expect(bean(["origin"]).country).toBeUndefined();
    const sent = toBeanReviewInput(context, new Set<AiDetail>(["tds", "problems"])).brews as unknown as Obj[];
    expect(sent[0]!.tdsPercent).toBeUndefined();
    expect(sent[0]!.problems).toBeUndefined();
  });
});

// A recap's summary or a chat Period (docs/api/llm-contract.md §9f): each
// brew as the analysis sends one, so only what the period adds is classified here.
const PERIOD: Record<keyof PeriodContext, Sees> = {
  kind: "always",
  period: "always",
  filters: "always", // a chat Period's bean, recipe, brewer and Only mine, by name
  previous: "always",
  figures: "always",
  previousFigures: "always",
  brews: "always",
  brewsLeftOut: "always",
  brewsChosen: "always",
  months: "always", // a year's month figures, same as figures
  monthlySummaries: "always", // a year's own earlier summaries, written under the same switches
  yearHighlights: "always", // Your Year in Coffee's frozen figures; its origins, processes and varieties follow origin, process and variety (below)
  experiments: "experiments", // the period's experiment cups and finished runs
  ratingScale: "always",
};
const PERIOD_BREW: Record<Exclude<keyof PeriodBrew, keyof BrewSummary>, Sees> = { day: "always", bean: "always", brewer: "always" };
const FIGURES: Record<keyof PeriodFigures, Sees> = {
  brews: "always",
  daysBrewed: "always",
  ratedBrews: "always",
  averageRating: "always",
  bestRating: "always",
  coffeeGrams: "always",
  brewsForOthers: "always", // a count, no guest names (backlog 67)
  beans: "always", // by name
  recipes: "always",
  brewers: "always",
};
// In the input, previous becomes previousPeriod.
const PERIOD_INPUT_KEY: Partial<Record<keyof PeriodContext, string>> = { previous: "previousPeriod" };

describe("what a recap summary sends (llm-contract.md §9f)", () => {
  const figures: PeriodFigures = { brews: 70, daysBrewed: 6, ratedBrews: 5, averageRating: 4.1, bestRating: 4.5, coffeeGrams: 105, brewsForOthers: 2, beans: [{ bean: "Onyx – Monarch", brews: 7 }], recipes: [{ recipe: "House", brews: 7 }], brewers: [{ brewer: "V60", brews: 7 }] };
  const context: PeriodContext = {
    kind: "weekly", period: { start: "2026-10-19", end: "2026-10-25" }, previous: { start: "2026-10-12", end: "2026-10-18" }, filters: "Onyx – Monarch · Only mine", figures, previousFigures: figures,
    brews: [{ ...brew, day: "2026-10-20", bean: "Onyx – Monarch", brewer: "V60" }], brewsLeftOut: 69, brewsChosen: "newest", ratingScale: "0.5-5",
    months: [{ month: "2026-10", ...figures }], monthlySummaries: [{ month: "2026-09", summary: "A good month.", highlights: [] }],
    experiments: { cups: 3, concluded: [{ name: "Water temperature", preferred: "93 °C" }] },
    yearHighlights: { longestStreak: { days: 3, start: "2026-10-19", end: "2026-10-21" }, busiestMonth: { month: "2026-10", brews: 9 }, busiestWeekday: { weekday: "Monday", brews: 4 }, favouriteHour: { hour: 8, brews: 5 }, origins: [{ name: "Kenya", brews: 3 }], roasters: [{ name: "Onyx", brews: 3 }], processes: [{ name: "Washed", brews: 3 }], varieties: [{ name: "SL28", brews: 3 }], flavors: [{ name: "Lemon", brews: 2 }], mostImproved: null },
  };
  const everythingOff = new Set<AiDetail>(AI_DETAILS.filter((d) => !NOT_FIELDS.includes(d)));

  it("always sends its own fields, whatever is hidden", () => {
    for (const hidden of [new Set<AiDetail>(), everythingOff]) {
      const input = toPeriodInput(context, hidden) as Obj;
      for (const key of (Object.keys(PERIOD) as Array<keyof PeriodContext>).filter((k) => PERIOD[k] === "always")) expect(input[PERIOD_INPUT_KEY[key] ?? key], key).toBeDefined();
      for (const key of Object.keys(PERIOD_BREW)) expect((input.brews as Obj[])[0]![key], key).toBeDefined();
      for (const key of Object.keys(FIGURES)) expect((input.figures as Obj)[key], key).toBeDefined();
    }
  });

  it("sends the period's experiments unless experiments is hidden", () => {
    expect((toPeriodInput(context) as Obj).experiments).toEqual(context.experiments);
    expect((toPeriodInput(context, new Set(["experiments"])) as Obj).experiments).toBeUndefined();
  });

  it("drops what the workspace hides from each brew, as the analysis does", () => {
    const brews = (hidden: AiDetail[]) => toPeriodInput(context, new Set(hidden)).brews as unknown as Obj[];
    expect(brews([])[0]!.tdsPercent).toBeDefined();
    expect(brews(["tds"])[0]!.tdsPercent).toBeUndefined();
    expect(brews(["drink"])[0]!.drinkTastingNotes).toBeUndefined();
    expect(brews(["problems"])[0]!.problems).toBeUndefined();
    const equipment = (hidden: AiDetail[]) => toPeriodInput(context, new Set(hidden)).equipment as Obj;
    expect((equipment([]).grinders as Obj).EK43).toMatchObject({ burrType: "flat" });
    expect((equipment(["grinderDetails"]).grinders as Obj).EK43).toEqual({ settingUnit: "clicks from zero" }); // only its name, on the brew
    const year = (hidden: AiDetail[]) => toPeriodInput(context, new Set(hidden)).yearHighlights as Obj;
    expect(year([])).toMatchObject({ origins: expect.any(Array), processes: expect.any(Array), varieties: expect.any(Array) });
    const off = year(["origin", "process", "variety"]);
    expect([off.origins, off.processes, off.varieties, off.roasters === undefined]).toEqual([undefined, undefined, undefined, false]);
  });
});
