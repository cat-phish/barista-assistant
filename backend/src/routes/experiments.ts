import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireMembership, WRITE_ROLES, type Role } from "../auth/membership.js";
import { archiveUpdate } from "../archive.js";
import { db } from "../db.js";
import { isDuplicateEntryError, parseBody, parseQuery, sendError } from "../http.js";
import { authedUserId, requireAuth } from "../middleware/requireAuth.js";
import { addUsageRoute, experimentTemplateUsage, experimentUsage } from "../usage.js";
import {
  beanProcesses,
  beans,
  brewers,
  brewLogs,
  experimentOptions,
  experiments,
  experimentTemplates,
  grinders,
  recipes,
  waterProfiles,
  type MethodKind,
} from "@barista/shared/schema";
import {
  BUILT_IN_TEMPLATES,
  EXPERIMENT_MODES,
  EXPERIMENT_STATUSES,
  EXPERIMENT_VARIABLES,
  experimentResults,
  OPTION_KEYS,
  optionsError,
  type BuiltInTemplate,
  type ExperimentMode,
  type ExperimentOption,
  type ExperimentStatus,
  type ExperimentVariable,
  type TemplateResult,
} from "@barista/shared/experiments";
import { decimalSchema, grindSettingSchema, optionalText, updateSchema } from "../validation.js";

// docs/api/experiments.md §6d: templates (what to test) and experiments (a
// person's run of one, on one bean and brewer). The brews are brew logs
// naming the experiment and option (brew-logs.md §6, experimentError).

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
interface WorkspaceParams {
  workspaceId: string;
}
interface TemplateParams extends WorkspaceParams {
  templateId: string;
}
interface ExperimentParams extends WorkspaceParams {
  experimentId: string;
}

const optionSchema = z
  .object({
    key: z.enum(OPTION_KEYS),
    label: z.string().trim().min(1).max(60),
    tempC: decimalSchema({ min: 0, max: 100, scale: 1 }).optional(),
    ratio: decimalSchema({ min: 0, max: 100, scale: 1, exclusiveMin: true, exclusiveMax: true }).optional(),
    grindSteps: z.number().int().min(-10).max(10).optional(),
    doseGrams: decimalSchema({ min: 0, max: 10000, scale: 1, exclusiveMin: true, exclusiveMax: true }).optional(),
    restDays: z.number().int().min(0).max(365).optional(),
    recipeId: z.uuid().optional(),
    waterProfileId: z.uuid().optional(),
  })
  .strict();
const optionsSchema = z.array(optionSchema).max(OPTION_KEYS.length);

// An option without the fields it leaves unset (rows hold nulls).
function cleanOption(o: Record<string, unknown>): ExperimentOption {
  return Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== null && v !== undefined && k !== "experimentId")) as unknown as ExperimentOption;
}

// ── Templates ────────────────────────────────────────────────────────────

const templateFields = {
  name: z.string().trim().min(1).max(100),
  variable: z.enum(EXPERIMENT_VARIABLES),
  options: optionsSchema,
  notes: optionalText(500),
};
const createTemplateSchema = z.object(templateFields).strict();
const updateTemplateSchema = updateSchema({ ...templateFields, archived: z.boolean() });

const templateSummary = {
  id: experimentTemplates.id,
  name: experimentTemplates.name,
  variable: experimentTemplates.variable,
  options: experimentTemplates.options,
  notes: experimentTemplates.notes,
  archivedAt: experimentTemplates.archivedAt,
  createdAt: experimentTemplates.createdAt,
};
export interface TemplateSummary {
  id: string;
  name: string;
  variable: ExperimentVariable;
  options: ExperimentOption[];
  notes: string | null;
  archivedAt: Date | null;
  createdAt: Date;
}

const TEMPLATE_DUPLICATE = "A template with that name already exists";
const templateInWorkspace = (p: TemplateParams) => and(eq(experimentTemplates.id, p.templateId), eq(experimentTemplates.workspaceId, p.workspaceId));

