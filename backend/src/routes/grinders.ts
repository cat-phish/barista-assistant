import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireMembership, WRITE_ROLES } from "../auth/membership.js";
import { db } from "../db.js";
import { isDuplicateEntryError, parseBody, parseQuery, sendError } from "../http.js";
import { authedUserId, requireAuth } from "../middleware/requireAuth.js";
import { addUsageRoute, grinderUsage } from "../usage.js";
import { BURR_TYPES, brewLogs, GRINDER_ADJUSTMENTS, GRINDER_POWER, grinders, type Grinder, type GrinderTypicalSetting } from "@barista/shared/schema";
import { decimalSchema, grindSettingSchema, optionalText, updateSchema } from "../validation.js";
import { emptyAsNull, startingPointsSchema, typicalSettingsSchema, unavailableMethodsSchema } from "../grinderStart.js";
import { countsAsBrew } from "@barista/shared/statsRows";
import { dialError, hasTurns, PLAIN_DIAL, type Dial } from "@barista/shared/grindDial";
import { learnedOffset, type LearnedOffset } from "@barista/shared/calibrationOffset";
import { usualMoves, type UsualMove } from "@barista/shared/usualMoves";
import { choiceError, choiceFields, convertSettings, previewDial, type DialPreview } from "../dialConvert.js";
import { recalibrate, recalibrateSchema, shiftError, type Recalibration } from "../recalibrate.js";
import { LEARNED, nextOffset, offsetError, offsetFields } from "../grinderOffset.js";
import { changesSettings, dialColumns, dialFields, hasGrindHistory, nextDial, settingError } from "../grindDial.js";

// docs/api/grinders.md §3b
export type GrinderSummary = Omit<Grinder, "workspaceId">;

export interface LastSettingResponse {
  lastSetting: { grindSetting: number; grindRpm: number | null; timestamp: Date; brewLogId: string } | null;
}

interface WorkspaceParams {
  workspaceId: string;
}
interface GrinderParams extends WorkspaceParams {
  grinderId: string;
}

const rpmSchema = z.number().int().min(50).max(5000).nullable().optional();
const settingSchema = grindSettingSchema.nullable().optional();
const grinderFields = {
  name: z.string().trim().min(1).max(100),
  notes: optionalText(255),
  adjustment: z.enum(GRINDER_ADJUSTMENTS).nullable().optional(),
  ...dialFields,
  settingMin: settingSchema,
  settingMax: settingSchema,
  stepSize: decimalSchema({ min: 0, max: 1000, scale: 2, exclusiveMin: true, exclusiveMax: true }).nullable().optional(),
  usualAdjustment: decimalSchema({ min: 0, max: 10000, scale: 2, exclusiveMin: true, exclusiveMax: true }).nullable().optional(),
  burrType: z.enum(BURR_TYPES).nullable().optional(),
  burrSizeMm: z.number().int().min(10).max(200).nullable().optional(),
  power: z.enum(GRINDER_POWER).nullable().optional(),
  variableSpeed: z.boolean().optional(),
  rpmMin: rpmSchema,
  rpmMax: rpmSchema,
  startingSetting: settingSchema,
  startingPoints: startingPointsSchema.nullable().optional(),
  typicalSettings: typicalSettingsSchema.nullable().optional(),
  ...offsetFields,
  unavailableMethods: unavailableMethodsSchema.nullable().optional(),
};

type GrinderBody = { [K in keyof typeof grinderFields]?: z.infer<(typeof grinderFields)[K]> };
type RangeBody = { settingMin?: number | null; settingMax?: number | null; rpmMin?: number | null; rpmMax?: number | null; variableSpeed?: boolean; typicalSettings?: GrinderTypicalSetting[] | null };

