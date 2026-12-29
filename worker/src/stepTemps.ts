import { resolveStepTemps, shiftStepTemps } from "@barista/shared/brew";
import type { RecipeCopy } from "@barista/shared/recipeCopy";

// A step as the AI gets it (docs/api/llm-contract.md §9): real temperatures,
// marked when they follow the water temp, never the offsets they're written as.
export type AiStep = Omit<RecipeCopy["steps"][number], "tempOffsetC" | "kettleOffsetC"> & { tempFollows?: true; kettleFollows?: true };

// The recipe's steps for a brew shiftC off its target (null: at the target).
// A copy from before migration 0155 still has stepTempsFollowBrew: there the
// shift moved every step temp, whether by the recipe's setting or the brew's.
export function brewStepTemps(recipe: Pick<RecipeCopy, "targetTempC" | "stepTempsFollowBrew" | "steps">, shiftC: number | null): AiStep[] {
  const { targetTempC, stepTempsFollowBrew: allFollow } = recipe;
  const steps = allFollow === undefined ? resolveStepTemps(recipe.steps, targetTempC === null ? null : targetTempC + (shiftC ?? 0)) : shiftStepTemps(recipe.steps, shiftC);
  return steps.map(({ tempOffsetC, kettleOffsetC, ...step }) => ({
    ...step,
    ...(tempOffsetC != null || (allFollow && step.targetTempC !== null) ? { tempFollows: true as const } : {}),
    ...(kettleOffsetC != null || (allFollow && step.kettleSetC != null) ? { kettleFollows: true as const } : {}),
  }));
}
