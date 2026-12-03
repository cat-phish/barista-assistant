import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { scalesByDefault } from "@barista/shared/brew";
import { requireMembership, WRITE_ROLES } from "../auth/membership.js";
import { db } from "../db.js";
import { parseBody, sendError } from "../http.js";
import { authedUserId, requireAuth } from "../middleware/requireAuth.js";
import { addUsageRoute, recipeUsage } from "../usage.js";
import { vesselInWorkspace } from "./vessels.js";
import {
  brewers,
  ESPRESSO_STEP_TYPES,
  DILUTION_WITH,
  FLOW_UNITS,
  POUR_STYLES,
  STEEP_TEMPS,
  grinders,
  prepTools,
  RECIPE_STEP_TYPES,
  RECIPE_STYLES,
  STEP_ADVANCE,
  STYLES_BY_KIND,
  recipeGrindSettings,
  recipePrepTools,
  recipes,
  recipeSteps,
  recipeStyles,
  WATER_STEP_TYPES,
  type Brewer,
  type MethodKind,
  type Recipe,
  type RecipeStep,
  type RecipeStyle,
} from "@barista/shared/schema";
import { archiveUpdate } from "../archive.js";
import { decimalSchema, grindSettingSchema, optionalText, updateSchema } from "../validation.js";

// docs/api/recipes.md §5
// style: the workspace's style (docs/api/recipe-styles.md §5e); brewsLike is
// the built-in it brews like, which extraction yield and the AI go by.
export type RecipeStyleSummary = { id: string; name: string; brewsLike: RecipeStyle };
export interface RecipeDetails extends Omit<Recipe, "brewerId" | "styleId" | "parentRecipeId"> {
  brewer: Pick<Brewer, "id" | "name" | "kind">;
  // What it's a variant of, and its direct variants by name.
  parent: { id: string; name: string } | null;
  variants: Array<{ id: string; name: string }>;
  style: RecipeStyleSummary | null;
  grindSettings: Array<{ grinderId: string; grinderName: string; setting: number }>;
  prepToolIds: string[]; // ticked when it's brewed, in checklist order
  steps: Array<Omit<RecipeStep, "recipeId">>;
}

export interface RecipeListResponse {
  recipes: RecipeDetails[];
}

export interface RecipeResponse {
  recipe: RecipeDetails;
}

interface WorkspaceParams {
  workspaceId: string;
}

const MAX_SEC = 24 * 60 * 60;
const seconds = z.number().int().min(0).max(MAX_SEC);
const waterGrams = decimalSchema({ min: 0, max: 10000, scale: 2, exclusiveMin: true, exclusiveMax: true });
const isWaterType = (t: string) => (WATER_STEP_TYPES as readonly string[]).includes(t);
const isEspressoType = (t: string) => (ESPRESSO_STEP_TYPES as readonly string[]).includes(t);
const ANY_KIND_TYPES = new Set(["other", "prep"]); // allowed on every method
// Pressure / flow values allowed per type (docs/api/recipes.md §5); "required" = must have it.
const PRESSURE: Partial<Record<string, "required" | "optional">> = { pressure: "required", preinfusion: "optional", other: "optional" };
const FLOW: Partial<Record<string, "required" | "optional">> = { flow: "required", preinfusion: "optional", other: "optional" };
const profileValue = decimalSchema({ min: 0, max: 20, scale: 1 }).nullable().optional();