// Mounted at /api/workspaces/:workspaceId/experiment-templates
export const experimentTemplatesRouter = Router({ mergeParams: true });
experimentTemplatesRouter.use(requireAuth);
addUsageRoute(experimentTemplatesRouter, "templateId", "experimentTemplates", experimentTemplateUsage, "Template not found");

// The built-in templates and the workspace's own (active first).
experimentTemplatesRouter.get("/", async (req: Request<WorkspaceParams>, res: Response<{ builtIn: readonly BuiltInTemplate[]; templates: TemplateSummary[] }>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId))) return;
  const templates = await db
    .select(templateSummary)
    .from(experimentTemplates)
    .where(eq(experimentTemplates.workspaceId, workspaceId))
    .orderBy(sql`${experimentTemplates.archivedAt} IS NOT NULL`, asc(experimentTemplates.name));
  res.json({ builtIn: BUILT_IN_TEMPLATES, templates });
});

experimentTemplatesRouter.post("/", async (req: Request<WorkspaceParams>, res: Response<{ template: TemplateSummary }>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId, WRITE_ROLES))) return;
  const body = parseBody(createTemplateSchema, req, res);
  if (!body) return;
  const wrong = optionsError(body.variable, body.options, false);
  if (wrong) {
    sendError(res, 400, wrong);
    return;
  }
  const id = randomUUID();
  try {
    await db.insert(experimentTemplates).values({ id, workspaceId, ...body, notes: body.notes ?? null });
  } catch (err) {
    if (isDuplicateEntryError(err)) {
      sendError(res, 409, TEMPLATE_DUPLICATE);
      return;
    }
    throw err;
  }
  const [template] = await db.select(templateSummary).from(experimentTemplates).where(eq(experimentTemplates.id, id));
  if (!template) throw new Error(`Template ${id} missing after insert`);
  res.status(201).json({ template });
});

experimentTemplatesRouter.patch("/:templateId", async (req: Request<TemplateParams>, res: Response<{ template: TemplateSummary }>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId, WRITE_ROLES))) return;
  const body = parseBody(updateTemplateSchema, req, res);
  if (!body) return;
  const { archived, ...fields } = body;
  let outcome: "not_found" | "updated" | string;
  try {
    outcome = await db.transaction(async (tx) => {
      const [existing] = await tx.select({ variable: experimentTemplates.variable, options: experimentTemplates.options }).from(experimentTemplates).where(templateInWorkspace(req.params)).for("update");
      if (!existing) return "not_found";
      // The variable and options are checked together, as they'd be saved.
      if (fields.variable !== undefined || fields.options !== undefined) {
        const wrong = optionsError(fields.variable ?? existing.variable, fields.options ?? existing.options, false);
        if (wrong) return wrong;
      }
      await tx
        .update(experimentTemplates)
        .set({ ...fields, ...archiveUpdate(experimentTemplates.archivedAt, archived) })
        .where(templateInWorkspace(req.params));
      return "updated";
    });
  } catch (err) {
    if (isDuplicateEntryError(err)) {
      sendError(res, 409, TEMPLATE_DUPLICATE);
      return;
    }
    throw err;
  }
  if (outcome === "not_found") {
    sendError(res, 404, "Template not found");
    return;
  }
  if (outcome !== "updated") {
    sendError(res, 400, outcome);
    return;
  }
  const [template] = await db.select(templateSummary).from(experimentTemplates).where(templateInWorkspace(req.params));
  if (!template) throw new Error("Template missing after update");
  res.json({ template });
});

// Its runs stay, with their own copy of the options (templateId cleared).
experimentTemplatesRouter.delete("/:templateId", async (req: Request<TemplateParams>, res: Response) => {
  if (!(await requireMembership(res, authedUserId(req), req.params.workspaceId, WRITE_ROLES))) return;
  const [result] = await db.delete(experimentTemplates).where(templateInWorkspace(req.params));
  if (result.affectedRows === 0) {
    sendError(res, 404, "Template not found");
    return;
  }
  res.status(204).end();
});

// ── Experiments ──────────────────────────────────────────────────────────

