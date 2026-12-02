// A workspace's time zone (CLAUDE.md rule 16): settingsZone in
// @barista/shared/zone, read from the workspace row.
import { eq } from "drizzle-orm";
import { settingsZone } from "@barista/shared/zone";
import { workspaces } from "@barista/shared/schema";
import { db } from "./db.js";

export { settingsZone };

export async function workspaceZone(workspaceId: string): Promise<string | null> {
  const [ws] = await db.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, workspaceId));
  return settingsZone(ws?.settings);
}