const stepSchema = z
  .object({
    stepType: z.enum(RECIPE_STEP_TYPES),
    label: optionalText(255),
    // null = open-ended: last step only (stepsSchema).
    durationSec: seconds.nullable().optional(),
    advance: z.enum(STEP_ADVANCE).default("auto"),
    targetWaterGrams: waterGrams.nullable().optional(),
    targetTempC: decimalSchema({ min: 0, max: 100, scale: 1 }).nullable().optional(),
    pressureBar: profileValue,
    pressureEndBar: profileValue,
    flowRate: profileValue,
    flowEndRate: profileValue,
    // Filter: what to set the kettle to at the step's start (docs/api/recipes.md §5).
    kettleSetC: decimalSchema({ min: 0, max: 100, scale: 1 }).nullable().optional(),
    // Water steps only: how to pour and how fast (g/s).
    pourStyle: z.enum(POUR_STYLES).nullable().optional(),
    pourRateGs: decimalSchema({ min: 0, max: 50, scale: 1 }).nullable().optional(),
    noteBefore: optionalText(255),
    noteAfter: optionalText(255),
    // Left out: the default for its type (scalesByDefault).
    scalesWithBatch: z.boolean().optional(),
  })
  .superRefine((step, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    const hasWater = step.targetWaterGrams != null;
    if (isWaterType(step.stepType) && !hasWater) issue("targetWaterGrams", `is required for a ${step.stepType} step`);
    if (!isWaterType(step.stepType) && step.stepType !== "other" && hasWater) issue("targetWaterGrams", `isn't allowed for a ${step.stepType} step`);
    for (const [start, end, rule] of [
      ["pressureBar", "pressureEndBar", PRESSURE[step.stepType]],
      ["flowRate", "flowEndRate", FLOW[step.stepType]],
    ] as const) {
      if (rule === "required" && step[start] == null) issue(start, `is required for a ${step.stepType} step`);
      if (!rule && (step[start] != null || step[end] != null)) issue(start, `isn't allowed for a ${step.stepType} step`);
      if (step[end] != null && step[start] == null) issue(end, `needs ${start} (a ramp goes from one to the other)`);
    }
    if (step.pressureBar != null && step.flowRate != null) issue("flowRate", "a step targets pressure or flow, not both");
    if (!isWaterType(step.stepType)) {
      if (step.pourStyle != null) issue("pourStyle", `isn't allowed for a ${step.stepType} step (bloom and pour only)`);
      if (step.pourRateGs != null) issue("pourRateGs", `isn't allowed for a ${step.stepType} step (bloom and pour only)`);
    }
    // Prep: what to do before the timer starts, with an optional countdown.
    if (step.stepType === "prep") {
      if (!step.label) issue("label", "is required for a prep step (what to do)");
      if (step.targetTempC != null) issue("targetTempC", "isn't allowed for a prep step");
      if (step.advance !== "auto") issue("advance", "must be auto for a prep step (it isn't timed with the brew)");
      return;
    }
    if ((step.advance === "auto" || step.advance === "auto_log") && step.durationSec === undefined) {
      issue("durationSec", "is required for a step that moves on by itself (null = until you finish, last step only)");
    }
    if (step.advance === "auto_log" && step.durationSec === null) issue("durationSec", "is required for an auto_log step");
  });

const stepsSchema = z
  .array(stepSchema)
  .max(20)
  .superRefine((steps, ctx) => {
    let lastWater: number | null = null;
    let brewing = false; // past the prep steps
    steps.forEach((step, i) => {
      if (step.stepType === "prep") {
        if (brewing) ctx.addIssue({ code: "custom", path: [i, "stepType"], message: "prep steps go before the brew steps" });
        return;
      }
      brewing = true;
      // Open-ended ("until you finish") only makes sense for the last step.
      if (step.advance === "auto" && step.durationSec === null && i < steps.length - 1) {
        ctx.addIssue({ code: "custom", path: [i, "durationSec"], message: "only the last step can run until you finish" });
      }
      // "Pour to" targets are cumulative scale weights.
      if (step.targetWaterGrams != null) {
        if (lastWater !== null && step.targetWaterGrams < lastWater) {
          ctx.addIssue({ code: "custom", path: [i, "targetWaterGrams"], message: "must not be less than an earlier step's" });
        }
        lastWater = step.targetWaterGrams;
      }
    });
  });

const grindSettingsSchema = z
  .array(z.object({ grinderId: z.uuid(), setting: grindSettingSchema }))
  .max(50)
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    list.forEach((g, i) => {
      if (seen.has(g.grinderId)) ctx.addIssue({ code: "custom", path: [i, "grinderId"], message: "appears more than once" });
      seen.add(g.grinderId);
    });
  });

// The prep it starts with: the workspace's prep tools, each once.
const prepToolIdsSchema = z
  .array(z.uuid())
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length, "each once");

const steepHours = decimalSchema({ min: 0.5, max: 72, scale: 1 }).nullable().optional();

// The steep window is a pair: both ends (min ≤ max), or null on either clears both.
type SteepBody = { steepMinHours?: number | null; steepMaxHours?: number | null };
function steepPairIssue(body: SteepBody, ctx: z.RefinementCtx): void {
  const { steepMinHours: min, steepMaxHours: max } = body;
  if ((min === undefined && max === undefined) || min === null || max === null) return;
  if (min === undefined || max === undefined) {
    ctx.addIssue({ code: "custom", path: [min === undefined ? "steepMinHours" : "steepMaxHours"], message: "send both ends of the steep window" });
  } else if (min > max) {
    ctx.addIssue({ code: "custom", path: ["steepMaxHours"], message: "must not be less than steepMinHours" });
  }
}
function clearSteepTogether<T extends SteepBody>(body: T): T {
  return body.steepMinHours === null || body.steepMaxHours === null ? { ...body, steepMinHours: null, steepMaxHours: null } : body;
}

