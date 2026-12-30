import type { RecipeCopy } from "@barista/shared/recipeCopy";
import { ratioWater, scaleStepTimes, shiftStepTemps, shiftWindow, extractionYield as sharedExtractionYield } from "@barista/shared/brew";
import {
  beanProcesses,
  beanFreezes,
  beans,
  brewLogMarks,
  ingredients,
  drinkIngredients,
  drinks,
  brewLogs,
  brewers,
  grinders,
  recipeGrindSettings,
  recipes,
  recipeStyles,
  recipeSteps,
  waterProfiles,
  prepTools,
  brewLogTools,
  brewProblems,
  brewLogProblems,
  brewLogFlavors,
  brewServingFlavors,
  brewServings,
  flavorLexicons,
  type Bean,
  type BlendType,
  type DetailedRoastLevel,
  type OriginArea,
  type RoastType,
  type BrewLog,
  type CoffeeSpecies,
  type Brewer,
  type MarkKind,
  type RecipeStyle,
  type MethodKind,
  type ServingUnit,
  type WaterProfile,
  type SteepTemp,
  type DilutionWith,
} from "@barista/shared/schema";
import { DEFAULT_LEXICON, LEXICON_FORMAT, LEXICON_VERSION, flavorLabel, resolvePicks, type FlavorLexicon, type FlavorPick } from "@barista/shared/flavors";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { db } from "./db.js";
import { workspaceZone } from "./zone.js";
import { config } from "./config.js";
import { localBrewDate } from "./localDate.js";
import { effectiveRoastAge, type FreezePeriodLike } from "@barista/shared/roastAge";
import type { AiDetail } from "@barista/shared/aiDetails";
import { quickTasteWords } from "@barista/shared/quickTastes";
import type { BrewProfile } from "@barista/shared/brewProfile";
import { loadPreferences, type PreferencesInput } from "./preferences.js";
import { loadBrewProfile } from "./brewProfile.js";
import { experimentCup, experimentResultLines, type ExperimentCupInfo } from "./experiments.js";
import { brewStepTemps, type AiStep } from "./stepTemps.js";
import { dialColumns, grinderColumns, unitOf, usableSetting, type GrinderInfo, type SettingUnit } from "./equipment.js";
import { withLearnedMove } from "./usualMove.js";
export type { GrinderInfo } from "./equipment.js";

// The water a brew was made with: its name and whatever figures are recorded
// (mg/L; GH and KH as CaCO3). docs/api/water-profiles.md §3c.
export type WaterInfo = Pick<
  WaterProfile,
  | "name" | "tdsPpm" | "generalHardnessPpm" | "alkalinityPpm" | "calciumPpm" | "magnesiumPpm"
  | "sodiumPpm" | "potassiumPpm" | "bicarbonatePpm" | "chloridePpm" | "sulfatePpm" | "ph"
>;
// Espresso brews: what the machine (the log's brewer) lets the barista control.
export type MachineInfo = Pick<Brewer, "name" | "preinfusion" | "flowControl" | "pressureControl">;