// A range is a pair: both ends (min < max), or null on either clears both.
function pairIssue(min: number | null | undefined, max: number | null | undefined, keys: [string, string], ctx: z.RefinementCtx): void {
  if (min === undefined && max === undefined) return;
  if (min === null || max === null) return;
  if (min === undefined || max === undefined) {
    ctx.addIssue({ code: "custom", path: [min === undefined ? keys[0] : keys[1]], message: "send both ends of the range" });
  } else if (min >= max) {
    ctx.addIssue({ code: "custom", path: [keys[1]], message: `must be greater than ${keys[0]}` });
  }
}
function rangeIssue(body: RangeBody, ctx: z.RefinementCtx): void {
  pairIssue(body.settingMin, body.settingMax, ["settingMin", "settingMax"], ctx);
  pairIssue(body.rpmMin, body.rpmMax, ["rpmMin", "rpmMax"], ctx);
  body.typicalSettings?.forEach((t, i) => {
    if (t.from >= t.to) ctx.addIssue({ code: "custom", path: ["typicalSettings", i, "to"], message: "must be greater than from" });
  });
  if (body.variableSpeed === false && (body.rpmMin ?? null) !== null) {
    ctx.addIssue({ code: "custom", path: ["rpmMin"], message: "an RPM range is only for a variable-speed grinder" });
  }
}
// Clearing either end clears both; a grinder that isn't variable speed has no RPM range.
// Empty starting-point, typical-setting and method lists are stored as null.
function clearRangeTogether<T extends RangeBody & Pick<GrinderBody, "startingPoints" | "unavailableMethods">>(body: T): T {
  const out = { ...body, startingPoints: emptyAsNull(body.startingPoints), typicalSettings: emptyAsNull(body.typicalSettings), unavailableMethods: emptyAsNull(body.unavailableMethods) };
  if (out.settingMin === null || out.settingMax === null) Object.assign(out, { settingMin: null, settingMax: null });
  if (out.rpmMin === null || out.rpmMax === null || out.variableSpeed === false) Object.assign(out, { rpmMin: null, rpmMax: null });
  return out;
}

// The dial's own fields, then the settings sent with it (GRIND-DIAL-6).
function dialIssue(dial: Dial, body: GrinderBody): string | null {
  const wrong = dialError(dial);
  if (wrong) return wrong;
  const settings: Array<[string, number | null | undefined]> = [
    ["settingMin", body.settingMin],
    ["settingMax", body.settingMax],
    ["startingSetting", body.startingSetting],
    ...(body.startingPoints ?? []).map((p, i): [string, number] => [`startingPoints.${i}.setting`, p.setting]),
    ...(body.typicalSettings ?? []).flatMap((t, i): Array<[string, number]> => [[`typicalSettings.${i}.from`, t.from], [`typicalSettings.${i}.to`, t.to]]),
  ];
  for (const [key, setting] of settings) {
    const error = settingError(dial, setting);
    if (error) return `${key}: ${error}`;
  }
  return null;
}

const createSchema = z
  .object(grinderFields)
  .superRefine(rangeIssue)
  .refine((b) => (b.rpmMin ?? null) === null || b.variableSpeed === true, { path: ["rpmMin"], message: "an RPM range is only for a variable-speed grinder" })
  .transform(clearRangeTogether);
const updateGrinderSchema = updateSchema({ ...grinderFields, archived: z.boolean(), ...choiceFields }).superRefine(rangeIssue).transform(clearRangeTogether);
// The settings changed in the same edit come along, as they do in the PATCH.
const { settingMin, settingMax, startingSetting, startingPoints, typicalSettings } = grinderFields;
const previewSchema = z.object({ ...dialFields, ...choiceFields, settingMin, settingMax, startingSetting, startingPoints, typicalSettings }).strict().superRefine(rangeIssue).transform(clearRangeTogether);
// Every field is required, so a forgotten one can't archive the old entry or lose the burrs.
const newBurrsSchema = z
  .object({ name: grinderFields.name, burrType: grinderFields.burrType.unwrap(), burrSizeMm: grinderFields.burrSizeMm.unwrap(), archiveOld: z.boolean() })
  .strict();
const lastSettingQuery = z.object({ recipeId: z.uuid() });

const summary = {
  id: grinders.id,
  name: grinders.name,
  notes: grinders.notes,
  adjustment: grinders.adjustment,
  ...dialColumns,
  settingMin: grinders.settingMin,
  settingMax: grinders.settingMax,
  stepSize: grinders.stepSize,
  usualAdjustment: grinders.usualAdjustment,
  burrType: grinders.burrType,
  burrSizeMm: grinders.burrSizeMm,
  power: grinders.power,
  variableSpeed: grinders.variableSpeed,
  rpmMin: grinders.rpmMin,
  rpmMax: grinders.rpmMax,
  startingSetting: grinders.startingSetting,
  startingPoints: grinders.startingPoints,
  typicalSettings: grinders.typicalSettings,
  offsetMode: grinders.offsetMode,
  offsetValue: grinders.offsetValue,
  unavailableMethods: grinders.unavailableMethods,
  archivedAt: grinders.archivedAt,
  createdAt: grinders.createdAt,
};

