import { todayIn as todayInZone } from "@barista/shared/localDate";
import { randomUUID } from "node:crypto";
import { and, between, eq, lt, type SQL } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { addDays, periodOf } from "@barista/shared/recapPeriods";
import { userPreferences, DEFAULT_WORKSPACE_SETTINGS, RECAP_ROW_KINDS, RECAP_SCOPES, recaps, users, withDefaults, workspaces, type RecapRow, type RecapScope } from "@barista/shared/schema";
import { AI_COST, refundStaleAi, spendAi, STALE_MS } from "../aiConfig.js";
import { requireMembership, WRITE_ROLES } from "../auth/membership.js";
import { db } from "../db.js";
import { parseBody, sendError } from "../http.js";
import { authedUserId, requireAuth } from "../middleware/requireAuth.js";
import { enqueueRecapSummary, QueueUnavailableError } from "../queue.js";
import { countYearInCoffee, storedYear } from "@barista/shared/yearFreeze";
import { latestYearInCoffee, type FrozenYear } from "@barista/shared/yearInCoffee";

// A recap's AI summary (docs/api/recaps.md §11c, "AI summary"): asked for
// with POST, polled with GET. The figures themselves are worked out by the
// client; only the summary is stored.

export interface RecapView {
  kind: RecapRow["kind"]; // a recap's, or yearInCoffee: Your Year in Coffee's summary, on its frozen copy's row
  periodStart: string;
  scope: RecapScope;
  status: "none" | "pending" | "done" | "failed";
  summary: string | null;
  highlights: string[];
  error: string | null;
  updatedAt: string;
}
export interface RecapResponse {
  recap: RecapView | null; // null: never asked for (and not notified)
}