const recipeFields = {
  name: z.string().trim().min(1).max(255),
  brewerId: z.uuid(),
  // A variant of this recipe (parentError).
  parentRecipeId: z.uuid().nullable().optional(),
  targetDoseGrams: decimalSchema({ min: 0, max: 1000, scale: 2, exclusiveMin: true, exclusiveMax: true }),
  // Required or forbidden depending on the method's kind (kindError).
  targetWaterGrams: waterGrams.nullable().optional(),
  // Flash chilled: ice in the server (docs/api/recipes.md §5); null for espresso.
  targetIceGrams: waterGrams.nullable().optional(),
  expectedYieldGrams: waterGrams.nullable().optional(),
  expectedFinishMinSec: seconds.nullable().optional(),
  expectedFinishMaxSec: seconds.nullable().optional(),
  firstDropMinSec: seconds.nullable().optional(),
  firstDropMaxSec: seconds.nullable().optional(),
  // Seconds off the time at Finish & Save; null = the brewer's (docs/api/recipes.md §5).
  finishOffsetSec: z.number().int().min(-60).max(60).nullable().optional(),
  flowUnit: z.enum(FLOW_UNITS),
  // Filter only (kindError): pour and wait times × batch factor^this
  // (docs/api/recipes.md §5); null = step times stay the same.
  stepTimeScaling: decimalSchema({ min: 0, max: 1, scale: 2, exclusiveMin: true }).nullable().optional(),
  stepTempsFollowBrew: z.boolean().optional(),
  targetTempC: decimalSchema({ min: 0, max: 100, scale: 1 }).nullable().optional(),
  // Cold styles (docs/api/recipes.md §5): the steep window in hours (a pair,
  // steepPairIssue), fridge or room, and the serving dilution.
  steepMinHours: steepHours,
  steepMaxHours: steepHours,
  steepTemp: z.enum(STEEP_TEMPS).nullable().optional(),
  dilutionRatio: decimalSchema({ min: 0, max: 10, scale: 1, exclusiveMin: true }).nullable().optional(),
  dilutionWith: z.enum(DILUTION_WITH).nullable().optional(),
  // How the cup is brewed: one of the workspace's styles for the brewer's
  // method (styleError, docs/api/recipe-styles.md §5e).
  styleId: z.uuid().nullable().optional(),
  // Preselected when brewing this recipe (docs/api/recipes.md §5).
  defaultGrinderId: z.uuid().nullable().optional(),
  // Weighed in for a new brew of it, over the brewer's (docs/api/recipes.md §5).
  defaultVesselId: z.uuid().nullable().optional(),
  grindSettings: grindSettingsSchema,
  prepToolIds: prepToolIdsSchema,
  steps: stepsSchema,
};

const createRecipeSchema = z
  .object({
    ...recipeFields,
    flowUnit: recipeFields.flowUnit.default("g_s"),
    grindSettings: recipeFields.grindSettings.default([]),
    prepToolIds: recipeFields.prepToolIds.default([]),
    steps: recipeFields.steps.default([]),
  })
  .superRefine(steepPairIssue)
  .transform(clearSteepTogether);

const updateRecipeSchema = updateSchema({ ...recipeFields, archived: z.boolean() }).superRefine(steepPairIssue).transform(clearSteepTogether);