// What the LLM sees about one brew (docs/api/llm-contract.md §9).
export interface BrewSummary {
  timestamp: string;
  // Effective age on the brew's date: days since roasting minus days frozen.
  roastAgeDays: number | null;
  daysFrozenBeforeBrew: number | null;
  recipeName: string | null;
  // How the recipe brews (StyleInfo). Compare brews of the same style.
  recipeStyle: StyleInfo | null;
  // The recipe's brew method (filter / espresso), null without a recipe.
  methodKind: MethodKind | null;
  // The grind setting only means something for this grinder (docs/api/llm-contract.md §9).
  grinder: GrinderInfo | null;
  water: WaterInfo | null; // the water profile used, if recorded
  machine: MachineInfo | null; // espresso only
  // Timer marks, earliest first: first drop (espresso), a step's real end,
  // and steps held on the timer (docs/api/llm-contract.md §9).
  marks: Array<{ kind: MarkKind; stepOrder: number | null; atSec: number }>;
  // Prep tools used, in checklist order (docs/api/prep-tools.md §3d). Empty
  // means none were recorded, not that none were used.
  prepTools: string[];
  // What went wrong while brewing, in list order (docs/api/brew-problems.md
  // §6b). Empty means none were recorded, not that nothing went wrong.
  problems: string[];
  // The coffee's flavors picked on the wheel, in wheel order, each with its
  // place: "Blueberry (Fruity › Berry)" (docs/api/llm-contract.md §9).
  flavors: string[];
  // One-tap verdicts in words: "too sour / acidic" (docs/api/llm-contract.md
  // §9). Empty means none were picked.
  quickTastes: string[];
  actualDoseGrams: number;
  actualWaterGrams: number | null; // null for espresso
  actualIceGrams: number | null; // flash chilled: ice in the server the hot water was brewed onto
  // What it aimed for, before any overshoot (docs/api/brew-logs.md §6); null
  // on older brews. Always sent: target vs actual is how
  // the AI sees a pour that went over and how it rated (llm-contract.md §9).
  targetDoseGrams: number | null;
  targetWaterGrams: number | null; // null for espresso
  targetIceGrams: number | null;
  actualYieldGrams: number | null; // measured beverage weight (shot weight for espresso; with the ice for flash chilled)
  brewRatio: number | null; // (water + ice) / dose; for espresso yield / dose
  tdsPercent: number | null; // refractometer reading
  extractionYieldPercent: number | null; // from TDS (docs/api/brew-logs.md §6)
  actualTempC: number | null;
  // How far this brew moved the step temps that follow its water temp
  // (docs/api/recipes.md §5); null = none, or no difference.
  stepTempShiftC: number | null;
  actualGrindSetting: number | null; // the number on the grinder's dial, or its total clicks (equipment.ts)
  grindRpm: number | null; // grinder speed, variable-speed grinders only
  steeping: boolean; // a long cold brew started and not finished: no result yet
  // Beans weighed before grinding and grounds out; retention = in − out
  // (docs/api/brew-logs.md §6). actualDoseGrams is what went into the brew.
  beanWeightInGrams: number | null;
  groundWeightOutGrams: number | null;
  grinderRetentionGrams: number | null;
  actualTimeSec: number;
  // How it was served: a drink and its ingredient types (milk, syrup…), or
  // null for the coffee on its own.
  drink: { name: string; ingredientTypes: string[] } | null;
  // The coffee tasted on its own (for a milk drink, only if tasted straight).
  rating: number | null;
  tastingNotes: string | null;
  // The finished drink (milk and syrup mask acidity and bitterness).
  drinkRating: number | null;
  drinkTastingNotes: string | null;
  // Cold styles: where a long brew steeped (fridge / room), and the dilution
  // it was served with (1 : dilutionRatio, with dilutedWith); null if neat.
  steepTemp: SteepTemp | null;
  dilutionRatio: number | null;
  dilutedWith: DilutionWith | null;
  // A long batch diluted in the jar: the water added to the whole batch, g
  // (docs/api/brew-servings.md §6c); null when kept as concentrate.
  jarWaterGrams: number | null;
  // A cold brew batch's servings, oldest first (docs/api/brew-servings.md
  // §6c): the batch as it was drunk. Empty for any other brew.
  servings: ServingInfo[];
  // The window this brew aimed for (the recipe's, or changed for this brew;
  // docs/api/brew-logs.md §6): a long style's steep in hours, any other
  // timed brew's finish (espresso: shot time) in seconds. Both or neither.
  steepMinHours: number | null;
  steepMaxHours: number | null;
  expectedFinishMinSec: number | null;
  expectedFinishMaxSec: number | null;
}

// One glass poured from a batch (llm-contract.md §9): concentrate poured,
// what it was diluted with (none: neat), and how it tasted. Who drank it
// isn't sent.
export interface ServingInfo {
  timestamp: string;
  concentrateGrams: number;
  diluentGrams: number | null;
  dilutedWith: DilutionWith | null;
  rating: number | null;
  tastingNotes: string | null;
  flavors: string[];
}

// The drink a brew was made for: tasting notes may describe the whole drink.
// servingSize is the size made ("12 fl oz"), and amounts are scaled to it.
export interface DrinkInfo {
  name: string;
  servingSize: string | null;
  ingredients: Array<{ name: string; ingredientType: string; amount: string | null; note: string | null }>;
}

type Size = { size: number | null; unit: ServingUnit | null };
const ML_PER_FL_OZ = 29.5735;
const toMl = (s: Size) => (s.size === null || s.unit === null ? null : s.unit === "fl_oz" ? s.size * ML_PER_FL_OZ : s.size);
const sizeLabel = (s: Size) => (s.size === null || s.unit === null ? null : `${s.size} ${s.unit === "fl_oz" ? "fl oz" : "ml"}`);

// Scale an ingredient amount from the drink's default size to the size made.
export function scaledAmount(value: number | null, unit: string | null, factor: number): string | null {
  if (value === null) return unit;
  const n = Math.round(value * factor * 100) / 100;
  return unit ? `${n} ${unit}` : String(n);
}

// A recipe's setting for a grinder, with its unit on a dial with turns.
type StartingPoint = { grinderName: string; setting: number } & SettingUnit;