// Keeps the original archive date if it's already archived.
const archiveNow = sql`COALESCE(${grinders.archivedAt}, NOW())`;

function inWorkspace(p: GrinderParams) {
  return and(eq(grinders.id, p.grinderId), eq(grinders.workspaceId, p.workspaceId));
}

// Mounted at /api/workspaces/:workspaceId/grinders
export const grindersRouter = Router({ mergeParams: true });
grindersRouter.use(requireAuth);
addUsageRoute(grindersRouter, "grinderId", "grinders", grinderUsage, "Grinder not found");

grindersRouter.get("/", async (req: Request<WorkspaceParams>, res: Response<{ grinders: GrinderSummary[] }>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId))) return;
  const rows = await db
    .select(summary)
    .from(grinders)
    .where(eq(grinders.workspaceId, workspaceId))
    // Active first, then archived; each by name.
    .orderBy(sql`${grinders.archivedAt} IS NOT NULL`, asc(grinders.name));
  res.json({ grinders: rows });
});

grindersRouter.post("/", async (req: Request<WorkspaceParams>, res: Response<{ grinder: GrinderSummary }>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId, WRITE_ROLES))) return;
  const body = parseBody(createSchema, req, res);
  if (!body) return;
  const dial = nextDial(PLAIN_DIAL, body);
  const offset = nextOffset({ ...PLAIN_DIAL, ...LEARNED }, dial, body);
  const wrong = dialIssue(dial, body) ?? offsetError(dial, offset);
  if (wrong) {
    sendError(res, 400, wrong);
    return;
  }
  const id = randomUUID();
  try {
    await db.insert(grinders).values({ id, workspaceId, ...body, ...dial, ...offset });
  } catch (err) {
    if (isDuplicateEntryError(err)) {
      sendError(res, 409, "A grinder with that name already exists");
      return;
    }
    throw err;
  }
  const [grinder] = await db.select(summary).from(grinders).where(eq(grinders.id, id));
  if (!grinder) throw new Error(`Grinder ${id} missing after insert`);
  res.status(201).json({ grinder });
});

grindersRouter.patch("/:grinderId", async (req: Request<GrinderParams>, res: Response<{ grinder: GrinderSummary }>) => {
  const userId = authedUserId(req);
  const role = await requireMembership(res, userId, req.params.workspaceId, WRITE_ROLES);
  if (!role) return;
  const body = parseBody(updateGrinderSchema, req, res);
  if (!body) return;
  const { archived, oldSettings, oneDecimal, ...fields } = body;

  try {
    const refused = await db.transaction(async (tx): Promise<[status: number, message: string, extra?: Record<string, unknown>] | null> => {
      // Locked, so no brew or recipe gets a setting for it between the history check and the change.
      const [current] = await tx.select().from(grinders).where(inWorkspace(req.params)).for("update");
      if (!current) return [404, "Grinder not found"];
      // An RPM range on its own needs the grinder to already be variable speed.
      if ((fields.rpmMin ?? null) !== null && fields.variableSpeed === undefined && !current.variableSpeed) {
        return [400, "rpmMin: an RPM range is only for a variable-speed grinder"];
      }
      const dial = nextDial(current, fields);
      const offset = nextOffset(current, dial, fields);
      const wrong = dialIssue(dial, fields) ?? offsetError(dial, offset);
      if (wrong) return [400, wrong];
      let converted: Partial<Grinder> = {};
      if (changesSettings(current, dial)) {
        if (oldSettings) {
          const choice = { oldSettings, oneDecimal };
          const wrongChoice = choiceError(current, dial, choice);
          if (wrongChoice) return [400, wrongChoice];
          const result = await convertSettings(tx, current, dial, choice, { userId, role }, fields);
          if (!result.ok) {
            return result.forbidden
              ? [403, "Only an owner can change these settings: some of the brews or experiments are someone else's"]
              : [409, "Some saved settings can't be converted to the new dial. Fix them first", { code: "dial_unreadable", unreadable: result.unreadable }];
          }
          converted = result.own;
        } else if (await hasGrindHistory(tx, current)) {
          return [409, "This grinder has saved settings, and they would mean something else on the new dial", { code: "dial_needs_choice" }];
        }
      }
      await tx
        .update(grinders)
        .set({
          ...fields,
          ...dial,
          ...offset,
          ...converted,
          ...(archived === true ? { archivedAt: archiveNow } : {}),
          ...(archived === false ? { archivedAt: null } : {}),
        })
        .where(inWorkspace(req.params));
      return null;
    });
    if (refused) {
      sendError(res, ...refused);
      return;
    }
  } catch (err) {
    if (isDuplicateEntryError(err)) {
      sendError(res, 409, "A grinder with that name already exists");
      return;
    }
    throw err;
  }
  const [grinder] = await db.select(summary).from(grinders).where(inWorkspace(req.params));
  if (!grinder) {
    sendError(res, 404, "Grinder not found");
    return;
  }
  res.json({ grinder });
});

