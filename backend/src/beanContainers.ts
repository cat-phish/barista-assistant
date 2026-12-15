import { containers, workspaces } from "@barista/shared/schema";
import { and, eq } from "drizzle-orm";
import type { db } from "./db.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const CONTAINER_ERROR = "containerId: choose an active container from this workspace";

// Take this before locking a bean or container so deletion and assignments
// cannot race with defaults stored in the workspace's JSON settings.
export async function lockContainerSettings(tx: Tx, workspaceId: string) {
  const [row] = await tx.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
  return row;
}

export async function activeContainer(tx: Tx, workspaceId: string, id: string | null | undefined): Promise<string | null> {
  if (id == null) return null;
  const [container] = await tx
    .select({ id: containers.id, archivedAt: containers.archivedAt })
    .from(containers)
    .where(and(eq(containers.workspaceId, workspaceId), eq(containers.id, id)))
    .for("update");
  return container && !container.archivedAt ? container.id : null;
}
