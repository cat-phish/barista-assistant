import type { GrinderLookupResult } from "@barista/shared/jobs";
import { DEFAULT_WORKSPACE_SETTINGS, grinders, withDefaults, workspaces } from "@barista/shared/schema";
import { and, eq } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { AI_COST, runChargedAiJob } from "../aiConfig.js";
import { requireMembership, WRITE_ROLES } from "../auth/membership.js";
import { labelWebTimeoutMs } from "../config.js";
import { db } from "../db.js";
import { dialColumns } from "../grindDial.js";
import { sendError } from "../http.js";
import { authedUserId, requireAuth } from "../middleware/requireAuth.js";
import { JobTimeoutError, QueueUnavailableError, requestGrinderLookup } from "../queue.js";

// docs/api/grinders.md §3b, "lookup": a grinder's specs and typical settings
// from the web, to pick from. Nothing is stored.
// Mounted at /api/workspaces/:workspaceId/grinders/:grinderId/lookup
export const grinderLookupRouter = Router({ mergeParams: true });
grinderLookupRouter.use(requireAuth);

grinderLookupRouter.post("/", async (req: Request<{ workspaceId: string; grinderId: string }>, res: Response<GrinderLookupResult>) => {
  const { workspaceId, grinderId } = req.params;
  const userId = authedUserId(req);
  if (!(await requireMembership(res, userId, workspaceId, WRITE_ROLES))) return;
  const [ws] = await db.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const settings = withDefaults(DEFAULT_WORKSPACE_SETTINGS, ws?.settings ?? null);
  if (!settings.labelWebLookup) {
    sendError(res, 403, "Looking grinders up on the web is turned off for this workspace (Settings → AI)");
    return;
  }
  const [grinder] = await db
    .select({ name: grinders.name, burrType: grinders.burrType, burrSizeMm: grinders.burrSizeMm, dial: dialColumns })
    .from(grinders)
    .where(and(eq(grinders.id, grinderId), eq(grinders.workspaceId, workspaceId)));
  if (!grinder) {
    sendError(res, 404, "Grinder not found");
    return;
  }
  try {
    await runChargedAiJob(res, workspaceId, userId, { slot: "grinderLookup", timeoutMs: labelWebTimeoutMs(), cost: AI_COST.grinderLookup }, async () => {
      res.json(await requestGrinderLookup({ workspaceId, ...grinder, webContext: settings.labelWebContext }));
    });
  } catch (err) {
    if (err instanceof QueueUnavailableError) {
      console.error("Could not queue a grinder lookup:", err.message);
      sendError(res, 503, "The web lookup is temporarily unavailable. Try again shortly.");
      return;
    }
    if (err instanceof JobTimeoutError) {
      sendError(res, 504, "This took too long. Try again.");
      return;
    }
    console.error("Grinder lookup failed:", err instanceof Error ? err.message : err);
    sendError(res, 502, "The web lookup didn't work. Try again shortly.");
  }
});
