import { z } from "zod";
import { METHOD_KINDS, RECIPE_STYLES, STYLES_BY_KIND, type GrinderStartingPoint, type GrinderTypicalSetting, type MethodKind, type RecipeStyle } from "@barista/shared/schema";
import { grindSettingSchema } from "./validation.js";

// A grinder's starting points, its typical settings and the methods it can't do
// (docs/api/grinders.md §3b). Shared by the grinder routes
// and the backup check, so both accept the same values.
export const MAX_STARTING_POINTS = 20;
const MAX_TYPICAL_SETTINGS = 20;

const target = { method: z.enum(METHOD_KINDS), style: z.enum(RECIPE_STYLES).nullable() };
// Each method and style once, and only a style the method has.
function targetIssues(rows: Array<{ method: MethodKind; style: RecipeStyle | null }>, ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    if (row.style !== null && (row.style === "other" || !STYLES_BY_KIND[row.method].includes(row.style))) {
      ctx.addIssue({ code: "custom", path: [i, "style"], message: `not a style of ${row.method}` });
    }
    const key = `${row.method}/${row.style ?? ""}`;
    if (seen.has(key)) ctx.addIssue({ code: "custom", path: [i], message: "listed twice" });
    seen.add(key);
  });
}

export const startingPointsSchema = z
  .array(z.object({ ...target, setting: grindSettingSchema }).strict())
  .max(MAX_STARTING_POINTS)
  .superRefine(targetIssues) satisfies z.ZodType<GrinderStartingPoint[]>;

// The routes also check that from is lower than to. A backup can't: a dial
// change may have left one end as an old setting. url is shown as a link.
export const typicalSettingsSchema = z
  .array(z.object({ ...target, from: grindSettingSchema, to: grindSettingSchema, url: z.url({ protocol: /^https?$/ }).max(1000).nullable() }).strict())
  .max(MAX_TYPICAL_SETTINGS)
  .superRefine(targetIssues) satisfies z.ZodType<GrinderTypicalSetting[]>;

export const unavailableMethodsSchema = z
  .array(z.enum(METHOD_KINDS))
  .refine((list) => new Set(list).size === list.length, "listed twice") satisfies z.ZodType<MethodKind[]>;

// Stored as null when empty, so "none" has one form.
export const emptyAsNull = <T>(list: T[] | null | undefined): T[] | null | undefined => (list && list.length === 0 ? null : list);
