import { and, desc, eq, sql } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireMembership } from "../auth/membership.js";
import { db } from "../db.js";
import { dialColumns } from "../grindDial.js";
import { sendError } from "../http.js";
import { authedUserId, requireAuth } from "../middleware/requireAuth.js";
import { beans, brewers, brewLogs, grinders, recipes } from "@barista/shared/schema";
import { summarizeHistory, type BrewHistory } from "@barista/shared/brewHistory";
import { countsAsBrew } from "@barista/shared/statsRows";

// A coffee's brew history, counted without the AI, for the panel above
// Suggest parameters (docs/api/analysis.md §8b, "suggest-history"). The
// worker sends the AI the same figures (summarizeHistory).
export interface SuggestHistoryResponse {
  history: BrewHistory;
}

interface Params {
  workspaceId: string;
  beanId: string;
}

// mine=0: everyone's brews in the workspace; else only the caller's (Only mine).
const querySchema = z.object({ recipeId: z.uuid().optional(), brewerId: z.uuid().optional(), mine: z.enum(["0", "1"]).optional() });

// Mounted at /api/workspaces/:workspaceId/beans/:beanId/suggest-history
export const suggestHistoryRouter = Router({ mergeParams: true });
suggestHistoryRouter.use(requireAuth);

suggestHistoryRouter.get("/", async (req: Request<Params>, res: Response<SuggestHistoryResponse | { error: string }>) => {
  const { workspaceId, beanId } = req.params;
  const userId = authedUserId(req);
  if (!(await requireMembership(res, userId, workspaceId))) return;
  const query = querySchema.safeParse(req.query);
  if (!query.success) return sendError(res, 400, "recipeId, brewerId: must be ids; mine: 0 or 1");

  const [bean] = await db
    .select({ roasterName: beans.roasterName, beanName: beans.beanName })
    .from(beans)
    .where(and(eq(beans.id, beanId), eq(beans.workspaceId, workspaceId)));
  if (!bean) return sendError(res, 404, "Bean not found");

  // Every bag of the coffee: the same roaster and name, as Suggest's bean sources.
  const rows = await db
    .select({
      at: brewLogs.timestamp,
      rating: brewLogs.rating,
      recipeId: brewLogs.recipeId,
      recipe: recipes.name,
      brewerId: brewLogs.brewerId,
      brewer: brewers.name,
      grindSetting: brewLogs.actualGrindSetting,
      grinder: grinders.name,
      grinderDial: dialColumns,
      tempC: brewLogs.actualTempC,
    })
    .from(brewLogs)
    .innerJoin(beans, eq(beans.id, brewLogs.beanId))
    .leftJoin(recipes, eq(recipes.id, brewLogs.recipeId))
    .leftJoin(brewers, eq(brewers.id, brewLogs.brewerId))
    .leftJoin(grinders, eq(grinders.id, brewLogs.grinderId))
    .where(
      and(
        eq(beans.workspaceId, workspaceId),
        sql`LOWER(TRIM(${beans.roasterName})) = ${bean.roasterName.trim().toLowerCase()}`,
        sql`LOWER(TRIM(${beans.beanName})) = ${bean.beanName.trim().toLowerCase()}`,
        eq(brewLogs.steeping, false),
        countsAsBrew, // as Suggest's own history (docs/api/experiments.md §6d)
        query.data.mine === "0" ? undefined : eq(brewLogs.userId, userId),
      ),
    )
    .orderBy(desc(brewLogs.timestamp));

  const history = summarizeHistory(
    rows.map((r) => ({ ...r, at: r.at.toISOString() })),
    { recipeId: query.data.recipeId ?? null, brewerId: query.data.brewerId ?? null },
  );
  res.json({ history });
});
