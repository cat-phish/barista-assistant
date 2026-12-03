// Brews use up bean stock (docs/api/brew-logs.md §6, "Bean stock"): the
// beans weighed in, else the dose, whole grams. Never below 0.
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { DEFAULT_WORKSPACE_SETTINGS, beans, roasts, withDefaults, workspaces } from "@barista/shared/schema";
import type { db } from "./db.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export interface BeanUse {
  beanId: string;
  grams: number;
}

export const beanUse = (b: { beanId: string; beanWeightInGrams?: number | null; actualDoseGrams: number }): BeanUse => ({
  beanId: b.beanId,
  grams: Math.round(b.beanWeightInGrams ?? b.actualDoseGrams),
});

// Grams of home-roasted coffee in stock: the beans roasts made, not archived.
export async function homeRoastGrams(conn: Pick<Tx, "select">, workspaceId: string): Promise<number> {
  const [row] = await conn
    .select({ grams: sql<string | null>`SUM(${beans.inventoryWeightGrams})` })
    .from(beans)
    .where(and(eq(beans.workspaceId, workspaceId), isNull(beans.archivedAt), inArray(beans.id, conn.select({ id: roasts.beanId }).from(roasts).where(eq(roasts.workspaceId, workspaceId)))));
  return Number(row?.grams ?? 0);
}

// A brew going from `before` to `after` (null: none): gives the old grams
// back, takes the new. Says whether that took the home roasts from at or
// above the workspace's roastedLowStockGrams to below it.
export async function moveBeanStock(tx: Tx, workspaceId: string, before: BeanUse | null, after: BeanUse | null): Promise<boolean> {
  if (before && after && before.beanId === after.beanId && before.grams === after.grams) return false;
  const [ws] = await tx.select({ settings: workspaces.settings }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const settings = withDefaults(DEFAULT_WORKSPACE_SETTINGS, ws?.settings ?? null);
  const threshold = settings.homeRoasting ? settings.roastedLowStockGrams : null;
  const was = threshold === null ? 0 : await homeRoastGrams(tx, workspaceId);
  if (before) await tx.update(beans).set({ inventoryWeightGrams: sql`${beans.inventoryWeightGrams} + ${before.grams}` }).where(eq(beans.id, before.beanId));
  if (after) await tx.update(beans).set({ inventoryWeightGrams: sql`GREATEST(0, ${beans.inventoryWeightGrams} - ${after.grams})` }).where(eq(beans.id, after.beanId));
  if (threshold === null || was < threshold) return false;
  return (await homeRoastGrams(tx, workspaceId)) < threshold;
}
