import type { MethodKind, Recipe } from "@barista/shared/schema";

export const MAX_SEC = 24 * 60 * 60;
const FINISH_DEFAULT_SPREAD_SEC = 15;
const ESPRESSO_FINISH_DEFAULT_SPREAD_SEC = 3; // a shot's window is closer
const FIRST_DROP_DEFAULT_SPREAD_SEC = 3;

// Time windows are pairs (docs/api/recipes.md §5): one end alone gets the other
// at ±spread; null on either clears both; both must be in order. Returns
// undefined when neither end was sent (leave unchanged).
function timeWindow(
  min: number | null | undefined,
  max: number | null | undefined,
  spread: number,
  names: { min: string; max: string }
): { min: number | null; max: number | null } | { error: string } | undefined {
  if (min === undefined && max === undefined) return undefined;
  if (min === null || max === null) return { min: null, max: null };
  if (min !== undefined && max !== undefined) {
    if (min > max) return { error: `${names.min}: must not be after ${names.max}` };
    return { min, max };
  }
  if (min !== undefined) return { min, max: Math.min(MAX_SEC, min + spread) };
  const end = max as number;
  return { min: Math.max(0, end - spread), max: end };
}

type WindowFields = Partial<
  Pick<Recipe, "expectedFinishMinSec" | "expectedFinishMaxSec" | "firstDropMinSec" | "firstDropMaxSec">
>;

// Both windows from a request body, as recipe columns, or the first error.
// The finish window's default spread depends on the brewer's kind (§5).
export function recipeWindows(
  body: {
    expectedFinishMinSec?: number | null;
    expectedFinishMaxSec?: number | null;
    firstDropMinSec?: number | null;
    firstDropMaxSec?: number | null;
  },
  kind: MethodKind
): WindowFields | { error: string } {
  const spread = kind === "espresso" ? ESPRESSO_FINISH_DEFAULT_SPREAD_SEC : FINISH_DEFAULT_SPREAD_SEC;
  const finish = timeWindow(body.expectedFinishMinSec, body.expectedFinishMaxSec, spread, {
    min: "expectedFinishMinSec",
    max: "expectedFinishMaxSec",
  });
  if (finish && "error" in finish) return finish;
  const drop = timeWindow(body.firstDropMinSec, body.firstDropMaxSec, FIRST_DROP_DEFAULT_SPREAD_SEC, {
    min: "firstDropMinSec",
    max: "firstDropMaxSec",
  });
  if (drop && "error" in drop) return drop;
  return {
    ...(finish ? { expectedFinishMinSec: finish.min, expectedFinishMaxSec: finish.max } : {}),
    ...(drop ? { firstDropMinSec: drop.min, firstDropMaxSec: drop.max } : {}),
  };
}