// What a dial change would do to the saved settings (GRIND-DIAL-21). Writes nothing.
grindersRouter.post("/:grinderId/dial-preview", async (req: Request<GrinderParams>, res: Response<DialPreview>) => {
  const userId = authedUserId(req);
  const role = await requireMembership(res, userId, req.params.workspaceId, WRITE_ROLES);
  if (!role) return;
  const body = parseBody(previewSchema, req, res);
  if (!body) return;
  const { oldSettings, oneDecimal, ...fields } = body;
  const choice = { oldSettings, oneDecimal };
  const result = await db.transaction(async (tx): Promise<DialPreview | [status: number, message: string]> => {
    const [current] = await tx.select().from(grinders).where(inWorkspace(req.params)).for("update");
    if (!current) return [404, "Grinder not found"];
    const dial = nextDial(current, fields);
    const wrong = dialIssue(dial, fields) ?? choiceError(current, dial, choice);
    return wrong ? [400, wrong] : previewDial(tx, current, dial, choice, { userId, role }, fields);
  });
  if (Array.isArray(result)) {
    sendError(res, ...result);
    return;
  }
  res.json(result);
});

// Shifts the saved settings after the zero point moved (GRINDER-DATA-30 to 38).
grindersRouter.post("/:grinderId/recalibrate", async (req: Request<GrinderParams>, res: Response<Recalibration>) => {
  const userId = authedUserId(req);
  const role = await requireMembership(res, userId, req.params.workspaceId, WRITE_ROLES);
  if (!role) return;
  const body = parseBody(recalibrateSchema, req, res);
  if (!body) return;
  const result = await db.transaction(async (tx): Promise<Recalibration | [status: number, message: string]> => {
    const [current] = await tx.select().from(grinders).where(inWorkspace(req.params)).for("update");
    if (!current) return [404, "Grinder not found"];
    const wrong = shiftError(current, body.shift);
    return wrong ? [400, wrong] : recalibrate(tx, current, body, { userId, role });
  });
  if (Array.isArray(result)) {
    sendError(res, ...result);
    return;
  }
  if (!body.dryRun && !result.mayApply) {
    sendError(res, 403, "Only an owner can recalibrate here: some of the brews or experiments are someone else's");
    return;
  }
  if (!body.dryRun && result.inTheWay.length > 0) {
    sendError(res, 409, "Some settings would go below 0 or above 9999, so nothing was changed", { code: "recalibrate_out_of_range", inTheWay: result.inTheWay });
    return;
  }
  res.json(result);
});

// New burrs are a new entry with the grinder's own details (GRINDER-DATA-39 to
// 43). What was learned or set with the old burrs stays with the old one.
grindersRouter.post("/:grinderId/new-burrs", async (req: Request<GrinderParams>, res: Response<{ grinder: GrinderSummary }>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId, WRITE_ROLES))) return;
  const body = parseBody(newBurrsSchema, req, res);
  if (!body) return;
  const { archiveOld, ...burrs } = body;
  const id = randomUUID();
  try {
    const found = await db.transaction(async (tx) => {
      const [old] = await tx
        .select({
          adjustment: grinders.adjustment,
          ...dialColumns,
          settingMin: grinders.settingMin,
          settingMax: grinders.settingMax,
          stepSize: grinders.stepSize,
          power: grinders.power,
          variableSpeed: grinders.variableSpeed,
          rpmMin: grinders.rpmMin,
          rpmMax: grinders.rpmMax,
          unavailableMethods: grinders.unavailableMethods,
        })
        .from(grinders)
        .where(inWorkspace(req.params))
        .for("update");
      if (!old) return false;
      await tx.insert(grinders).values({ ...old, ...burrs, id, workspaceId });
      if (archiveOld) await tx.update(grinders).set({ archivedAt: archiveNow }).where(inWorkspace(req.params));
      return true;
    });
    if (!found) {
      sendError(res, 404, "Grinder not found");
      return;
    }
  } catch (err) {
    if (isDuplicateEntryError(err)) {
      sendError(res, 409, "A grinder with that name already exists");
      return;
    }
    throw err;
  }
  const [grinder] = await db.select(summary).from(grinders).where(eq(grinders.id, id));
  if (!grinder) throw new Error(`Grinder ${id} missing after insert`);
  res.status(201).json({ grinder });
});