interface RecipeParams extends WorkspaceParams {
  recipeId: string;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const FINISH_DEFAULT_SPREAD_SEC = 15;
const ESPRESSO_FINISH_DEFAULT_SPREAD_SEC = 3; // a shot's window is closer
const FIRST_DROP_DEFAULT_SPREAD_SEC = 3;

// Time windows are pairs (docs/api/recipes.md §5): one end alone gets the other
// at ±spread; null on either clears both; both must be in order. Returns
// undefined when neither end was sent (leave unchanged).
function timeWindow(
  min: number | null | undefined,
  max: number | null | undefined,
  spread: number,
  names: { min: string; max: string }
): { min: number | null; max: number | null } | { error: string } | undefined {
  if (min === undefined && max === undefined) return undefined;
  if (min === null || max === null) return { min: null, max: null };
  if (min !== undefined && max !== undefined) {
    if (min > max) return { error: `${names.min}: must not be after ${names.max}` };
    return { min, max };
  }
  if (min !== undefined) return { min, max: Math.min(MAX_SEC, min + spread) };
  const end = max as number;
  return { min: Math.max(0, end - spread), max: end };
}

type WindowFields = Partial<
  Pick<Recipe, "expectedFinishMinSec" | "expectedFinishMaxSec" | "firstDropMinSec" | "firstDropMaxSec">
>;

// Both windows from a request body, as recipe columns, or the first error.
// The finish window's default spread depends on the brewer's kind (§5).
function windows(
  body: {
    expectedFinishMinSec?: number | null;
    expectedFinishMaxSec?: number | null;
    firstDropMinSec?: number | null;
    firstDropMaxSec?: number | null;
  },
  kind: MethodKind
): WindowFields | { error: string } {
  const spread = kind === "espresso" ? ESPRESSO_FINISH_DEFAULT_SPREAD_SEC : FINISH_DEFAULT_SPREAD_SEC;
  const finish = timeWindow(body.expectedFinishMinSec, body.expectedFinishMaxSec, spread, {
    min: "expectedFinishMinSec",
    max: "expectedFinishMaxSec",
  });
  if (finish && "error" in finish) return finish;
  const drop = timeWindow(body.firstDropMinSec, body.firstDropMaxSec, FIRST_DROP_DEFAULT_SPREAD_SEC, {
    min: "firstDropMinSec",
    max: "firstDropMaxSec",
  });
  if (drop && "error" in drop) return drop;
  return {
    ...(finish ? { expectedFinishMinSec: finish.min, expectedFinishMaxSec: finish.max } : {}),
    ...(drop ? { firstDropMinSec: drop.min, firstDropMaxSec: drop.max } : {}),
  };
}

// A recipe's style must be one of the workspace's styles for its brewer's
// method (docs/api/recipe-styles.md §5e): pour over, immersion… for filter.
async function styleKind(tx: Tx, styleId: string, workspaceId: string): Promise<MethodKind | null> {
  const [row] = await tx
    .select({ kind: recipeStyles.kind })
    .from(recipeStyles)
    .where(and(eq(recipeStyles.id, styleId), eq(recipeStyles.workspaceId, workspaceId)))
    .limit(1);
  return row?.kind ?? null;
}
async function styleError(tx: Tx, styleId: string | null | undefined, kind: MethodKind, workspaceId: string): Promise<string | null> {
  if (!styleId) return null;
  const of = await styleKind(tx, styleId, workspaceId);
  if (!of) return "styleId: not a style of this workspace";
  return of === kind ? null : `styleId: not a style for ${kind} recipes`;
}

// What a recipe must look like for its method's kind (docs/api/recipes.md §5),
// checked against the recipe as it is after the request.
interface KindCheck {
  targetWaterGrams: number | null;
  targetIceGrams: number | null;
  expectedYieldGrams: number | null;
  firstDropMinSec: number | null;
  stepTimeScaling: number | null;
  steps: ReadonlyArray<{
    stepType: string;
    advance: string;
    targetWaterGrams?: number | null;
    pressureBar?: number | null;
    flowRate?: number | null;
    kettleSetC?: number | null;
  }>;
}
function kindError(kind: MethodKind, r: KindCheck): string | null {
  if (kind === "espresso") {
    if (r.targetWaterGrams !== null) return "targetWaterGrams: must be null for an espresso recipe";
    if (r.targetIceGrams !== null) return "targetIceGrams: must be null for an espresso recipe";
    if (r.stepTimeScaling !== null) return "stepTimeScaling: must be null for an espresso recipe";
    if (r.expectedYieldGrams === null) return "expectedYieldGrams: is required for an espresso recipe (the target shot weight)";
    const i = r.steps.findIndex((step) => !isEspressoType(step.stepType) || step.targetWaterGrams != null);
    if (i >= 0) return `steps.${i}: espresso steps are pre-infusion, soak, pressure, flow, other or prep, without pour-to targets`;
    const k = r.steps.findIndex((step) => step.kettleSetC != null);
    if (k >= 0) return `steps.${k}: kettleSetC is for filter recipes`;
    if (r.steps.filter((step) => step.advance === "first_drop").length > 1) return "steps: at most one step can end at first drop";
    return null;
  }
  const p = r.steps.findIndex((step) => (isEspressoType(step.stepType) && !ANY_KIND_TYPES.has(step.stepType)) || step.pressureBar != null || step.flowRate != null);
  if (p >= 0) return `steps.${p}: pre-infusion, soak, pressure and flow steps are for espresso recipes`;
  const d = r.steps.findIndex((step) => step.advance === "first_drop");
  if (d >= 0) return `steps.${d}: only espresso steps can end at first drop`;
  if (r.targetWaterGrams === null) return "targetWaterGrams: is required";
  if (r.firstDropMinSec !== null) return "firstDropMinSec: only applies to espresso recipes";
  return null;
}

// The FK only proves the method exists; it must also belong to this workspace.
// Locks the method row (MariaDB has no FOR SHARE) so a concurrent brew-method
// DELETE (or kind change) either finishes first or waits for us and then sees
// this recipe (-> 409). Without it the insert hit an FK error -> 500.
// Returns the method's kind, or null if it isn't in this workspace.
async function methodKindInWorkspace(tx: Tx, brewerId: string, workspaceId: string): Promise<MethodKind | null> {
  const [method] = await tx
    .select({ kind: brewers.kind })
    .from(brewers)
    .where(and(eq(brewers.id, brewerId), eq(brewers.workspaceId, workspaceId)))
    .for("update");
  return method?.kind ?? null;
}

// Same idea for grind starting points: every grinder must be in this workspace
// (archived ones allowed), locked so a concurrent grinder delete can't race us.
async function grindersInWorkspace(tx: Tx, grinderIds: string[], workspaceId: string): Promise<boolean> {
  if (grinderIds.length === 0) return true;
  const found = await tx
    .select({ id: grinders.id })
    .from(grinders)
    .where(and(inArray(grinders.id, grinderIds), eq(grinders.workspaceId, workspaceId)))
    .for("update");
  return found.length === new Set(grinderIds).size;
}

// The recipe's prep: every tool in this workspace (archived ones allowed),
// locked like the grinders above.
async function prepToolsInWorkspace(tx: Tx, toolIds: string[], workspaceId: string): Promise<boolean> {
  if (toolIds.length === 0) return true;
  const found = await tx
    .select({ id: prepTools.id })
    .from(prepTools)
    .where(and(inArray(prepTools.id, toolIds), eq(prepTools.workspaceId, workspaceId)))
    .for("update");
  return found.length === toolIds.length;
}

async function insertPrepTools(tx: Tx, recipeId: string, toolIds: string[]): Promise<void> {
  if (toolIds.length === 0) return;
  await tx.insert(recipePrepTools).values(toolIds.map((toolId) => ({ recipeId, toolId })));
}

async function insertSteps(tx: Tx, recipeId: string, steps: z.infer<typeof stepsSchema>): Promise<void> {
  if (steps.length === 0) return;
  await tx.insert(recipeSteps).values(
    steps.map((step, i) => ({
      id: randomUUID(),
      recipeId,
      stepOrder: i + 1,
      stepType: step.stepType,
      label: step.label ?? null,
      durationSec: step.durationSec ?? null,
      advance: step.advance,
      targetWaterGrams: step.targetWaterGrams ?? null,
      targetTempC: step.targetTempC ?? null,
      pressureBar: step.pressureBar ?? null,
      pressureEndBar: step.pressureEndBar ?? null,
      flowRate: step.flowRate ?? null,
      flowEndRate: step.flowEndRate ?? null,
      kettleSetC: step.kettleSetC ?? null,
      pourStyle: step.pourStyle ?? null,
      pourRateGs: step.pourRateGs ?? null,
      noteBefore: step.noteBefore ?? null,
      noteAfter: step.noteAfter ?? null,
      scalesWithBatch: step.stepType === "prep" ? false : (step.scalesWithBatch ?? scalesByDefault(step.stepType)), // prep is off the clock
    }))
  );
}

async function insertGrindSettings(tx: Tx, recipeId: string, list: z.infer<typeof grindSettingsSchema>): Promise<void> {
  if (list.length === 0) return;
  await tx.insert(recipeGrindSettings).values(list.map((g) => ({ id: randomUUID(), recipeId, ...g })));
}

// Why parentId can't be recipeId's parent: not a recipe in this workspace, or
// recipeId itself or one of its variants at any depth (a loop). The
// workspace's recipes are locked so two concurrent re-parentings can't build
// a loop between them. recipeId is null for a new recipe.
async function parentError(tx: Tx, recipeId: string | null, parentId: string, workspaceId: string): Promise<string | null> {
  const rows = await tx
    .select({ id: recipes.id, parentRecipeId: recipes.parentRecipeId })
    .from(recipes)
    .where(eq(recipes.workspaceId, workspaceId))
    .for("update");
  const parentOf = new Map(rows.map((r) => [r.id, r.parentRecipeId]));
  if (!parentOf.has(parentId)) return "parentRecipeId: not a recipe in this workspace";
  const seen = new Set<string>();
  for (let at: string | null | undefined = parentId; at; at = parentOf.get(at)) {
    if (at === recipeId || seen.has(at)) return "parentRecipeId: a recipe can't be a variant of itself or of its own variants";
    seen.add(at);
  }
  return null;
}

const parents = alias(recipes, "parent");

async function loadRecipes(workspaceId: string, recipeId?: string): Promise<RecipeDetails[]> {
  const conditions: SQL[] = [eq(recipes.workspaceId, workspaceId)];
  if (recipeId) conditions.push(eq(recipes.id, recipeId));

  const rows = await db
    .select({
      id: recipes.id,
      workspaceId: recipes.workspaceId,
      name: recipes.name,
      brewer: { id: brewers.id, name: brewers.name, kind: brewers.kind },
      parentId: parents.id,
      parentName: parents.name,
      targetDoseGrams: recipes.targetDoseGrams,
      targetWaterGrams: recipes.targetWaterGrams,
      targetIceGrams: recipes.targetIceGrams,
      expectedYieldGrams: recipes.expectedYieldGrams,
      expectedFinishMinSec: recipes.expectedFinishMinSec,
      expectedFinishMaxSec: recipes.expectedFinishMaxSec,
      firstDropMinSec: recipes.firstDropMinSec,
      firstDropMaxSec: recipes.firstDropMaxSec,
      finishOffsetSec: recipes.finishOffsetSec,
      flowUnit: recipes.flowUnit,
      stepTimeScaling: recipes.stepTimeScaling,
      stepTempsFollowBrew: recipes.stepTempsFollowBrew,
      style: { id: recipeStyles.id, name: recipeStyles.name, brewsLike: recipeStyles.brewsLike },
      targetTempC: recipes.targetTempC,
      steepMinHours: recipes.steepMinHours,
      steepMaxHours: recipes.steepMaxHours,
      steepTemp: recipes.steepTemp,
      dilutionRatio: recipes.dilutionRatio,
      dilutionWith: recipes.dilutionWith,
      defaultGrinderId: recipes.defaultGrinderId,
      defaultVesselId: recipes.defaultVesselId,
      archivedAt: recipes.archivedAt,
      createdAt: recipes.createdAt,
    })
    .from(recipes)
    .innerJoin(brewers, eq(recipes.brewerId, brewers.id))
    .leftJoin(recipeStyles, eq(recipes.styleId, recipeStyles.id))
    .leftJoin(parents, eq(recipes.parentRecipeId, parents.id))
    .where(and(...conditions))
    .orderBy(asc(recipes.name));

  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const [steps, grindRows, prepRows, variantRows] = await Promise.all([
    db.select().from(recipeSteps).where(inArray(recipeSteps.recipeId, ids)).orderBy(asc(recipeSteps.stepOrder)),
    db
      .select({ recipeId: recipeGrindSettings.recipeId, grinderId: grinders.id, grinderName: grinders.name, setting: recipeGrindSettings.setting })
      .from(recipeGrindSettings)
      .innerJoin(grinders, eq(recipeGrindSettings.grinderId, grinders.id))
      .where(inArray(recipeGrindSettings.recipeId, ids))
      .orderBy(asc(grinders.name)),
    db
      .select({ recipeId: recipePrepTools.recipeId, toolId: recipePrepTools.toolId })
      .from(recipePrepTools)
      .innerJoin(prepTools, eq(recipePrepTools.toolId, prepTools.id))
      .where(inArray(recipePrepTools.recipeId, ids))
      .orderBy(asc(prepTools.position), asc(prepTools.name)),
    db
      .select({ parentRecipeId: recipes.parentRecipeId, id: recipes.id, name: recipes.name })
      .from(recipes)
      .where(inArray(recipes.parentRecipeId, ids))
      .orderBy(asc(recipes.name)),
  ]);

  const stepsByRecipe = new Map<string, RecipeDetails["steps"]>();
  for (const { recipeId: owner, ...step } of steps) {
    stepsByRecipe.set(owner, [...(stepsByRecipe.get(owner) ?? []), step]);
  }
  const grindByRecipe = new Map<string, RecipeDetails["grindSettings"]>();
  for (const { recipeId: owner, ...g } of grindRows) {
    grindByRecipe.set(owner, [...(grindByRecipe.get(owner) ?? []), g]);
  }

  const prepByRecipe = new Map<string, string[]>();
  for (const { recipeId: owner, toolId } of prepRows) {
    prepByRecipe.set(owner, [...(prepByRecipe.get(owner) ?? []), toolId]);
  }

  return rows.map(({ parentId, parentName, ...row }) => ({
    ...row,
    parent: parentId && parentName ? { id: parentId, name: parentName } : null,
    variants: variantRows.filter((v) => v.parentRecipeId === row.id).map(({ id, name }) => ({ id, name })),
    grindSettings: grindByRecipe.get(row.id) ?? [],
    prepToolIds: prepByRecipe.get(row.id) ?? [],
    steps: stepsByRecipe.get(row.id) ?? [],
  }));
}

// Mounted at /api/workspaces/:workspaceId/recipes
export const recipesRouter = Router({ mergeParams: true });
recipesRouter.use(requireAuth);
addUsageRoute(recipesRouter, "recipeId", "recipes", recipeUsage, "Recipe not found");

recipesRouter.get("/", async (req: Request<WorkspaceParams>, res: Response<RecipeListResponse>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId))) return;

  res.json({ recipes: await loadRecipes(workspaceId) });
});

