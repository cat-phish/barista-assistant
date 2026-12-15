import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireMembership, WRITE_ROLES } from "../auth/membership.js";
import { db } from "../db.js";
import { isDuplicateEntryError, parseBody, sendError } from "../http.js";
import { authedUserId, requireAuth } from "../middleware/requireAuth.js";
import { containers, type Container } from "@barista/shared/schema";
import { containerFields, containerInputSchema, updateSchema } from "../validation.js";

// docs/api/containers.md §3i
export type ContainerSummary = Omit<Container, "workspaceId">;

interface WorkspaceParams {
  workspaceId: string;
}
interface ContainerParams extends WorkspaceParams {
  containerId: string;
}

const updateContainerSchema = updateSchema({ ...containerFields, archived: z.boolean() });

const summary = {
  id: containers.id,
  name: containers.name,
  weightGrams: containers.weightGrams,
  archivedAt: containers.archivedAt,
  createdAt: containers.createdAt,
};

function inWorkspace(p: ContainerParams) {
  return and(eq(containers.id, p.containerId), eq(containers.workspaceId, p.workspaceId));
}

const DUPLICATE = "A container with that name already exists";

// Mounted at /api/workspaces/:workspaceId/containers
export const containersRouter = Router({ mergeParams: true });
containersRouter.use(requireAuth);

containersRouter.get("/", async (req: Request<WorkspaceParams>, res: Response<{ containers: ContainerSummary[] }>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId))) return;
  const rows = await db
    .select(summary)
    .from(containers)
    .where(eq(containers.workspaceId, workspaceId))
    // Active first, then archived; each by name.
    .orderBy(sql`${containers.archivedAt} IS NOT NULL`, asc(containers.name));
  res.json({ containers: rows });
});

containersRouter.post("/", async (req: Request<WorkspaceParams>, res: Response<{ container: ContainerSummary }>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId, WRITE_ROLES))) return;
  const body = parseBody(containerInputSchema, req, res);
  if (!body) return;
  const id = randomUUID();
  try {
    await db.insert(containers).values({ id, workspaceId, ...body });
  } catch (err) {
    if (isDuplicateEntryError(err)) {
      sendError(res, 409, DUPLICATE);
      return;
    }
    throw err;
  }
  const [container] = await db.select(summary).from(containers).where(eq(containers.id, id));
  if (!container) throw new Error(`Container ${id} missing after insert`);
  res.status(201).json({ container });
});

containersRouter.patch("/:containerId", async (req: Request<ContainerParams>, res: Response<{ container: ContainerSummary }>) => {
  if (!(await requireMembership(res, authedUserId(req), req.params.workspaceId, WRITE_ROLES))) return;
  const body = parseBody(updateContainerSchema, req, res);
  if (!body) return;
  const { archived, ...fields } = body;
  try {
    await db
      .update(containers)
      .set({
        ...fields,
        // Keep the original archive date if it's already archived.
        ...(archived === true ? { archivedAt: sql`COALESCE(${containers.archivedAt}, NOW())` } : {}),
        ...(archived === false ? { archivedAt: null } : {}),
      })
      .where(inWorkspace(req.params));
  } catch (err) {
    if (isDuplicateEntryError(err)) {
      sendError(res, 409, DUPLICATE);
      return;
    }
    throw err;
  }
  const [container] = await db.select(summary).from(containers).where(inWorkspace(req.params));
  if (!container) {
    sendError(res, 404, "Container not found");
    return;
  }
  res.json({ container });
});

containersRouter.delete("/:containerId", async (req: Request<ContainerParams>, res: Response) => {
  if (!(await requireMembership(res, authedUserId(req), req.params.workspaceId, WRITE_ROLES))) return;
  const [result] = await db.delete(containers).where(inWorkspace(req.params));
  if (result.affectedRows === 0) {
    sendError(res, 404, "Container not found");
    return;
  }
  res.status(204).end();
});