const createExperimentSchema = z
  .object({
    // Which template it runs: a built-in's key or the workspace's own.
    templateKey: z.string().max(40).optional(),
    templateId: z.uuid().optional(),
    variationOfId: z.uuid().optional(), // or a variation of an earlier run
    name: z.string().trim().min(1).max(100).optional(), // default: the template's
    // The run's options: the template's, as tweaked, with recipes and water named.
    options: optionsSchema,
    beanId: z.uuid(),
    brewerId: z.uuid().optional(), // default: the base recipe's
    recipeId: z.uuid().nullable().optional(),
    mode: z.enum(EXPERIMENT_MODES),
    blind: z.boolean().default(false),
    // The baseline every cup holds steady (§6d), as brew logs take them.
    grinderId: z.uuid().nullable().optional(),
    baseline: z
      .object({
        tempC: decimalSchema({ min: 0, max: 100, scale: 1 }).nullable().optional(),
        ratio: decimalSchema({ min: 0, max: 100, scale: 1, exclusiveMin: true, exclusiveMax: true }).nullable().optional(),
        doseGrams: decimalSchema({ min: 0, max: 10000, scale: 1, exclusiveMin: true, exclusiveMax: true }).nullable().optional(),
        grindSetting: grindSettingSchema.nullable().optional(),
        waterProfileId: z.uuid().nullable().optional(),
      })
      .strict()
      .default({}),
  })
  .strict();
const updateExperimentSchema = updateSchema({
  status: z.enum(EXPERIMENT_STATUSES),
  preferredOption: z.enum(OPTION_KEYS).nullable(),
  note: optionalText(5000),
  blind: z.boolean(),
});
const resultsQuerySchema = z.object({ mine: z.enum(["0", "1"]).optional() }).strict();
const listQuerySchema = z.object({ mine: z.enum(["0", "1"]).optional(), status: z.enum(EXPERIMENT_STATUSES).optional() }).strict();

export interface ExperimentSummary {
  id: string;
  userId: string | null;
  templateKey: string | null;
  templateId: string | null;
  name: string;
  variable: ExperimentVariable;
  mode: ExperimentMode;
  blind: boolean;
  status: ExperimentStatus;
  preferredOption: string | null;
  note: string | null;
  concludedAt: Date | null;
  createdAt: Date;
  bean: { id: string; roasterName: string; beanName: string; roastDate: Date | null } | null;
  brewer: { id: string; name: string; kind: MethodKind } | null;
  recipe: { id: string; name: string } | null;
  grinder: { id: string; name: string } | null;
  // What every cup holds steady; null = not recorded (or the varied field).
  baseline: { tempC: number | null; ratio: number | null; doseGrams: number | null; grindSetting: number | null; waterProfile: { id: string; name: string } | null };
  variationOf: { id: string; name: string } | null; // the run it varies, while it exists
  options: ExperimentOption[];
  brewCount: number;
}
// A brew of the experiment, for comparing options (§6d).
export interface ExperimentBrew {
  id: string;
  timestamp: Date;
  userId: string | null;
  experimentOption: string | null;
  experimentCountsAsBrew: boolean;
  rating: number | null;
  sweetness: number | null;
  acidity: number | null;
  body: number | null;
  bitterness: number | null;
  clarity: number | null;
  tastingNotes: string | null;
  actualDoseGrams: number;
  actualWaterGrams: number | null;
  actualYieldGrams: number | null;
  actualTempC: number | null;
  actualTimeSec: number;
  actualGrindSetting: number | null;
  grindRpm: number | null;
  grinderId: string | null;
  waterProfileId: string | null;
  recipeId: string | null;
  tdsPercent: number | null;
}

const experimentInWorkspace = (p: ExperimentParams) => and(eq(experiments.id, p.experimentId), eq(experiments.workspaceId, p.workspaceId));

const source = alias(experiments, "variation_source"); // the run a variation varies