export interface BrewContext {
  // roastLevel: one of ROAST_LEVELS (light … dark), or null if unknown.
  // detailedRoastLevel (cinnamon … french), roastType (filter, espresso,
  // omni) and blendType (single_origin, blend, other): null if unknown.
  bean: {
    roasterName: string;
    beanName: string;
    batchNumber: string | null; // a home-roast batch: one roast of this bean
    process: string | null; // the workspace's name for it (docs/api/bean-processes.md §4b)
    roastLevel: string | null;
    detailedRoastLevel: DetailedRoastLevel | null;
    roastType: RoastType | null;
    blendType: BlendType | null;
    decaf: boolean;
    roastDate: string | null;
    flavorProfile: string | null; // the roaster's tasting notes: the cup to aim for
    originArea: OriginArea | null;
    country: string | null;
    region: string | null;
    altitudeMasl: number | null;
    varieties: string[] | null; // cultivars, as the roaster names them
    species: CoffeeSpecies[] | null;
    roastWeightLossPercent: number | null; // % of the green weight lost in roasting
  };
  // The brew's copy of its recipe (RecipeCopy, @barista/shared/recipeCopy),
  // or the live one for a brew logged before copies; the grind starting
  // points (per grinder; the brew's grinder is in grinderName) are always
  // the live recipe's. For an analysis the steps, step temps and finish
  // window are already the brew's (scaledToBrew, brewStepTemps).
  recipe: (Omit<RecipeCopy, "steps" | "stepTempsFollowBrew"> & { steps: AiStep[]; grindStartingPoints: StartingPoint[] }) | null;
  // Only this brew, no earlier ones (docs/api/llm-contract.md §9).
  brew: BrewSummary;
  drink: DrinkInfo | null; // the brew's drink, if any
  // The barista's running figures (worker/src/brewProfile.ts), from their
  // brews before this one; null unless asked for, or too few brews.
  profile: BrewProfile | null;
  preferences: PreferencesInput | null; // the barista's learned ones (worker/src/preferences.ts)
  // Experiments (worker/src/experiments.ts): the run and option an
  // experiment cup was for, and the barista's finished results as lines
  // (only when asked for, like the profile).
  experiment: ExperimentCupInfo | null;
  experiments: string[] | null;
  ratingScale: "0.5-5";
}

// A recipe's style (docs/api/recipe-styles.md §5e): the workspace's name for
// it, and the built-in it brews like (pour_over, immersion, hybrid,
// cold_brew; standard, soup; moka, ibrik; other). A custom style such as
// "Inverted" brews like immersion: judge it as that.
export interface StyleInfo {
  name: string;
  brewsLike: RecipeStyle;
}

interface BrewJoins {
  recipeName: string | null;
  recipeStyle: StyleInfo | null;
  methodKind: MethodKind | null;
  grinder: GrinderInfo | null;
  water: WaterInfo | null;
  machine: MachineInfo | null;
}
export type BrewRow = BrewLog & BrewJoins;

function ratio(brew: BrewLog): number | null {
  const out = ratioWater(brew.actualWaterGrams, brew.actualIceGrams) ?? brew.actualYieldGrams;
  return out === null ? null : Math.round((out / brew.actualDoseGrams) * 100) / 100;
}

// Extraction yield, % (docs/api/brew-logs.md §6), by the shared rule.
export function extractionYield(brew: BrewLog, style: StyleInfo | null): number | null {
  return sharedExtractionYield({ ...brew, brewsLike: style?.brewsLike ?? null });
}

// Coffee left in the grinder, g: beans in − grounds out (both weighed).
export function grinderRetention(brew: Pick<BrewLog, "beanWeightInGrams" | "groundWeightOutGrams">): number | null {
  const { beanWeightInGrams: into, groundWeightOutGrams: out } = brew;
  return into === null || out === null ? null : Math.round((into - out) * 100) / 100;
}