recipesRouter.post("/", async (req: Request<WorkspaceParams>, res: Response<RecipeResponse>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId, WRITE_ROLES))) return;

  const body = parseBody(createRecipeSchema, req, res);
  if (!body) return;

  const { steps, grindSettings, prepToolIds, expectedFinishMinSec, expectedFinishMaxSec, firstDropMinSec, firstDropMaxSec, ...rest } = body;
  const recipeId = randomUUID();

  const error = await db.transaction(async (tx) => {
    const kind = await methodKindInWorkspace(tx, body.brewerId, workspaceId);
    if (!kind) return "brewerId: not a brewer in this workspace";
    const window = windows(body, kind);
    if ("error" in window) return window.error;
    const recipeFields = { ...rest, ...window };
    const wrongForKind = kindError(kind, {
      targetWaterGrams: recipeFields.targetWaterGrams ?? null,
      targetIceGrams: recipeFields.targetIceGrams ?? null,
      expectedYieldGrams: recipeFields.expectedYieldGrams ?? null,
      firstDropMinSec: recipeFields.firstDropMinSec ?? null,
      stepTimeScaling: recipeFields.stepTimeScaling ?? null,
      steps,
    });
    if (wrongForKind) return wrongForKind;
    const wrongStyle = await styleError(tx, recipeFields.styleId, kind, workspaceId);
    if (wrongStyle) return wrongStyle;
    if (!(await grindersInWorkspace(tx, grindSettings.map((g) => g.grinderId), workspaceId))) {
      return "grindSettings: grinderId not a grinder in this workspace";
    }
    if (body.defaultGrinderId && !(await grindersInWorkspace(tx, [body.defaultGrinderId], workspaceId))) {
      return "defaultGrinderId: not a grinder in this workspace";
    }
    if (body.defaultVesselId && !(await vesselInWorkspace(tx, body.defaultVesselId, workspaceId))) {
      return "defaultVesselId: not a vessel in this workspace";
    }
    if (!(await prepToolsInWorkspace(tx, prepToolIds, workspaceId))) return "prepToolIds: must be prep tools of this workspace";
    if (body.parentRecipeId) {
      const wrongParent = await parentError(tx, null, body.parentRecipeId, workspaceId);
      if (wrongParent) return wrongParent;
    }
    await tx.insert(recipes).values({ id: recipeId, workspaceId, ...recipeFields });
    await insertGrindSettings(tx, recipeId, grindSettings);
    await insertPrepTools(tx, recipeId, prepToolIds);
    await insertSteps(tx, recipeId, steps);
    return null;
  });

  if (error) {
    sendError(res, 400, error);
    return;
  }

  const [recipe] = await loadRecipes(workspaceId, recipeId);
  if (!recipe) {
    throw new Error(`Recipe ${recipeId} missing after insert`);
  }
  res.status(201).json({ recipe });
});