async function loadExperiments(where: SQL | undefined): Promise<ExperimentSummary[]> {
  const rows = await db
    .select({
      id: experiments.id,
      userId: experiments.userId,
      templateKey: experiments.templateKey,
      templateId: experiments.templateId,
      name: experiments.name,
      variable: experiments.variable,
      mode: experiments.mode,
      blind: experiments.blind,
      status: experiments.status,
      preferredOption: experiments.preferredOption,
      note: experiments.note,
      concludedAt: experiments.concludedAt,
      createdAt: experiments.createdAt,
      beanId: beans.id,
      roasterName: beans.roasterName,
      beanName: beans.beanName,
      brewerId: brewers.id,
      brewerName: brewers.name,
      brewerKind: brewers.kind,
      recipeId: recipes.id,
      recipeName: recipes.name,
      roastDate: beans.roastDate,
      grinderId: grinders.id,
      grinderName: grinders.name,
      baseTempC: experiments.baseTempC,
      baseRatio: experiments.baseRatio,
      baseDoseGrams: experiments.baseDoseGrams,
      baseGrindSetting: experiments.baseGrindSetting,
      waterId: waterProfiles.id,
      waterName: waterProfiles.name,
      sourceId: source.id,
      sourceName: source.name,
    })
    .from(experiments)
    .leftJoin(beans, eq(beans.id, experiments.beanId))
    .leftJoin(brewers, eq(brewers.id, experiments.brewerId))
    .leftJoin(recipes, eq(recipes.id, experiments.recipeId))
    .leftJoin(grinders, eq(grinders.id, experiments.grinderId))
    .leftJoin(waterProfiles, eq(waterProfiles.id, experiments.baseWaterProfileId))
    .leftJoin(source, eq(source.id, experiments.variationOfId))
    .where(where)
    .orderBy(desc(experiments.createdAt));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [optionRows, counts] = await Promise.all([
    db.select().from(experimentOptions).where(inArray(experimentOptions.experimentId, ids)).orderBy(asc(experimentOptions.key)),
    db.select({ id: brewLogs.experimentId, n: count() }).from(brewLogs).where(inArray(brewLogs.experimentId, ids)).groupBy(brewLogs.experimentId),
  ]);
  const optionsOf = new Map<string, ExperimentOption[]>();
  for (const o of optionRows) optionsOf.set(o.experimentId, [...(optionsOf.get(o.experimentId) ?? []), cleanOption(o)]);
  const countOf = new Map(counts.map((c) => [c.id, Number(c.n)]));
  return rows.map(({ beanId, roasterName, beanName, roastDate, brewerId, brewerName, brewerKind, recipeId, recipeName, grinderId, grinderName, baseTempC, baseRatio, baseDoseGrams, baseGrindSetting, waterId, waterName, sourceId, sourceName, ...r }) => ({
    ...r,
    bean: beanId && roasterName !== null && beanName !== null ? { id: beanId, roasterName, beanName, roastDate } : null,
    grinder: grinderId && grinderName !== null ? { id: grinderId, name: grinderName } : null,
    baseline: { tempC: baseTempC, ratio: baseRatio, doseGrams: baseDoseGrams, grindSetting: baseGrindSetting, waterProfile: waterId && waterName !== null ? { id: waterId, name: waterName } : null },
    variationOf: sourceId && sourceName !== null ? { id: sourceId, name: sourceName } : null,
    brewer: brewerId && brewerName !== null && brewerKind !== null ? { id: brewerId, name: brewerName, kind: brewerKind } : null,
    recipe: recipeId && recipeName !== null ? { id: recipeId, name: recipeName } : null,
    options: optionsOf.get(r.id) ?? [],
    brewCount: countOf.get(r.id) ?? 0,
  }));
}

// Like a brew: the owner, or the barista whose experiment it is.
function canModify(role: Role, callerId: string, userId: string | null): boolean {
  return role === "owner" || (role === "barista" && userId !== null && callerId === userId);
}