export function summarize(
  brew: BrewRow,
  roastDate: Date | null,
  freezes: readonly FreezePeriodLike[],
  marks: ReadonlyMap<string, BrewSummary["marks"]>,
  tools: ReadonlyMap<string, string[]>,
  problems: ReadonlyMap<string, string[]>,
  flavors: ReadonlyMap<string, string[]>,
  servings: ReadonlyMap<string, ServingInfo[]>,
  servedAs: ReadonlyMap<string, NonNullable<BrewSummary["drink"]>>,
  zone: string | null = config.brewTimezone, // the workspace's (zone.ts), for a brew without a UTC offset
): BrewSummary {
  const age = roastDate
    ? effectiveRoastAge(roastDate.toISOString(), freezes, localBrewDate(brew.timestamp, brew.utcOffsetMinutes, zone))
    : null;
  return {
    timestamp: brew.timestamp.toISOString(),
    roastAgeDays: age?.ageDays ?? null,
    daysFrozenBeforeBrew: age?.daysFrozen ?? null,
    recipeName: brew.recipeName,
    recipeStyle: brew.recipeStyle,
    methodKind: brew.methodKind,
    grinder: brew.grinder,
    water: brew.water,
    machine: brew.machine,
    marks: marks.get(brew.id) ?? [],
    prepTools: tools.get(brew.id) ?? [],
    problems: problems.get(brew.id) ?? [],
    flavors: flavors.get(brew.id) ?? [],
    quickTastes: quickTasteWords(brew.quickTastes),
    actualDoseGrams: brew.actualDoseGrams,
    actualWaterGrams: brew.actualWaterGrams,
    actualIceGrams: brew.actualIceGrams,
    targetDoseGrams: brew.targetDoseGrams,
    targetWaterGrams: brew.targetWaterGrams,
    targetIceGrams: brew.targetIceGrams,
    actualYieldGrams: brew.actualYieldGrams,
    brewRatio: ratio(brew),
    tdsPercent: brew.tdsPercent,
    extractionYieldPercent: extractionYield(brew, brew.recipeStyle),
    actualTempC: brew.actualTempC,
    stepTempShiftC: brew.stepTempShiftC,
    actualGrindSetting: brew.actualGrindSetting,
    grindRpm: brew.grindRpm,
    steeping: brew.steeping,
    beanWeightInGrams: brew.beanWeightInGrams,
    groundWeightOutGrams: brew.groundWeightOutGrams,
    grinderRetentionGrams: grinderRetention(brew),
    actualTimeSec: brew.actualTimeSec,
    drink: brew.drinkId ? (servedAs.get(brew.drinkId) ?? null) : null,
    rating: brew.rating,
    tastingNotes: brew.tastingNotes,
    drinkRating: brew.drinkRating,
    drinkTastingNotes: brew.drinkTastingNotes,
    steepTemp: brew.steepTemp,
    dilutionRatio: brew.dilutionRatio,
    dilutedWith: brew.dilutedWith,
    jarWaterGrams: brew.jarWaterGrams,
    servings: servings.get(brew.id) ?? [],
    steepMinHours: brew.steepMinHours,
    steepMaxHours: brew.steepMaxHours,
    expectedFinishMinSec: brew.expectedFinishMinSec,
    expectedFinishMaxSec: brew.expectedFinishMaxSec,
  };
}

// Each drink's name and ingredient types, for labelling how brews were served.
export async function drinksServed(drinkIds: string[]): Promise<Map<string, NonNullable<BrewSummary["drink"]>>> {
  const ids = [...new Set(drinkIds)];
  if (ids.length === 0) return new Map();
  const [names, types] = await Promise.all([
    db.select({ id: drinks.id, name: drinks.name }).from(drinks).where(inArray(drinks.id, ids)),
    db
      .selectDistinct({ drinkId: drinkIngredients.drinkId, type: ingredients.ingredientType })
      .from(drinkIngredients)
      .innerJoin(ingredients, eq(drinkIngredients.ingredientId, ingredients.id))
      .where(inArray(drinkIngredients.drinkId, ids)),
  ]);
  return new Map(
    names.map((d) => [d.id, { name: d.name, ingredientTypes: types.filter((t) => t.drinkId === d.id).map((t) => t.type).sort() }])
  );
}

async function loadDrink(drinkId: string, made: Size): Promise<DrinkInfo | null> {
  const [drink] = await db
    .select({ name: drinks.name, size: drinks.servingSize, unit: drinks.servingUnit })
    .from(drinks)
    .where(eq(drinks.id, drinkId))
    .limit(1);
  if (!drink) return null;
  const parts = await db
    .select({
      name: ingredients.name,
      ingredientType: ingredients.ingredientType,
      amountValue: drinkIngredients.amountValue,
      amountUnit: drinkIngredients.amountUnit,
      note: drinkIngredients.note,
    })
    .from(drinkIngredients)
    .innerJoin(ingredients, eq(drinkIngredients.ingredientId, ingredients.id))
    .where(eq(drinkIngredients.drinkId, drinkId))
    .orderBy(asc(drinkIngredients.position));
  // Amounts are for the drink's default size; scale them to the size made.
  const [madeMl, defaultMl] = [toMl(made), toMl(drink)];
  const factor = madeMl && defaultMl ? madeMl / defaultMl : 1;
  return {
    name: drink.name,
    servingSize: sizeLabel(made) ?? sizeLabel(drink),
    ingredients: parts.map(({ amountValue, amountUnit, ...c }) => ({ ...c, amount: scaledAmount(amountValue, amountUnit, factor) })),
  };
}

export async function marksFor(brewLogIds: string[]): Promise<Map<string, BrewSummary["marks"]>> {
  const rows = await db
    .select({ brewLogId: brewLogMarks.brewLogId, kind: brewLogMarks.kind, stepOrder: brewLogMarks.stepOrder, atSec: brewLogMarks.atSec })
    .from(brewLogMarks)
    .where(inArray(brewLogMarks.brewLogId, brewLogIds))
    .orderBy(asc(brewLogMarks.atSec));
  const byLog = new Map<string, BrewSummary["marks"]>();
  for (const { brewLogId, ...mark } of rows) byLog.set(brewLogId, [...(byLog.get(brewLogId) ?? []), mark]);
  return byLog;
}

