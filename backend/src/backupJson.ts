// What a backup's JSON columns may hold (docs/api/backup.md §2b), by
// "table.column". checkBackup (backup.ts) runs them.
import { z } from "zod";
import { OPTION_KEYS } from "@barista/shared/experiments";
import type { RecipeCopy } from "@barista/shared/recipeCopy";
import {
  BEAN_MENU_FIELDS,
  COFFEE_SPECIES,
  DILUTION_WITH,
  FLOW_UNITS,
  MAX_FEEDBACK_REASON,
  MAX_MENU_SIZES,
  MAX_SUGGESTED_ROUTES,
  METHOD_KINDS,
  POUR_STYLES,
  RECIPE_STEP_TYPES,
  RECIPE_STYLES,
  STEEP_TEMPS,
  STEP_ADVANCE,
  SUGGESTION_VOTES,
  SUGGEST_ALTERNATIVES,
  SUGGEST_MATCHES,
} from "@barista/shared/schema";
import { savedAiRequestSchema } from "./aiRequest.js";
import { startingPointsSchema, typicalSettingsSchema, unavailableMethodsSchema } from "./grinderStart.js";
import { noteBlocksSchema, quickTastesSchema } from "./validation.js";

// JSON columns, checked by what the API accepts.
const suggestionVote = z.object({ vote: z.enum(SUGGESTION_VOTES), reason: z.string().max(MAX_FEEDBACK_REASON).nullable() }).strict();
// A brew's copy of its recipe (docs/api/brew-logs.md §6, "Recipe copy"):
// typed against RecipeCopy so the two can't drift.
const num = z.number();
const recipeCopySchema: z.ZodType<RecipeCopy | null> = z
  .object({
    name: z.string().max(200),
    brewer: z.string().max(200),
    style: z.object({ name: z.string().max(200), brewsLike: z.enum(RECIPE_STYLES) }).strict().nullable(),
    methodKind: z.enum(METHOD_KINDS),
    targetDoseGrams: num,
    targetWaterGrams: num.nullable(),
    targetIceGrams: num.nullable(),
    expectedYieldGrams: num.nullable(),
    expectedFinishMinSec: num.nullable(),
    expectedFinishMaxSec: num.nullable(),
    firstDropMinSec: num.nullable(),
    firstDropMaxSec: num.nullable(),
    targetTempC: num.nullable(),
    stepTempsFollowBrew: z.boolean().optional(), // only copies from before migration 0155
    steepMinHours: num.nullable(),
    steepMaxHours: num.nullable(),
    steepTemp: z.enum(STEEP_TEMPS).nullable(),
    dilutionRatio: num.nullable(),
    dilutionWith: z.enum(DILUTION_WITH).nullable(),
    flowUnit: z.enum(FLOW_UNITS),
    stepTimeScaling: num.nullable(),
    steps: z
      .array(
        z
          .object({
            stepOrder: z.number().int(),
            stepType: z.enum(RECIPE_STEP_TYPES),
            label: z.string().max(200).nullable(),
            durationSec: num.nullable(),
            advance: z.enum(STEP_ADVANCE),
            targetWaterGrams: num.nullable(),
            targetTempC: num.nullable(),
            pressureBar: num.nullable(),
            pressureEndBar: num.nullable(),
            flowRate: num.nullable(),
            flowEndRate: num.nullable(),
            scalesWithBatch: z.boolean(),
            // Copies made before migration 0135 lack these.
            kettleSetC: num.nullable().optional(),
            tempOffsetC: num.nullable().optional(), // since migration 0155, like kettleOffsetC
            kettleOffsetC: num.nullable().optional(),
            pourStyle: z.enum(POUR_STYLES).nullable().optional(),
            pourRateGs: num.nullable().optional(),
            noteBefore: z.string().max(255).nullable().optional(),
            noteAfter: z.string().max(255).nullable().optional(),
          })
          .strict(),
      )
      .max(50),
  })
  .strict()
  .nullable();