// Deleting unlinks what used it; GET /usage says what, for the warning
// (docs/api/README.md, "Deleting"). Brews keep their record with the grinder unlinked; recipes lose their grind setting for it.
grindersRouter.delete("/:grinderId", async (req: Request<GrinderParams>, res: Response) => {
  if (!(await requireMembership(res, authedUserId(req), req.params.workspaceId, WRITE_ROLES))) return;
  const [result] = await db.delete(grinders).where(inWorkspace(req.params));
  if (result.affectedRows === 0) {
    sendError(res, 404, "Grinder not found");
    return;
  }
  res.status(204).end();
});

grindersRouter.get(
  "/:grinderId/last-setting",
  async (req: Request<GrinderParams>, res: Response<LastSettingResponse>) => {
    const { workspaceId, grinderId } = req.params;
    if (!(await requireMembership(res, authedUserId(req), workspaceId))) return;
    const query = parseQuery(lastSettingQuery, req, res);
    if (!query) return;

    const [grinder] = await db.select(dialColumns).from(grinders).where(inWorkspace(req.params));
    if (!grinder) {
      sendError(res, 404, "Grinder not found");
      return;
    }
    const [last] = await db
      .select({ grindSetting: brewLogs.actualGrindSetting, grindRpm: brewLogs.grindRpm, timestamp: brewLogs.timestamp, brewLogId: brewLogs.id })
      .from(brewLogs)
      .where(
        and(
          eq(brewLogs.workspaceId, workspaceId),
          eq(brewLogs.grinderId, grinderId),
          eq(brewLogs.recipeId, query.recipeId),
          isNotNull(brewLogs.actualGrindSetting),
          hasTurns(grinder) ? sql`MOD(${brewLogs.actualGrindSetting}, 1) = 0` : undefined, // not an old setting (isOldSetting)
          countsAsBrew // an experiment's step finer or coarser isn't where to start next (docs/api/experiments.md §6d)
        )
      )
      .orderBy(desc(brewLogs.timestamp), desc(brewLogs.id))
      .limit(1);

    res.json({ lastSetting: last && last.grindSetting !== null ? { ...last, grindSetting: last.grindSetting } : null });
  }
);

// How far the caller usually moves the dial, per method (docs/specs/features/F-USUAL-GRIND.md).
grindersRouter.get("/:grinderId/usual-moves", async (req: Request<GrinderParams>, res: Response<{ usualMoves: UsualMove[] }>) => {
  const userId = authedUserId(req);
  if (!(await requireMembership(res, userId, req.params.workspaceId))) return;
  const [grinder] = await db.select({ id: grinders.id, stepSize: grinders.stepSize, ...dialColumns }).from(grinders).where(inWorkspace(req.params));
  if (!grinder) {
    sendError(res, 404, "Grinder not found");
    return;
  }
  res.json({ usualMoves: await usualMoves(db, grinder, userId) });
});

// How far it sits from its typical settings, from everyone's well-rated brews (GRINDER-DATA-24 to 27).
grindersRouter.get("/:grinderId/offset", async (req: Request<GrinderParams>, res: Response<LearnedOffset>) => {
  if (!(await requireMembership(res, authedUserId(req), req.params.workspaceId))) return;
  const [grinder] = await db.select({ id: grinders.id, typicalSettings: grinders.typicalSettings, ...dialColumns }).from(grinders).where(inWorkspace(req.params));
  if (!grinder) {
    sendError(res, 404, "Grinder not found");
    return;
  }
  res.json(await learnedOffset(db, grinder));
});
