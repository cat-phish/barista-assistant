// Finished experiment runs as the results read them (docs/api/experiments.md
// §6d Results): the backend's Results route and the worker's AI context and
// learning (docs/api/llm-contract.md §9) load them the same way.
import { and, asc, desc, eq, gt, inArray } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "./schema.js";
import type { ExperimentOption, ResultRun } from "./experiments.js";

type Database = MySql2Database<typeof schema>;
const { beanProcesses, beans, brewers, brewLogs, experimentOptions, experiments } = schema;

export interface FinishedRun extends ResultRun {
  id: string;
  note: string | null;
  concludedAt: Date | null;
}

// Concluded runs in a workspace, newest first; userId: only that person's;
// since: only those concluded after it.
export async function loadFinishedRuns(db: Database, q: { workspaceId: string; userId?: string | null; since?: Date }): Promise<FinishedRun[]> {
  const runs = await db
    .select({
      id: experiments.id,
      templateKey: experiments.templateKey,
      templateId: experiments.templateId,
      name: experiments.name,
      variable: experiments.variable,
      preferredOption: experiments.preferredOption,
      note: experiments.note,
      concludedAt: experiments.concludedAt,
      roastLevel: beans.roastLevel,
      process: beanProcesses.name,
      brewerKind: brewers.kind,
    })
    .from(experiments)
    .leftJoin(beans, eq(beans.id, experiments.beanId))
    .leftJoin(beanProcesses, eq(beanProcesses.id, beans.processId))
    .leftJoin(brewers, eq(brewers.id, experiments.brewerId))
    .where(
      and(
        eq(experiments.workspaceId, q.workspaceId),
        eq(experiments.status, "concluded"),
        q.userId ? eq(experiments.userId, q.userId) : undefined,
        q.since ? gt(experiments.concludedAt, q.since) : undefined,
      ),
    )
    .orderBy(desc(experiments.concludedAt));
  if (runs.length === 0) return [];
  const ids = runs.map((r) => r.id);
  const [optionRows, cupRows] = await Promise.all([
    db.select().from(experimentOptions).where(inArray(experimentOptions.experimentId, ids)).orderBy(asc(experimentOptions.key)),
    db
      .select({
        experimentId: brewLogs.experimentId,
        option: brewLogs.experimentOption,
        rating: brewLogs.rating,
        sweetness: brewLogs.sweetness,
        acidity: brewLogs.acidity,
        body: brewLogs.body,
        bitterness: brewLogs.bitterness,
        clarity: brewLogs.clarity,
      })
      .from(brewLogs)
      .where(inArray(brewLogs.experimentId, ids)),
  ]);
  return runs.map((r) => ({
    ...r,
    options: optionRows.filter((o) => o.experimentId === r.id).map(optionOf),
    cups: cupRows.filter((c) => c.experimentId === r.id),
  }));
}

// A row without the fields it leaves unset.
function optionOf(o: typeof experimentOptions.$inferSelect): ExperimentOption {
  return Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== null && v !== undefined && k !== "experimentId")) as unknown as ExperimentOption;
}