// A template's options (docs/api/experiments.md §6d), as the API takes them
// (never naming a recipe or water profile: a run picks those).
const templateOption = z
  .object({
    key: z.enum(OPTION_KEYS),
    label: z.string().min(1).max(60),
    tempC: num.optional(),
    ratio: num.optional(),
    grindSteps: z.number().int().optional(),
    doseGrams: num.optional(),
    restDays: z.number().int().optional(),
  })
  .strict();
export const JSON_SCHEMAS: Record<string, z.ZodType> = {
  "experiment_templates.options": z.array(templateOption).min(2).max(OPTION_KEYS.length),
  "brew_logs.recipeCopy": recipeCopySchema,
  "brew_logs.quickTastes": quickTastesSchema,
  "grinders.startingPoints": startingPointsSchema.nullable(),
  "grinders.typicalSettings": typicalSettingsSchema.nullable(),
  "grinders.unavailableMethods": unavailableMethodsSchema.nullable(),
  "beans.varieties": z.array(z.string().min(1).max(100)).max(20).nullable(),
  "beans.species": z.array(z.enum(COFFEE_SPECIES)).nullable(),
  "green_coffees.varieties": z.array(z.string().min(1).max(100)).max(20).nullable(),
  "green_coffees.species": z.array(z.enum(COFFEE_SPECIES)).nullable(),
  "menu_items.beanFields": z.array(z.enum(BEAN_MENU_FIELDS)).nullable(),
  "menu_items.sizes": z
    .array(z.object({ label: z.string().min(1).max(30), price: z.number().min(0).max(999999.99).nullable() }).strict())
    .min(1)
    .max(MAX_MENU_SIZES)
    .nullable(),
  "prep_tools.methodKinds": z.array(z.enum(METHOD_KINDS)),
  "brew_problems.methodKinds": z.array(z.enum(METHOD_KINDS)),
  "notes.blocks": noteBlocksSchema,
  "llm_analyses.request": savedAiRequestSchema,
  "parameter_suggestions.request": savedAiRequestSchema,
  "parameter_suggestions.alternativesAsked": z.array(z.enum(SUGGEST_ALTERNATIVES)).nullable(),
  "parameter_suggestions.matches": z.partialRecord(z.enum(SUGGEST_MATCHES), z.number().int().min(0)).nullable(),
  "parameter_suggestions.routes": z
    .array(
      z
        .object({
          label: z.string().max(60),
          why: z.string().max(300),
          findings: z.array(z.string()).max(20),
          grindSetting: z.number().nullable(),
          grindRpm: z.number().int().nullable(),
          tempC: z.number().nullable(),
          ratio: z.number().nullable(),
        })
        .strict(),
    )
    .max(MAX_SUGGESTED_ROUTES)
    .nullable(),
  "parameter_suggestions.feedback": z
    .object({
      suggestion: suggestionVote.nullable(),
      routes: z.array(suggestionVote.nullable()).max(MAX_SUGGESTED_ROUTES),
    })
    .strict()
    .nullable(),
  // The ids are the source workspace's, not rewritten: a restored one shows the name.
  "recaps.highlights": z.array(z.string().max(200)).max(4).nullable(),
  // Your Year in Coffee's frozen copy (recaps.md §11c): its shape is the
  // counting code's (@barista/shared/yearInCoffee); the page skips what it lacks.
  "recaps.figures": z
    .object({
      version: z.number().int().min(1),
      period: z.object({ start: z.iso.date(), end: z.iso.date() }).strict(),
      figures: z.looseObject({ year: z.number().int() }),
      history: z.array(z.looseObject({ year: z.number().int() })).max(200),
    })
    .strict()
    .nullable(),
  "parameter_suggestions.alternatives": z
    .array(z.object({ kind: z.enum(SUGGEST_ALTERNATIVES), id: z.string(), name: z.string(), why: z.string() }).strict())
    .nullable(),
};