recipesRouter.patch("/:recipeId", async (req: Request<RecipeParams>, res: Response<RecipeResponse>) => {
  const { workspaceId, recipeId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId, WRITE_ROLES))) return;

  const parsed = parseBody(updateRecipeSchema, req, res);
  if (!parsed) return;
  const { archived, ...body } = parsed;

  // Archiving alone changes nothing the recipe rules check (docs/api/recipes.md §5).
  if (Object.keys(body).length === 0) {
    await db.update(recipes).set(archiveUpdate(recipes.archivedAt, archived)).where(and(eq(recipes.id, recipeId), eq(recipes.workspaceId, workspaceId)));
    const [recipe] = await loadRecipes(workspaceId, recipeId);
    if (!recipe) {
      sendError(res, 404, "Recipe not found");
      return;
    }
    res.json({ recipe });
    return;
  }

  const { steps, grindSettings, prepToolIds, expectedFinishMinSec, expectedFinishMaxSec, firstDropMinSec, firstDropMaxSec, ...rest } = body;

  const outcome = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        brewerId: recipes.brewerId,
        targetWaterGrams: recipes.targetWaterGrams,
        targetIceGrams: recipes.targetIceGrams,
        expectedYieldGrams: recipes.expectedYieldGrams,
        firstDropMinSec: recipes.firstDropMinSec,
        stepTimeScaling: recipes.stepTimeScaling,
        styleId: recipes.styleId,
      })
      .from(recipes)
      .where(and(eq(recipes.id, recipeId), eq(recipes.workspaceId, workspaceId)))
      .for("update");
    if (!existing) return { status: 404, error: "Recipe not found" } as const;

    const kind = await methodKindInWorkspace(tx, rest.brewerId ?? existing.brewerId, workspaceId);
    if (!kind) return { status: 400, error: "brewerId: not a brewer in this workspace" } as const;
    const window = windows(body, kind);
    if ("error" in window) return { status: 400, error: window.error } as const;
    const recipeFields = { ...rest, ...window };
    // Kind rules apply to the recipe as it will be after this change (fields
    // not sent keep their current values).
    const after = { ...existing, ...recipeFields };
    const wrongForKind = kindError(kind, {
      targetWaterGrams: after.targetWaterGrams ?? null,
      targetIceGrams: after.targetIceGrams ?? null,
      expectedYieldGrams: after.expectedYieldGrams ?? null,
      firstDropMinSec: after.firstDropMinSec ?? null,
      stepTimeScaling: after.stepTimeScaling ?? null,
      steps:
        steps ??
        (await tx
          .select({
            stepType: recipeSteps.stepType,
            advance: recipeSteps.advance,
            targetWaterGrams: recipeSteps.targetWaterGrams,
            pressureBar: recipeSteps.pressureBar,
            flowRate: recipeSteps.flowRate,
            kettleSetC: recipeSteps.kettleSetC,
          })
          .from(recipeSteps)
          .where(eq(recipeSteps.recipeId, recipeId))),
    });
    if (wrongForKind) return { status: 400, error: wrongForKind } as const;
    // A sent style must fit; moving to a brewer of the other method clears a
    // style that no longer does.
    const wrongStyle = await styleError(tx, recipeFields.styleId, kind, workspaceId);
    if (wrongStyle) return { status: 400, error: wrongStyle } as const;
    const keptStyleWrong = recipeFields.styleId === undefined && (await styleError(tx, existing.styleId, kind, workspaceId));
    const styleUpdate = keptStyleWrong ? { styleId: null } : {};
    if (grindSettings && !(await grindersInWorkspace(tx, grindSettings.map((g) => g.grinderId), workspaceId))) {
      return { status: 400, error: "grindSettings: grinderId not a grinder in this workspace" } as const;
    }
    if (recipeFields.defaultGrinderId && !(await grindersInWorkspace(tx, [recipeFields.defaultGrinderId], workspaceId))) {
      return { status: 400, error: "defaultGrinderId: not a grinder in this workspace" } as const;
    }
    if (recipeFields.defaultVesselId && !(await vesselInWorkspace(tx, recipeFields.defaultVesselId, workspaceId))) {
      return { status: 400, error: "defaultVesselId: not a vessel in this workspace" } as const;
    }
    if (prepToolIds && !(await prepToolsInWorkspace(tx, prepToolIds, workspaceId))) {
      return { status: 400, error: "prepToolIds: must be prep tools of this workspace" } as const;
    }
    if (recipeFields.parentRecipeId) {
      const wrongParent = await parentError(tx, recipeId, recipeFields.parentRecipeId, workspaceId);
      if (wrongParent) return { status: 400, error: wrongParent } as const;
    }

    const archive = archiveUpdate(recipes.archivedAt, archived);
    if (Object.keys(recipeFields).length > 0 || Object.keys(archive).length > 0) {
      await tx.update(recipes).set({ ...recipeFields, ...styleUpdate, ...archive }).where(eq(recipes.id, recipeId));
    }
    // Provided lists replace the old ones entirely.
    if (grindSettings) {
      await tx.delete(recipeGrindSettings).where(eq(recipeGrindSettings.recipeId, recipeId));
      await insertGrindSettings(tx, recipeId, grindSettings);
    }
    if (prepToolIds) {
      await tx.delete(recipePrepTools).where(eq(recipePrepTools.recipeId, recipeId));
      await insertPrepTools(tx, recipeId, prepToolIds);
    }
    if (steps) {
      await tx.delete(recipeSteps).where(eq(recipeSteps.recipeId, recipeId));
      await insertSteps(tx, recipeId, steps);
    }
    return { status: 200 } as const;
  });

  if (outcome.status !== 200) {
    sendError(res, outcome.status, outcome.error);
    return;
  }

  const [recipe] = await loadRecipes(workspaceId, recipeId);
  if (!recipe) {
    sendError(res, 404, "Recipe not found");
    return;
  }
  res.json({ recipe });
});

// Steps and grind starting points cascade; its variants move up to its
// parent; brew logs keep their history with recipeId set to null.
recipesRouter.delete("/:recipeId", async (req: Request<RecipeParams>, res: Response) => {
  const { workspaceId, recipeId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId, WRITE_ROLES))) return;

  const found = await db.transaction(async (tx) => {
    const [recipe] = await tx
      .select({ parentRecipeId: recipes.parentRecipeId })
      .from(recipes)
      .where(and(eq(recipes.id, recipeId), eq(recipes.workspaceId, workspaceId)))
      .for("update");
    if (!recipe) return false;
    await tx.update(recipes).set({ parentRecipeId: recipe.parentRecipeId }).where(eq(recipes.parentRecipeId, recipeId));
    await tx.delete(recipes).where(eq(recipes.id, recipeId));
    return true;
  });
  if (!found) {
    sendError(res, 404, "Recipe not found");
    return;
  }
  res.status(204).end();
});