// Every reference a new run makes is in the workspace. Returns the brewer
// (the base recipe's when none is sent) or an error.
async function runReferences(tx: Tx, workspaceId: string, body: z.infer<typeof createExperimentSchema>): Promise<{ brewerId: string | null } | string> {
  const [bean] = await tx.select({ id: beans.id }).from(beans).where(and(eq(beans.id, body.beanId), eq(beans.workspaceId, workspaceId)));
  if (!bean) return "beanId: not a bean in this workspace";
  let brewerId = body.brewerId ?? null;
  if (body.recipeId) {
    const [recipe] = await tx.select({ brewerId: recipes.brewerId }).from(recipes).where(and(eq(recipes.id, body.recipeId), eq(recipes.workspaceId, workspaceId)));
    if (!recipe) return "recipeId: not a recipe in this workspace";
    if (brewerId && brewerId !== recipe.brewerId) return "brewerId: not the base recipe's brewer";
    brewerId = recipe.brewerId;
  }
  if (brewerId) {
    const [brewer] = await tx.select({ id: brewers.id }).from(brewers).where(and(eq(brewers.id, brewerId), eq(brewers.workspaceId, workspaceId)));
    if (!brewer) return "brewerId: not a brewer in this workspace";
  }
  const recipeIds = [...new Set(body.options.flatMap((o) => (o.recipeId ? [o.recipeId] : [])))];
  if (recipeIds.length > 0) {
    const found = await tx.select({ id: recipes.id }).from(recipes).where(and(inArray(recipes.id, recipeIds), eq(recipes.workspaceId, workspaceId)));
    if (found.length !== recipeIds.length) return "options: recipeId not a recipe in this workspace";
  }
  const waterIds = [...new Set(body.options.flatMap((o) => (o.waterProfileId ? [o.waterProfileId] : [])))];
  if (waterIds.length > 0) {
    const found = await tx.select({ id: waterProfiles.id }).from(waterProfiles).where(and(inArray(waterProfiles.id, waterIds), eq(waterProfiles.workspaceId, workspaceId)));
    if (found.length !== waterIds.length) return "options: waterProfileId not a water profile in this workspace";
  }
  if (body.grinderId) {
    const [grinder] = await tx.select({ id: grinders.id }).from(grinders).where(and(eq(grinders.id, body.grinderId), eq(grinders.workspaceId, workspaceId)));
    if (!grinder) return "grinderId: not a grinder in this workspace";
  }
  if (body.baseline.waterProfileId) {
    const [water] = await tx.select({ id: waterProfiles.id }).from(waterProfiles).where(and(eq(waterProfiles.id, body.baseline.waterProfileId), eq(waterProfiles.workspaceId, workspaceId)));
    if (!water) return "baseline.waterProfileId: not a water profile in this workspace";
  }
  return { brewerId };
}

// The baseline as stored: a field the options vary is dropped (the option
// sets it), except the base grind that grind steps move from. Grind steps
// need a grinder and a base grind.
function baselineColumns(body: z.infer<typeof createExperimentSchema>): Partial<typeof experiments.$inferInsert> | string {
  const varies = (field: keyof ExperimentOption) => body.options.some((o) => o[field] !== undefined);
  const b = body.baseline;
  if (varies("grindSteps") && (!body.grinderId || b.grindSetting == null)) return "grinderId and baseline.grindSetting: needed to step the grind";
  return {
    grinderId: body.grinderId ?? null,
    baseTempC: varies("tempC") ? null : (b.tempC ?? null),
    baseRatio: varies("ratio") ? null : (b.ratio ?? null),
    baseDoseGrams: varies("doseGrams") ? null : (b.doseGrams ?? null),
    baseGrindSetting: b.grindSetting ?? null,
    baseWaterProfileId: varies("waterProfileId") ? null : (b.waterProfileId ?? null),
  };
}

// Mounted at /api/workspaces/:workspaceId/experiments
export const experimentsRouter = Router({ mergeParams: true });
experimentsRouter.use(requireAuth);
addUsageRoute(experimentsRouter, "experimentId", "experiments", experimentUsage, "Experiment not found");

// Everyone's, newest first; mine=1 only the caller's.
experimentsRouter.get("/", async (req: Request<WorkspaceParams>, res: Response<{ experiments: ExperimentSummary[] }>) => {
  const { workspaceId } = req.params;
  const userId = authedUserId(req);
  if (!(await requireMembership(res, userId, workspaceId))) return;
  const query = parseQuery(listQuerySchema, req, res);
  if (!query) return;
  const where = and(
    eq(experiments.workspaceId, workspaceId),
    query.mine === "1" ? eq(experiments.userId, userId) : undefined,
    query.status ? eq(experiments.status, query.status) : undefined,
  );
  res.json({ experiments: await loadExperiments(where) });
});