// Each brew's prep tool names, in checklist order.
export async function toolsFor(brewLogIds: string[]): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ brewLogId: brewLogTools.brewLogId, name: prepTools.name })
    .from(brewLogTools)
    .innerJoin(prepTools, eq(brewLogTools.toolId, prepTools.id))
    .where(inArray(brewLogTools.brewLogId, brewLogIds))
    .orderBy(asc(prepTools.position), asc(prepTools.name));
  const byLog = new Map<string, string[]>();
  for (const { brewLogId, name } of rows) byLog.set(brewLogId, [...(byLog.get(brewLogId) ?? []), name]);
  return byLog;
}

// Each brew's problem names, in list order.
export async function problemsFor(brewLogIds: string[]): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ brewLogId: brewLogProblems.brewLogId, name: brewProblems.name })
    .from(brewLogProblems)
    .innerJoin(brewProblems, eq(brewLogProblems.problemId, brewProblems.id))
    .where(inArray(brewLogProblems.brewLogId, brewLogIds))
    .orderBy(asc(brewProblems.position), asc(brewProblems.name));
  const byLog = new Map<string, string[]>();
  for (const { brewLogId, name } of rows) byLog.set(brewLogId, [...(byLog.get(brewLogId) ?? []), name]);
  return byLog;
}

// Each brew's flavor picks as the AI reads them, in its workspace's wheel
// order, labelled and placed from that wheel (as saved for one it no longer
// has).
export async function flavorsFor(brewLogIds: string[]): Promise<Map<string, string[]>> {
  if (brewLogIds.length === 0) return new Map();
  const rows = await db
    .select({ id: brewLogFlavors.brewLogId, key: brewLogFlavors.flavorKey, label: brewLogFlavors.label, place: brewLogFlavors.place, workspaceId: brewLogs.workspaceId })
    .from(brewLogFlavors)
    .innerJoin(brewLogs, eq(brewLogFlavors.brewLogId, brewLogs.id))
    .where(inArray(brewLogFlavors.brewLogId, brewLogIds));
  return labelPicks(rows);
}

// Flavor picks (by brew or serving id) labelled and placed from their
// workspace's wheel, in its order.
async function labelPicks(rows: ReadonlyArray<FlavorPick & { id: string; workspaceId: string }>): Promise<Map<string, string[]>> {
  const byId = new Map<string, string[]>();
  if (rows.length === 0) return byId;
  const lexicons = new Map<string, FlavorLexicon>();
  const workspaceIds = [...new Set(rows.map((r) => r.workspaceId))];
  for (const row of await db.select().from(flavorLexicons).where(inArray(flavorLexicons.workspaceId, workspaceIds))) {
    lexicons.set(row.workspaceId, { format: LEXICON_FORMAT, version: LEXICON_VERSION, name: row.name, flavors: row.flavors });
  }
  const saved = new Map<string, { workspaceId: string; picks: FlavorPick[] }>();
  for (const { id, key, label, place, workspaceId } of rows) {
    const entry = saved.get(id) ?? { workspaceId, picks: [] };
    entry.picks.push({ key, label, place });
    saved.set(id, entry);
  }
  for (const [id, { workspaceId, picks }] of saved) {
    const lexicon = lexicons.get(workspaceId) ?? DEFAULT_LEXICON;
    byId.set(id, resolvePicks(lexicon, picks).map((p) => flavorLabel(lexicon, p)));
  }
  return byId;
}

// Each batch's servings, oldest first, with their flavor picks
// (llm-contract.md §9).
export async function servingsFor(brewLogIds: string[]): Promise<Map<string, ServingInfo[]>> {
  const byLog = new Map<string, ServingInfo[]>();
  if (brewLogIds.length === 0) return byLog;
  const rows = await db
    .select({ serving: brewServings, workspaceId: brewLogs.workspaceId })
    .from(brewServings)
    .innerJoin(brewLogs, eq(brewServings.brewLogId, brewLogs.id))
    .where(inArray(brewServings.brewLogId, brewLogIds))
    .orderBy(asc(brewServings.timestamp), asc(brewServings.createdAt));
  if (rows.length === 0) return byLog;
  const ws = new Map(rows.map((r) => [r.serving.id, r.workspaceId]));
  const picks = await db
    .select({ id: brewServingFlavors.servingId, key: brewServingFlavors.flavorKey, label: brewServingFlavors.label, place: brewServingFlavors.place })
    .from(brewServingFlavors)
    .where(inArray(brewServingFlavors.servingId, [...ws.keys()]));
  const flavors = await labelPicks(picks.map((p) => ({ ...p, workspaceId: ws.get(p.id)! })));
  for (const { serving: v } of rows) {
    const list = byLog.get(v.brewLogId) ?? [];
    list.push({
      timestamp: v.timestamp.toISOString(),
      concentrateGrams: v.concentrateGrams,
      diluentGrams: v.diluentGrams,
      dilutedWith: v.dilutedWith,
      rating: v.rating,
      tastingNotes: v.tastingNotes,
      flavors: flavors.get(v.id) ?? [],
    });
    byLog.set(v.brewLogId, list);
  }
  return byLog;
}

