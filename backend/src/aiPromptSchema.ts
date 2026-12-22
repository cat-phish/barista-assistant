// The shape of a person's own AI prompt (docs/api/auth.md §1c): checked on
// save (routes/aiPrompt.ts) and in an account settings file (accountSettings.ts).
import { z } from "zod";
import { AI_INSTRUCTIONS_MAX, AI_SECTION_MAX, LOCKED_SECTIONS, PROMPT_TEXT } from "@barista/shared/aiPrompt";

export const promptSchema = z
  .object({
    instructions: z.string().trim().max(AI_INSTRUCTIONS_MAX).nullable(),
    labelInstructions: z.string().trim().max(AI_INSTRUCTIONS_MAX).nullable().optional(),
    overrides: z
      .record(z.string(), z.string().trim().min(1).max(AI_SECTION_MAX))
      .refine((o) => Object.keys(o).every((k) => Object.hasOwn(PROMPT_TEXT, k)), "overrides: not a prompt section")
      .refine((o) => Object.keys(o).every((k) => !LOCKED_SECTIONS.includes(k)), "overrides: that section can't be changed"),
  })
  .strict();