// Results across finished runs, per template (docs/api/experiments.md
// "Results"); mine=1 only the caller's runs.
experimentsRouter.get("/results", async (req: Request<WorkspaceParams>, res: Response<{ results: TemplateResult[] }>) => {
  const { workspaceId } = req.params;
  const userId = authedUserId(req);
  if (!(await requireMembership(res, userId, workspaceId))) return;
  const query = parseQuery(resultsQuerySchema, req, res);
  if (!query) return;
  const runs = await db
    .select({
      id: experiments.id,
      templateKey: experiments.templateKey,
      templateId: experiments.templateId,
      name: experiments.name,
      variable: experiments.variable,
      preferredOption: experiments.preferredOption,
      roastLevel: beans.roastLevel,
      process: beanProcesses.name,
      brewerKind: brewers.kind,
    })
    .from(experiments)
    .leftJoin(beans, eq(beans.id, experiments.beanId))
    .leftJoin(beanProcesses, eq(beanProcesses.id, beans.processId))
    .leftJoin(brewers, eq(brewers.id, experiments.brewerId))
    .where(and(eq(experiments.workspaceId, workspaceId), eq(experiments.status, "concluded"), query.mine === "1" ? eq(experiments.userId, userId) : undefined))
    .orderBy(desc(experiments.concludedAt));
  if (runs.length === 0) {
    res.json({ results: [] });
    return;
  }
  const ids = runs.map((r) => r.id);
  const [optionRows, cupRows] = await Promise.all([
    db.select().from(experimentOptions).where(inArray(experimentOptions.experimentId, ids)).orderBy(asc(experimentOptions.key)),
    db
      .select({
        experimentId: brewLogs.experimentId,
        option: brewLogs.experimentOption,
        rating: brewLogs.rating,
        sweetness: brewLogs.sweetness,
        acidity: brewLogs.acidity,
        body: brewLogs.body,
        bitterness: brewLogs.bitterness,
        clarity: brewLogs.clarity,
      })
      .from(brewLogs)
      .where(inArray(brewLogs.experimentId, ids)),
  ]);
  res.json({
    results: experimentResults(
      runs.map((r) => ({
        ...r,
        options: optionRows.filter((o) => o.experimentId === r.id).map(cleanOption),
        cups: cupRows.filter((c) => c.experimentId === r.id),
      })),
    ),
  });
});

// One experiment with its brews, oldest first.
experimentsRouter.get("/:experimentId", async (req: Request<ExperimentParams>, res: Response<{ experiment: ExperimentSummary; brews: ExperimentBrew[] }>) => {
  if (!(await requireMembership(res, authedUserId(req), req.params.workspaceId))) return;
  const [experiment] = await loadExperiments(experimentInWorkspace(req.params));
  if (!experiment) {
    sendError(res, 404, "Experiment not found");
    return;
  }
  const brews = await db
    .select({
      id: brewLogs.id,
      timestamp: brewLogs.timestamp,
      userId: brewLogs.userId,
      experimentOption: brewLogs.experimentOption,
      experimentCountsAsBrew: brewLogs.experimentCountsAsBrew,
      rating: brewLogs.rating,
      sweetness: brewLogs.sweetness,
      acidity: brewLogs.acidity,
      body: brewLogs.body,
      bitterness: brewLogs.bitterness,
      clarity: brewLogs.clarity,
      tastingNotes: brewLogs.tastingNotes,
      actualDoseGrams: brewLogs.actualDoseGrams,
      actualWaterGrams: brewLogs.actualWaterGrams,
      actualYieldGrams: brewLogs.actualYieldGrams,
      actualTempC: brewLogs.actualTempC,
      actualTimeSec: brewLogs.actualTimeSec,
      actualGrindSetting: brewLogs.actualGrindSetting,
      grindRpm: brewLogs.grindRpm,
      grinderId: brewLogs.grinderId,
      waterProfileId: brewLogs.waterProfileId,
      recipeId: brewLogs.recipeId,
      tdsPercent: brewLogs.tdsPercent,
    })
    .from(brewLogs)
    .where(and(eq(brewLogs.experimentId, experiment.id), eq(brewLogs.workspaceId, req.params.workspaceId)))
    .orderBy(asc(brewLogs.timestamp));
  res.json({ experiment, brews });
});