// A brew whose recipe was deleted still names it, from its copy.
export function withJoins({ brew, ...joins }: { brew: BrewLog } & BrewJoins): BrewRow {
  return {
    ...brew,
    ...joins,
    recipeName: joins.recipeName ?? brew.recipeCopy?.name ?? null,
    recipeStyle: joins.recipeStyle ?? brew.recipeCopy?.style ?? null,
  };
}

const machineBrewers = alias(brewers, "machine_brewer");

export function selectBrews() {
  return db
    .select({
      brew: brewLogs,
      recipeName: recipes.name,
      recipeStyle: { name: recipeStyles.name, brewsLike: recipeStyles.brewsLike },
      methodKind: brewers.kind,
      grinder: grinderColumns,
      water: {
        name: waterProfiles.name,
        tdsPpm: waterProfiles.tdsPpm,
        generalHardnessPpm: waterProfiles.generalHardnessPpm,
        alkalinityPpm: waterProfiles.alkalinityPpm,
        calciumPpm: waterProfiles.calciumPpm,
        magnesiumPpm: waterProfiles.magnesiumPpm,
        sodiumPpm: waterProfiles.sodiumPpm,
        potassiumPpm: waterProfiles.potassiumPpm,
        bicarbonatePpm: waterProfiles.bicarbonatePpm,
        chloridePpm: waterProfiles.chloridePpm,
        sulfatePpm: waterProfiles.sulfatePpm,
        ph: waterProfiles.ph,
      },
      machine: {
        name: machineBrewers.name,
        preinfusion: machineBrewers.preinfusion,
        flowControl: machineBrewers.flowControl,
        pressureControl: machineBrewers.pressureControl,
      },
    })
    .from(brewLogs)
    .leftJoin(recipes, eq(brewLogs.recipeId, recipes.id))
    .leftJoin(recipeStyles, eq(recipes.styleId, recipeStyles.id))
    .leftJoin(brewers, eq(recipes.brewerId, brewers.id))
    .leftJoin(grinders, eq(brewLogs.grinderId, grinders.id))
    .leftJoin(waterProfiles, eq(brewLogs.waterProfileId, waterProfiles.id))
    // The brewer the log was made with, as a machine only when it's espresso.
    .leftJoin(machineBrewers, and(eq(brewLogs.brewerId, machineBrewers.id), eq(machineBrewers.kind, "espresso")));
}

// A bean as the AI sees it, with what its roast age is worked out from.
export interface LoadedBean {
  info: BrewContext["bean"];
  roastDate: Date | null;
  freezes: FreezePeriodLike[];
}
export async function loadBean(beanId: string): Promise<LoadedBean | null> {
  const [beanRow] = await db.select().from(beans).where(eq(beans.id, beanId)).limit(1);
  if (!beanRow) return null;
  const bean: Bean = beanRow;
  const [processRow, freezes] = await Promise.all([
    bean.processId
      ? db.select({ name: beanProcesses.name }).from(beanProcesses).where(eq(beanProcesses.id, bean.processId)).limit(1).then((r) => r[0])
      : Promise.resolve(undefined),
    db.select({ frozenOn: beanFreezes.frozenOn, thawedOn: beanFreezes.thawedOn }).from(beanFreezes).where(eq(beanFreezes.beanId, beanId)),
  ]);
  return {
    info: {
      roasterName: bean.roasterName,
      beanName: bean.beanName,
      batchNumber: bean.batchNumber,
      process: processRow?.name ?? null,
      roastLevel: bean.roastLevel,
      detailedRoastLevel: bean.detailedRoastLevel,
      roastType: bean.roastType,
      blendType: bean.blendType,
      decaf: bean.decaf,
      roastDate: bean.roastDate ? bean.roastDate.toISOString().slice(0, 10) : null,
      flavorProfile: bean.flavorProfile,
      originArea: bean.originArea,
      country: bean.country,
      region: bean.region,
      altitudeMasl: bean.altitudeMasl,
      varieties: bean.varieties,
      species: bean.species,
      roastWeightLossPercent: bean.roastWeightLossPercent,
    },
    roastDate: bean.roastDate,
    freezes,
  };
}

