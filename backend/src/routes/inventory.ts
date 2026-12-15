import { and, eq, inArray } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireMembership, WRITE_ROLES } from "../auth/membership.js";
import { activeContainer, CONTAINER_ERROR, lockContainerSettings, netGrams } from "../beanContainers.js";
import { db } from "../db.js";
import { parseBody, sendError } from "../http.js";
import { authedUserId, requireAuth } from "../middleware/requireAuth.js";
import { beans, containers } from "@barista/shared/schema";
import { decimalSchema } from "../validation.js";
import { loadBeans, type BeanWithFreezes } from "../beanLoader.js";

// docs/api/beans.md, "Inventory count" (F-INVENTORY INVENTORY-10, 12, 15-18).

interface WorkspaceParams {
  workspaceId: string;
}

const countSchema = z
  .object({
    beanId: z.uuid().toLowerCase(),
    // undefined = keep the bean's container; null = none (gross is net).
    containerId: z.uuid().toLowerCase().nullable().optional(),
    grossGrams: decimalSchema({ min: 0, max: 100_000, scale: 2, exclusiveMax: true }).optional(),
    matches: z.literal(true).optional(),
  })
  .strict()
  .refine((c) => (c.grossGrams === undefined) !== (c.matches === undefined), "give grossGrams or matches: true, not both");

const bodySchema = z
  .object({
    counts: z
      .array(countSchema)
      .min(1)
      .max(1000)
      .refine((counts) => new Set(counts.map((c) => c.beanId)).size === counts.length, "a bean can be counted only once"),
  })
  .strict();

type Outcome = { status: 200; ids: string[] } | { status: 400; error: string };

// Mounted at /api/workspaces/:workspaceId/inventory
export const inventoryRouter = Router({ mergeParams: true });
inventoryRouter.use(requireAuth);

// Finish (every weighed or Matches row) and Weigh (one bean) both land here.
// All or nothing: one bad row saves none.
inventoryRouter.post("/", async (req: Request<WorkspaceParams>, res: Response<{ beans: BeanWithFreezes[] }>) => {
  const { workspaceId } = req.params;
  if (!(await requireMembership(res, authedUserId(req), workspaceId, WRITE_ROLES))) return;
  const body = parseBody(bodySchema, req, res);
  if (!body) return;
  const { counts } = body;

  const outcome = await db.transaction(async (tx): Promise<Outcome> => {
    // Same lock order as a bean's PATCH: settings, then beans.
    if (counts.some((c) => c.containerId != null)) await lockContainerSettings(tx, workspaceId);
    const ids = counts.map((c) => c.beanId);
    const rows = await tx
      .select({ id: beans.id, roasterName: beans.roasterName, beanName: beans.beanName, containerId: beans.containerId })
      .from(beans)
      .where(and(eq(beans.workspaceId, workspaceId), inArray(beans.id, ids)))
      .for("update");
    const current = new Map(rows.map((b) => [b.id, b]));

    // Check every row before writing any.
    const updates: Array<{ id: string; label: string; containerId: string | null; net: number | undefined }> = [];
    for (const [i, c] of counts.entries()) {
      const existing = current.get(c.beanId);
      if (!existing) return { status: 400, error: `counts.${i}.beanId: not a bean of this workspace` };
      const label = `${existing.roasterName} ${existing.beanName}`;
      const had = existing.containerId;
      // A bean keeps an archived container it has; a new pick must be active.
      if (c.containerId && c.containerId !== had && !(await activeContainer(tx, workspaceId, c.containerId))) {
        return { status: 400, error: `${label}: ${CONTAINER_ERROR}` };
      }
      updates.push({ id: c.beanId, label, containerId: c.containerId === undefined ? had : c.containerId, net: undefined });
    }
    const containerIds = [...new Set(updates.map((u) => u.containerId).filter((id): id is string => id != null))];
    const weights = new Map(
      containerIds.length === 0
        ? []
        : (await tx
            .select({ id: containers.id, weightGrams: containers.weightGrams })
            .from(containers)
            .where(and(eq(containers.workspaceId, workspaceId), inArray(containers.id, containerIds)))).map((c) => [c.id, c.weightGrams]),
    );
    for (const [i, c] of counts.entries()) {
      if (c.grossGrams === undefined) continue;
      const update = updates[i]!;
      const tare = update.containerId ? (weights.get(update.containerId) ?? null) : null;
      const net = netGrams(c.grossGrams, tare);
      if (net < 0) return { status: 400, error: `${update.label}: lighter than its container (${tare} g)` };
      update.net = net;
    }

    const now = new Date();
    for (const { id, containerId, net } of updates) {
      await tx
        .update(beans)
        .set({ lastCountedAt: now, containerId, ...(net === undefined ? {} : { inventoryWeightGrams: net }) })
        .where(eq(beans.id, id));
    }
    return { status: 200, ids };
  });

  if (outcome.status !== 200) {
    sendError(res, outcome.status, outcome.error);
    return;
  }
  res.json({ beans: await loadBeans(inArray(beans.id, outcome.ids)) });
});