interface WorkspaceParams {
  workspaceId: string;
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date YYYY-MM-DD");
const keySchema = z.object({ kind: z.enum(RECAP_ROW_KINDS), periodStart: day, scope: z.enum(RECAP_SCOPES) }).strict();

const COLUMNS = {
  kind: recaps.kind,
  periodStart: recaps.periodStart,
  scope: recaps.scope,
  status: recaps.status,
  summary: recaps.summary,
  highlights: recaps.highlights,
  error: recaps.error,
  updatedAt: recaps.updatedAt,
};
type Row = Pick<RecapRow, keyof typeof COLUMNS>;
const view = (r: Row): RecapView => ({ ...r, highlights: r.highlights ?? [], updatedAt: r.updatedAt.toISOString() });

const keyOf = (workspaceId: string, userId: string, k: z.infer<typeof keySchema>) =>
  and(eq(recaps.workspaceId, workspaceId), eq(recaps.userId, userId), eq(recaps.kind, k.kind), eq(recaps.periodStart, k.periodStart), eq(recaps.scope, k.scope));

const STALE_ERROR = "The summary stopped before it finished";
// A summary still pending after STALE_MS is marked failed, and its charge
// given back (docs/api/recaps.md §11c).
async function settleStale(key: SQL | undefined): Promise<void> {
  const stale = and(eq(recaps.status, "pending"), lt(recaps.updatedAt, new Date(Date.now() - STALE_MS)));
  const [row] = await db.select({ id: recaps.id }).from(recaps).where(and(key, stale));
  if (!row) return;
  const [updated] = await db.update(recaps).set({ status: "failed", error: STALE_ERROR, updatedAt: new Date() }).where(and(eq(recaps.id, row.id), stale));
  if (updated.affectedRows) await refundStaleAi(row.id);
}

// Today in a zone, YYYY-MM-DD; a zone that's no longer valid counts as UTC.
function todayIn(zone: string | null): string {
  try {
    return todayInZone(zone);
  } catch {
    return todayInZone(null);
  }
}

// A week with no summary of its own, after the week start changed: the
// summary written for the overlapping week under the old start day, the
// closest one, returned with its own periodStart (docs/api/recaps.md §11c,
// "After changing the week start").
async function oldWeekSummary(workspaceId: string, userId: string, k: z.infer<typeof keySchema>): Promise<Row | undefined> {
  const rows = await db
    .select(COLUMNS)
    .from(recaps)
    .where(
      and(
        eq(recaps.workspaceId, workspaceId),
        eq(recaps.userId, userId),
        eq(recaps.kind, "weekly"),
        eq(recaps.scope, k.scope),
        eq(recaps.status, "done"),
        between(recaps.periodStart, addDays(k.periodStart, -6), addDays(k.periodStart, 6)),
      ),
    );
  const gap = (r: Row) => Math.abs(Date.parse(r.periodStart) - Date.parse(k.periodStart));
  return rows.filter((r) => r.periodStart !== k.periodStart).sort((a, b) => gap(a) - gap(b) || a.periodStart.localeCompare(b.periodStart))[0];
}

export const recapsRouter = Router({ mergeParams: true });
recapsRouter.use(requireAuth);

// The caller's summary for one period, or null.
recapsRouter.get("/", async (req: Request<WorkspaceParams>, res: Response<RecapResponse>) => {
  const { workspaceId } = req.params;
  const userId = authedUserId(req);
  if (!(await requireMembership(res, userId, workspaceId))) return;
  const parsed = keySchema.safeParse(req.query);
  if (!parsed.success) {
    sendError(res, 400, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    return;
  }
  await settleStale(keyOf(workspaceId, userId, parsed.data));
  const [row] = await db.select(COLUMNS).from(recaps).where(keyOf(workspaceId, userId, parsed.data));
  if (row && row.status !== "none") {
    res.json({ recap: view(row) });
    return;
  }
  const old = parsed.data.kind === "weekly" ? await oldWeekSummary(workspaceId, userId, parsed.data) : undefined;
  res.json({ recap: old ? view(old) : row ? view(row) : null });
});

// Write (or rewrite) the summary: queued; 409 with no AI or the summary off.
recapsRouter.post("/", async (req: Request<WorkspaceParams>, res: Response<RecapResponse>) => {
  const { workspaceId } = req.params;
  const userId = authedUserId(req);
  if (!(await requireMembership(res, userId, workspaceId, WRITE_ROLES))) return;
  const body = parseBody(keySchema, req, res);
  if (!body) return;
  const [[user], [ws]] = await Promise.all([
    db.select({ preferences: users.preferences }).from(users).where(eq(users.id, userId)),
    db.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, workspaceId)),
  ]);
  const prefs = userPreferences(user?.preferences ?? null);
  const zone = prefs.timeZone ?? withDefaults(DEFAULT_WORKSPACE_SETTINGS, ws?.settings ?? null).timeZone;
  if (body.kind === "yearInCoffee") {
    // Your Year in Coffee's summary: keyed by 1 January, once the year is out (7 December).
    const year = Number(body.periodStart.slice(0, 4));
    if (body.periodStart !== `${year}-01-01`) {
      sendError(res, 400, "periodStart: Your Year in Coffee starts on 1 January");
      return;
    }
    if (year > latestYearInCoffee(todayIn(zone))) {
      sendError(res, 409, "Your Year in Coffee isn't out yet (7 December)", { code: "year_not_out" });
      return;
    }
  } else {
    const period = periodOf(body.kind, body.periodStart, prefs.weekStartsOn);
    if (period.start !== body.periodStart) {
      sendError(res, 400, `periodStart: not the start of a ${body.kind === "weekly" ? "week" : body.kind === "monthly" ? "month" : "year"} (weeks start on your chosen day)`);
      return;
    }
    if (period.end >= todayIn(zone)) {
      sendError(res, 409, "This period hasn't ended yet", { code: "recap_in_progress" });
      return;
    }
  }
  const key = keyOf(workspaceId, userId, body);
  await settleStale(key);
  const claimed = await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: recaps.id, status: recaps.status }).from(recaps).where(key).for("update");
    if (existing?.status === "pending") return { kind: "pending" as const, id: existing.id };
    const id = existing?.id ?? randomUUID();
    const refund = await spendAi(res, workspaceId, userId, AI_COST.recap, { reader: tx, rowId: id });
    if (!refund) return { kind: "refused" as const };
    try {
      if (existing) await tx.update(recaps).set({ status: "pending", error: null, updatedAt: new Date() }).where(eq(recaps.id, id));
      else await tx.insert(recaps).values({ id, workspaceId, userId, kind: body.kind, periodStart: body.periodStart, scope: body.scope, status: "pending" });
    } catch (err) {
      await refund();
      throw err;
    }
    return { kind: "claimed" as const, id, previousStatus: existing?.status ?? ("none" as const), refund };
  });
  if (claimed.kind === "refused") return;
  if (claimed.kind === "pending") {
    const [row] = await db.select(COLUMNS).from(recaps).where(eq(recaps.id, claimed.id));
    res.status(202).json({ recap: row ? view(row) : null });
    return;
  }
  try {
    await enqueueRecapSummary(claimed.id);
  } catch (err) {
    if (err instanceof QueueUnavailableError) {
      await claimed.refund();
      await db.update(recaps).set({ status: claimed.previousStatus, updatedAt: new Date() }).where(eq(recaps.id, claimed.id));
      sendError(res, 503, "Summaries are temporarily unavailable. Try again shortly.");
      return;
    }
    throw err;
  }
  const [row] = await db.select(COLUMNS).from(recaps).where(eq(recaps.id, claimed.id));
  res.status(202).json({ recap: row ? view(row) : null });
});