// The workspace's bags of this bean's coffee: the same roaster and name,
// ignoring case and spaces at the ends (as the brew page's repeat does).
export async function sameCoffeeIds(beanId: string): Promise<string[]> {
  const [b] = await db.select({ workspaceId: beans.workspaceId, roasterName: beans.roasterName, beanName: beans.beanName }).from(beans).where(eq(beans.id, beanId));
  if (!b) return [beanId];
  const rows = await db
    .select({ id: beans.id })
    .from(beans)
    .where(
      and(
        eq(beans.workspaceId, b.workspaceId),
        sql`LOWER(TRIM(${beans.roasterName})) = ${b.roasterName.trim().toLowerCase()}`,
        sql`LOWER(TRIM(${beans.beanName})) = ${b.beanName.trim().toLowerCase()}`,
      ),
    );
  return rows.map((x) => x.id);
}

// Returns null if the brew log was deleted after the job was queued.
// profile: what the workspace keeps from the AI, to add the brew profile,
// learned preferences and usual grind move (an analysis); without it there
// are none (chat, checks).
export async function loadBrewContext(brewLogId: string, options: { profile?: ReadonlySet<AiDetail> } = {}): Promise<BrewContext | null> {
  const [target] = await selectBrews().where(eq(brewLogs.id, brewLogId)).limit(1);
  if (!target) return null;
  const brew = withJoins(target);

  const bean = await loadBean(brew.beanId);
  if (!bean) return null; // Bean deletion cascades, so this means the log is going too.

  const [recipe, marks, tools, problems, flavors, servings, servedAs, zone, profile, preferences, experiment, experimentsSeen, grinder] = await Promise.all([
    recipeAsBrewed(brew),
    marksFor([brew.id]),
    toolsFor([brew.id]),
    problemsFor([brew.id]),
    flavorsFor([brew.id]),
    servingsFor([brew.id]),
    drinksServed(brew.drinkId ? [brew.drinkId] : []),
    workspaceZone(brew.workspaceId),
    options.profile ? profileFor(brew, bean.info.roastLevel, options.profile) : Promise.resolve(null),
    options.profile ? loadPreferences({ personId: brew.userId, workspaceId: brew.workspaceId }, options.profile) : Promise.resolve(null),
    experimentCup(brew.experimentId, brew.experimentOption),
    options.profile && !options.profile.has("experiments") ? experimentResultLines(brew.userId, brew.workspaceId) : Promise.resolve(null),
    withLearnedMove(brew.grinder, { grinderId: brew.grinderId, personId: brew.userId, brewerId: brew.brewerId, recipeKind: brew.methodKind }, options.profile),
  ]);

  return {
    bean: bean.info,
    recipe: recipe && scaledToBrew(recipe, brew.actualWaterGrams),
    brew: summarize({ ...brew, grinder }, bean.roastDate, bean.freezes, marks, tools, problems, flavors, servings, servedAs, zone),
    drink: brew.drinkId ? await loadDrink(brew.drinkId, { size: brew.servingSize, unit: brew.servingUnit }) : null,
    profile,
    preferences,
    experiment,
    experiments: experimentsSeen,
    ratingScale: "0.5-5",
  };
}

// An analysis's profile: the barista's brews before this one, narrowed to
// its brewer, recipe and bean.
async function profileFor(brew: BrewRow, roastLevel: string | null, hidden: ReadonlySet<AiDetail>): Promise<BrewProfile | null> {
  const [brewer] = brew.brewerId ? await db.select({ name: brewers.name, kind: brewers.kind }).from(brewers).where(eq(brewers.id, brew.brewerId)) : [];
  return loadBrewProfile(
    {
      personId: brew.userId,
      workspaceId: brew.workspaceId,
      beanId: brew.beanId,
      focus: { methodKind: brewer?.kind ?? brew.methodKind, brewerId: brew.brewerId, brewer: brewer?.name ?? null, recipeId: brew.recipeId, recipe: brew.recipeName, roastLevel },
      before: brew.timestamp,
      exceptBrewId: brew.id,
    },
    hidden,
  );
}

// The steps and finish window the brew was timed against: with
// stepTimeScaling, steps with scalesWithBatch follow its water ÷ the recipe's,
// as the brew page's timer does (docs/api/llm-contract.md §9).
export function scaledToBrew(recipe: NonNullable<BrewContext["recipe"]>, water: number | null): NonNullable<BrewContext["recipe"]> {
  const w0 = recipe.targetWaterGrams;
  if (recipe.stepTimeScaling !== null && water !== null && w0 !== null && w0 > 0) {
    const { steps, shiftSec } = scaleStepTimes(recipe.steps, water / w0, recipe.stepTimeScaling);
    if (steps !== recipe.steps) {
      const window = shiftWindow(recipe.expectedFinishMinSec, recipe.expectedFinishMaxSec, shiftSec);
      return { ...recipe, steps, expectedFinishMinSec: window.min, expectedFinishMaxSec: window.max };
    }
  }
  return recipe;
}

