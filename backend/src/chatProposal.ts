// A chat reply's proposals (docs/api/chat.md §12, "Proposals"): the check on
// an imported chats.json, and what a response adds to the stored ones. The
// worker checks what the AI writes.
import type { Dial } from "@barista/shared/grindDial";
import { CHAT_PROPOSAL_STATES, CHAT_PROPOSALS_MAX, grinders, POUR_STYLES, RECIPE_STEP_TYPES, type ChatProposal } from "@barista/shared/schema";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db.js";
import { grinderRef } from "./grindDial.js";

const id = z.string().max(36);
const label = z.string().max(300);
const num = z.number().finite();
const step = z
  .object({
    stepType: z.enum(RECIPE_STEP_TYPES),
    label: z.string().max(255).nullable(),
    durationSec: num.nullable(),
    targetWaterGrams: num.nullable(),
    targetTempC: num.nullable(),
    pressureBar: num.nullable(),
    flowRate: num.nullable(),
    kettleSetC: num.nullable().optional(),
    pourStyle: z.enum(POUR_STYLES).nullable().optional(),
    pourRateGs: num.nullable().optional(),
    noteBefore: z.string().max(255).nullable().optional(),
    noteAfter: z.string().max(255).nullable().optional(),
  })
  .strict();
const recipe = z
  .object({
    name: z.string().min(1).max(255).optional(),
    targetDoseGrams: num.optional(),
    targetWaterGrams: num.nullable().optional(),
    targetIceGrams: num.nullable().optional(),
    expectedYieldGrams: num.nullable().optional(),
    targetTempC: num.nullable().optional(),
    expectedFinishMinSec: num.nullable().optional(),
    expectedFinishMaxSec: num.nullable().optional(),
    steps: z.array(step).max(20).optional(),
  })
  .strict();
const base = { title: z.string().min(1).max(80), why: z.string().min(1).max(600), state: z.enum(CHAT_PROPOSAL_STATES) };
const proposal = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("brew"),
      ...base,
      beanId: id.nullable(),
      beanLabel: label.nullable(),
      recipeId: id.nullable(),
      recipeLabel: label.nullable(),
      grinderId: id.nullable(),
      grinderLabel: label.nullable(),
      grindSetting: num.nullable(),
      tempC: num.nullable(),
      ratio: num.nullable(),
    })
    .strict(),
  z.object({ kind: z.literal("recipeChange"), ...base, recipeId: id, recipeLabel: label, changes: recipe, experiment: z.literal(true).optional() }).strict(),
  z.object({ kind: z.literal("newRecipe"), ...base, brewerId: id.nullable(), brewerLabel: label.nullable(), recipe: recipe.extend({ name: z.string().min(1).max(255), targetDoseGrams: num }), experiment: z.literal(true).optional() }).strict(),
]);
export const proposalsSchema = z.array(proposal).max(CHAT_PROPOSALS_MAX) satisfies z.ZodType<ChatProposal[]>;

// Dismissing a card, or bringing it back.
export const proposalStateSchema = z.object({ state: z.enum(CHAT_PROPOSAL_STATES) }).strict();

// A brew card's grinderDial writes its grindSetting: the grinder's dial as it
// is now, left out when the grinder is gone. Never stored.
export type ShownProposal = ChatProposal & { grinderDial?: Dial };
export async function withDials<T extends { proposals: ChatProposal[] | null }>(workspaceId: string, messages: T[]): Promise<Array<Omit<T, "proposals"> & { proposals: ShownProposal[] }>> {
  const ids = messages.flatMap((m) => (m.proposals ?? []).flatMap((p) => (p.kind === "brew" && p.grinderId ? [p.grinderId] : [])));
  const rows = ids.length ? await db.select(grinderRef).from(grinders).where(and(eq(grinders.workspaceId, workspaceId), inArray(grinders.id, ids))) : [];
  const dials = new Map(rows.map(({ id: grinderId, name: _name, ...dial }) => [grinderId, dial]));
  const shown = (p: ChatProposal): ShownProposal => {
    const grinderDial = p.kind === "brew" && p.grinderId ? dials.get(p.grinderId) : undefined;
    return grinderDial ? { ...p, grinderDial } : p;
  };
  return messages.map((m) => ({ ...m, proposals: (m.proposals ?? []).map(shown) }));
}