// Your Year in Coffee (docs/api/recaps.md §11c): the caller's frozen copy of
// a year, 1 January–6 December. With none (the worker freezes them from
// 7 December), the year counted now and not saved: frozen false. Out from
// 7 December in their time zone; 409 year_not_out before.
export interface YearInCoffeeResponse {
  year: FrozenYear;
  frozen: boolean;
}
const yearQuery = z.object({ scope: z.enum(RECAP_SCOPES) }).strict();
recapsRouter.get("/year-in-coffee/:year", async (req: Request<WorkspaceParams & { year: string }>, res: Response<YearInCoffeeResponse>) => {
  const { workspaceId } = req.params;
  const userId = authedUserId(req);
  const role = await requireMembership(res, userId, workspaceId);
  if (!role) return;
  const year = Number(req.params.year);
  const parsed = yearQuery.safeParse(req.query);
  if (!Number.isInteger(year) || year < 2000 || year > 9999 || !parsed.success) {
    sendError(res, 400, "year: a year from 2000; scope: mine or all");
    return;
  }
  const [[user], [ws]] = await Promise.all([
    db.select({ preferences: users.preferences }).from(users).where(eq(users.id, userId)),
    db.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, workspaceId)),
  ]);
  const prefs = userPreferences(user?.preferences ?? null);
  const settings = withDefaults(DEFAULT_WORKSPACE_SETTINGS, ws?.settings ?? null);
  // The owner can keep the bar's year from viewers.
  if (role === "viewer" && parsed.data.scope === "all" && !settings.yearInCoffeeForViewers) {
    sendError(res, 403, "The bar's year isn't shared with viewers", { code: "year_not_shared" });
    return;
  }
  const today = todayIn(prefs.timeZone ?? settings.timeZone);
  if (year > latestYearInCoffee(today)) {
    sendError(res, 409, "Your Year in Coffee comes out on 7 December", { code: "year_not_out" });
    return;
  }
  const stored = await storedYear(db, workspaceId, userId, year, parsed.data.scope);
  res.json(stored ? { year: stored, frozen: true } : { year: await countYearInCoffee(db, workspaceId, userId, year, parsed.data.scope, today), frozen: false });
});