// The recipe the brew was judged against (docs/api/llm-contract.md §9): its
// copy, with the live recipe's grind starting points while the link lasts;
// the live recipe for a brew logged before copies, whose shift moved every step temp.
async function recipeAsBrewed(brew: BrewLog): Promise<BrewContext["recipe"]> {
  if (!brew.recipeCopy) {
    const live = brew.recipeId ? await loadRecipe(brew.recipeId) : null;
    return live && { ...live, steps: shiftStepTemps(live.steps, brew.stepTempShiftC) };
  }
  const { stepTempsFollowBrew: _old, ...copy } = brew.recipeCopy;
  return { ...copy, steps: brewStepTemps(brew.recipeCopy, brew.stepTempShiftC), grindStartingPoints: brew.recipeId ? await grindStartingPointsOf(brew.recipeId) : [] };
}

// Without old settings its grinder's dial can't read (GRIND-DIAL-24).
async function grindStartingPointsOf(recipeId: string): Promise<StartingPoint[]> {
  const rows = await db
    .select({ grinderName: grinders.name, setting: recipeGrindSettings.setting, dial: dialColumns })
    .from(recipeGrindSettings)
    .innerJoin(grinders, eq(recipeGrindSettings.grinderId, grinders.id))
    .where(eq(recipeGrindSettings.recipeId, recipeId))
    .orderBy(asc(grinders.name));
  return rows.flatMap(({ dial, ...p }) => (usableSetting(dial, p.setting) === null ? [] : [{ ...p, ...unitOf(dial) }]));
}

// Its step temps are the ones at its target (STEP-TEMPS-21).
export async function loadRecipe(recipeId: string): Promise<BrewContext["recipe"]> {
  const [row] = await db
    .select({
      name: recipes.name,
      brewer: brewers.name,
      style: { name: recipeStyles.name, brewsLike: recipeStyles.brewsLike },
      methodKind: brewers.kind,
      targetDoseGrams: recipes.targetDoseGrams,
      targetWaterGrams: recipes.targetWaterGrams,
      targetIceGrams: recipes.targetIceGrams,
      expectedYieldGrams: recipes.expectedYieldGrams,
      expectedFinishMinSec: recipes.expectedFinishMinSec,
      expectedFinishMaxSec: recipes.expectedFinishMaxSec,
      firstDropMinSec: recipes.firstDropMinSec,
      firstDropMaxSec: recipes.firstDropMaxSec,
      flowUnit: recipes.flowUnit,
      stepTimeScaling: recipes.stepTimeScaling,
      targetTempC: recipes.targetTempC,
      steepMinHours: recipes.steepMinHours,
      steepMaxHours: recipes.steepMaxHours,
      steepTemp: recipes.steepTemp,
      dilutionRatio: recipes.dilutionRatio,
      dilutionWith: recipes.dilutionWith,
    })
    .from(recipes)
    .innerJoin(brewers, eq(recipes.brewerId, brewers.id))
    .leftJoin(recipeStyles, eq(recipes.styleId, recipeStyles.id))
    .where(eq(recipes.id, recipeId))
    .limit(1);
  if (!row) return null;

  const [steps, grindStartingPoints] = await Promise.all([
    db
      .select({
        stepOrder: recipeSteps.stepOrder,
        stepType: recipeSteps.stepType,
        label: recipeSteps.label,
        durationSec: recipeSteps.durationSec,
        advance: recipeSteps.advance,
        targetWaterGrams: recipeSteps.targetWaterGrams,
        targetTempC: recipeSteps.targetTempC,
        pressureBar: recipeSteps.pressureBar,
        pressureEndBar: recipeSteps.pressureEndBar,
        flowRate: recipeSteps.flowRate,
        flowEndRate: recipeSteps.flowEndRate,
        scalesWithBatch: recipeSteps.scalesWithBatch,
        kettleSetC: recipeSteps.kettleSetC,
        tempOffsetC: recipeSteps.tempOffsetC,
        kettleOffsetC: recipeSteps.kettleOffsetC,
        pourStyle: recipeSteps.pourStyle,
        pourRateGs: recipeSteps.pourRateGs,
        noteBefore: recipeSteps.noteBefore,
        noteAfter: recipeSteps.noteAfter,
      })
      .from(recipeSteps)
      .where(eq(recipeSteps.recipeId, recipeId))
      .orderBy(asc(recipeSteps.stepOrder)),
    grindStartingPointsOf(recipeId),
  ]);

  return { ...row, grindStartingPoints, steps: brewStepTemps({ ...row, steps }, null) };
}
