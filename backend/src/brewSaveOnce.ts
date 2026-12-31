// Saving once (docs/api/brew-logs.md §6, EASY-MODE-22): a client can send a new
// brew's id, so trying again after a lost answer doesn't save it twice.
import { eq } from "drizzle-orm";
import { brewLogs } from "@barista/shared/schema";
import type { db } from "./db.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// none: the id is free. same: the caller already saved it here. taken: any
// other brew has it; whose isn't said.
export type EarlierSave = "none" | "same" | "taken";
export const ID_TAKEN = "This id can't be used for a new brew";

// Call with the brew's bean locked: copies of one request then run one after
// the other. The primary key stops whatever gets past this.
export async function earlierSave(tx: Tx, id: string, userId: string, workspaceId: string): Promise<EarlierSave> {
  const [saved] = await tx.select({ userId: brewLogs.userId, workspaceId: brewLogs.workspaceId }).from(brewLogs).where(eq(brewLogs.id, id));
  if (!saved) return "none";
  return saved.userId === userId && saved.workspaceId === workspaceId ? "same" : "taken";
}