experimentsRouter.post("/", async (req: Request<WorkspaceParams>, res: Response<{ experiment: ExperimentSummary }>) => {
  const { workspaceId } = req.params;
  const userId = authedUserId(req);
  if (!(await requireMembership(res, userId, workspaceId, WRITE_ROLES))) return;
  const body = parseBody(createExperimentSchema, req, res);
  if (!body) return;

  const id = randomUUID();
  const error = await db.transaction(async (tx): Promise<string | null> => {
    // The template: exactly one of a built-in key, the workspace's own, or
    // an earlier run to vary (its template, variable and modes).
    if ([body.templateKey, body.templateId, body.variationOfId].filter((x) => x !== undefined).length !== 1) return "send one of templateKey, templateId or variationOfId";
    let template: { name: string; variable: ExperimentVariable; modes: readonly ExperimentMode[] };
    let templateKey = body.templateKey ?? null;
    let templateId = body.templateId ?? null;
    if (body.variationOfId !== undefined) {
      const [from] = await tx
        .select({ name: experiments.name, variable: experiments.variable, templateKey: experiments.templateKey, templateId: experiments.templateId })
        .from(experiments)
        .where(and(eq(experiments.id, body.variationOfId), eq(experiments.workspaceId, workspaceId)));
      if (!from) return "variationOfId: not an experiment in this workspace";
      const builtIn = BUILT_IN_TEMPLATES.find((t) => t.key === from.templateKey);
      template = { name: `${from.name}, variation`.slice(0, 100), variable: from.variable, modes: builtIn?.modes ?? EXPERIMENT_MODES };
      templateKey = from.templateKey;
      templateId = from.templateId;
    } else if (body.templateKey !== undefined) {
      const builtIn = BUILT_IN_TEMPLATES.find((t) => t.key === body.templateKey);
      if (!builtIn) return "templateKey: not a built-in template";
      template = builtIn;
    } else {
      const [own] = await tx
        .select({ name: experimentTemplates.name, variable: experimentTemplates.variable })
        .from(experimentTemplates)
        .where(and(eq(experimentTemplates.id, body.templateId ?? ""), eq(experimentTemplates.workspaceId, workspaceId)));
      if (!own) return "templateId: not a template in this workspace";
      template = { ...own, modes: EXPERIMENT_MODES };
    }
    if (!template.modes.includes(body.mode)) return `mode: this template is ${template.modes.join(" or ")} only`;
    if (body.blind && body.mode !== "sideBySide") return "blind: only side by side";
    const wrongOptions = optionsError(template.variable, body.options, true);
    if (wrongOptions) return wrongOptions;
    const refs = await runReferences(tx, workspaceId, body);
    if (typeof refs === "string") return refs;
    const baseline = baselineColumns(body);
    if (typeof baseline === "string") return baseline;
    await tx.insert(experiments).values({
      id,
      workspaceId,
      userId,
      templateKey,
      templateId,
      variationOfId: body.variationOfId ?? null,
      name: body.name ?? template.name,
      variable: template.variable,
      beanId: body.beanId,
      brewerId: refs.brewerId,
      recipeId: body.recipeId ?? null,
      mode: body.mode,
      blind: body.blind,
      ...baseline,
    });
    await tx.insert(experimentOptions).values(body.options.map((o) => ({ experimentId: id, ...o })));
    return null;
  });
  if (error) {
    sendError(res, 400, error);
    return;
  }
  const [experiment] = await loadExperiments(eq(experiments.id, id));
  if (!experiment) throw new Error(`Experiment ${id} missing after insert`);
  res.status(201).json({ experiment });
});

