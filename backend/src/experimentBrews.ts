// An experiment's brews, for comparing its options (docs/api/experiments.md §6d).
import { and, asc, eq } from "drizzle-orm";
import { brewLogs, grinders } from "@barista/shared/schema";
import { db } from "./db.js";
import { grinderRef, type GrinderRef } from "./grindDial.js";

export interface ExperimentBrew {
  id: string;
  timestamp: Date;
  userId: string | null;
  experimentOption: string | null;
  experimentCountsAsBrew: boolean;
  rating: number | null;
  sweetness: number | null;
  acidity: number | null;
  body: number | null;
  bitterness: number | null;
  clarity: number | null;
  tastingNotes: string | null;
  actualDoseGrams: number;
  actualWaterGrams: number | null;
  actualYieldGrams: number | null;
  actualTempC: number | null;
  actualTimeSec: number;
  actualGrindSetting: number | null;
  grindRpm: number | null;
  grinderId: string | null;
  grinder: GrinderRef | null; // the cup's own, for writing its setting
  waterProfileId: string | null;
  recipeId: string | null;
  tdsPercent: number | null;
}

// Oldest first.
export async function experimentBrews({ workspaceId, experimentId }: { workspaceId: string; experimentId: string }): Promise<ExperimentBrew[]> {
  return db
    .select({
      id: brewLogs.id,
      timestamp: brewLogs.timestamp,
      userId: brewLogs.userId,
      experimentOption: brewLogs.experimentOption,
      experimentCountsAsBrew: brewLogs.experimentCountsAsBrew,
      rating: brewLogs.rating,
      sweetness: brewLogs.sweetness,
      acidity: brewLogs.acidity,
      body: brewLogs.body,
      bitterness: brewLogs.bitterness,
      clarity: brewLogs.clarity,
      tastingNotes: brewLogs.tastingNotes,
      actualDoseGrams: brewLogs.actualDoseGrams,
      actualWaterGrams: brewLogs.actualWaterGrams,
      actualYieldGrams: brewLogs.actualYieldGrams,
      actualTempC: brewLogs.actualTempC,
      actualTimeSec: brewLogs.actualTimeSec,
      actualGrindSetting: brewLogs.actualGrindSetting,
      grindRpm: brewLogs.grindRpm,
      grinderId: brewLogs.grinderId,
      grinder: grinderRef,
      waterProfileId: brewLogs.waterProfileId,
      recipeId: brewLogs.recipeId,
      tdsPercent: brewLogs.tdsPercent,
    })
    .from(brewLogs)
    .leftJoin(grinders, eq(grinders.id, brewLogs.grinderId))
    .where(and(eq(brewLogs.experimentId, experimentId), eq(brewLogs.workspaceId, workspaceId)))
    .orderBy(asc(brewLogs.timestamp));
}
