// How far the barista usually moves a grinder's dial, when they haven't typed
// it (docs/specs/features/F-USUAL-GRIND.md, docs/api/llm-contract.md §9).
import type { AiDetail } from "@barista/shared/aiDetails";
import { brewers, type MethodKind } from "@barista/shared/schema";
import { usualMoves } from "@barista/shared/usualMoves";
import { eq } from "drizzle-orm";
import { db } from "./db.js";
import type { GrinderInfo } from "./equipment.js";

export interface MoveFor {
  grinderId: string | null;
  personId: string | null; // whose brews: the barista, or who asked
  brewerId: string | null; // the method is this brewer's, else the recipe's
  recipeKind: MethodKind | null;
  before?: Date;
}

// The grinder with the move learned from the person's own brews with this
// method, unless one is typed. hidden: what the workspace keeps from the AI.
export async function withLearnedMove(grinder: GrinderInfo | null, f: MoveFor, hidden: ReadonlySet<AiDetail> | undefined): Promise<GrinderInfo | null> {
  if (!grinder || grinder.usualAdjustment !== null || !f.grinderId || !f.personId || !hidden || hidden.has("grinderDetails")) return grinder;
  const [brewer] = f.brewerId ? await db.select({ kind: brewers.kind }).from(brewers).where(eq(brewers.id, f.brewerId)) : [];
  const method = brewer?.kind ?? f.recipeKind;
  const learned = (await usualMoves(db, { ...grinder, id: f.grinderId }, f.personId, f.before)).find((m) => m.method === method);
  return { ...grinder, usualAdjustment: learned?.move ?? null };
}
