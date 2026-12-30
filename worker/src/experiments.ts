// What the AI is told about experiments (docs/api/llm-contract.md §9,
// "Experiments"), all under the `experiments` key: a person's finished
// results as lines, and, for an experiment cup, which run and option it was.
import { asc, eq } from "drizzle-orm";
import { experimentLines, experimentResults, type ExperimentVariable } from "@barista/shared/experiments";
import { loadFinishedRuns } from "@barista/shared/experimentRuns";
import { experimentOptions, experiments, grinders } from "@barista/shared/schema";
import { db } from "./db.js";
import { dialColumns, unitOf, usableSetting, type SettingUnit } from "./equipment.js";

// The person's finished runs in the workspace, one line per template; null with none.
export async function experimentResultLines(personId: string | null, workspaceId: string): Promise<string[] | null> {
  if (!personId) return null;
  const lines = experimentLines(experimentResults(await loadFinishedRuns(db, { workspaceId, userId: personId })));
  return lines.length ? lines : null;
}

// A cup brewed for an experiment: judge it as one arm of a test.
export interface ExperimentCupInfo {
  name: string;
  variable: ExperimentVariable;
  option: string; // this cup's, e.g. "93 °C"
  otherOptions: string[];
  heldSteady: { tempC?: number; ratio?: number; doseGrams?: number; grindSetting?: number } & SettingUnit; // what every cup keeps
  status: string; // open, concluded, abandoned
}

export async function experimentCup(experimentId: string | null, option: string | null): Promise<ExperimentCupInfo | null> {
  if (!experimentId || !option) return null;
  const [[run], options] = await Promise.all([
    db
      .select({ name: experiments.name, variable: experiments.variable, status: experiments.status, tempC: experiments.baseTempC, ratio: experiments.baseRatio, doseGrams: experiments.baseDoseGrams, grindSetting: experiments.baseGrindSetting, dial: dialColumns })
      .from(experiments)
      .leftJoin(grinders, eq(experiments.grinderId, grinders.id))
      .where(eq(experiments.id, experimentId)),
    db.select({ key: experimentOptions.key, label: experimentOptions.label }).from(experimentOptions).where(eq(experimentOptions.experimentId, experimentId)).orderBy(asc(experimentOptions.key)),
  ]);
  const mine = options.find((o) => o.key === option);
  if (!run || !mine) return null;
  const { name, variable, status, dial, ...base } = run;
  const grindSetting = usableSetting(dial, base.grindSetting);
  const held = { ...base, grindSetting, ...(grindSetting === null ? {} : unitOf(dial)) };
  return {
    name,
    variable,
    option: mine.label,
    otherOptions: options.filter((o) => o.key !== option).map((o) => o.label),
    heldSteady: Object.fromEntries(Object.entries(held).filter(([, v]) => v !== null)),
    status,
  };
}