// Conclude (with the preferred option, or none), abandon, reopen, or note.
experimentsRouter.patch("/:experimentId", async (req: Request<ExperimentParams>, res: Response<{ experiment: ExperimentSummary }>) => {
  const { workspaceId } = req.params;
  const callerId = authedUserId(req);
  const role = await requireMembership(res, callerId, workspaceId, WRITE_ROLES);
  if (!role) return;
  const body = parseBody(updateExperimentSchema, req, res);
  if (!body) return;
  const outcome = await db.transaction(async (tx) => {
    const [existing] = await tx.select({ userId: experiments.userId, mode: experiments.mode, status: experiments.status }).from(experiments).where(experimentInWorkspace(req.params)).for("update");
    if (!existing) return { status: 404, error: "Experiment not found" } as const;
    if (!canModify(role, callerId, existing.userId)) return { status: 403, error: "Only its owner can change this experiment" } as const;
    if (body.blind && existing.mode !== "sideBySide") return { status: 400, error: "blind: only side by side" } as const;
    if (body.preferredOption) {
      const [option] = await tx.select({ key: experimentOptions.key }).from(experimentOptions).where(and(eq(experimentOptions.experimentId, req.params.experimentId), eq(experimentOptions.key, body.preferredOption)));
      if (!option) return { status: 400, error: "preferredOption: not one of its options" } as const;
    }
    const concluding = body.status === "concluded" && existing.status !== "concluded";
    const leaving = body.status !== undefined && body.status !== "concluded";
    await tx
      .update(experiments)
      .set({
        ...body,
        ...(concluding ? { concludedAt: new Date() } : {}),
        ...(leaving ? { concludedAt: null } : {}),
      })
      .where(experimentInWorkspace(req.params));
    return null;
  });
  if (outcome) {
    sendError(res, outcome.status, outcome.error);
    return;
  }
  const [experiment] = await loadExperiments(experimentInWorkspace(req.params));
  if (!experiment) throw new Error("Experiment missing after update");
  res.json({ experiment });
});

// Its brews stay, no longer part of it (both columns cleared: the foreign
// key alone would leave the option behind).
experimentsRouter.delete("/:experimentId", async (req: Request<ExperimentParams>, res: Response) => {
  const { workspaceId } = req.params;
  const callerId = authedUserId(req);
  const role = await requireMembership(res, callerId, workspaceId, WRITE_ROLES);
  if (!role) return;
  const outcome = await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: experiments.id, userId: experiments.userId }).from(experiments).where(experimentInWorkspace(req.params)).for("update");
    if (!existing) return 404;
    if (!canModify(role, callerId, existing.userId)) return 403;
    // The cups stay experiment cups (experimentOption kept), so they stay out of
    // the normal brews unless ticked to count (§6d); the FK clears experimentId.
    await tx.delete(experiments).where(eq(experiments.id, existing.id));
    return 204;
  });
  if (outcome === 404) sendError(res, 404, "Experiment not found");
  else if (outcome === 403) sendError(res, 403, "Only its owner can delete this experiment");
  else res.status(204).end();
});

// For brew logs (docs/api/brew-logs.md §6): experimentId and
// experimentOption both or neither, an experiment of this workspace whose
// person brewed the log, and one of its options. Only checked when sent.
export async function experimentError(
  tx: Tx,
  workspaceId: string,
  logUserId: string | null,
  body: { experimentId?: string | null; experimentOption?: string | null },
): Promise<string | null> {
  const hasId = "experimentId" in body;
  if (hasId !== "experimentOption" in body) return "send experimentId and experimentOption together";
  if (!hasId) return null;
  const id = body.experimentId ?? null;
  const option = body.experimentOption ?? null;
  if ((id === null) !== (option === null)) return "send both experimentId and experimentOption, or neither";
  if (id === null || option === null) return null;
  const [found] = await tx
    .select({ userId: experiments.userId })
    .from(experiments)
    .where(and(eq(experiments.id, id), eq(experiments.workspaceId, workspaceId)))
    .for("update");
  if (!found) return "experimentId: not an experiment in this workspace";
  if (found.userId !== logUserId) return "experimentId: someone else's experiment";
  const [hasOption] = await tx.select({ key: experimentOptions.key }).from(experimentOptions).where(and(eq(experimentOptions.experimentId, id), eq(experimentOptions.key, option)));
  if (!hasOption) return "experimentOption: not one of its options";
  return null;
}
