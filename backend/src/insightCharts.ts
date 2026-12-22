// The shapes of a member's added Insights charts and layout (docs/api/stats.md
// §11b): checked on save (routes/stats.ts) and in a backup's members block
// (backup.ts, docs/api/backup.md §2b).
import { z } from "zod";
import { INSIGHT_TABS, MAX_INSIGHT_CHARTS, MAX_LAYOUT_IDS } from "@barista/shared/schema";

// docs/api/stats.md §11b: the caller's own added charts in this workspace.
// Field keys aren't checked against the Explore list (the client owns it and
// skips ones it doesn't know); they only have to look like keys.
const fieldKey = z.string().regex(/^[A-Za-z]{1,40}$/);
const chartSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.uuid(), kind: z.literal("explore"), tab: z.enum(INSIGHT_TABS), x: fieldKey, y: fieldKey, color: fieldKey.optional(), grinder: z.uuid().optional() }).strict(),
  z.object({ id: z.uuid(), kind: z.literal("chart"), tab: z.literal("overview"), chart: z.string().regex(/^[a-z]{1,20}\.[A-Za-z]{1,40}$/) }).strict(),
]);
export const insightChartsSchema = z
  .array(chartSchema)
  .max(MAX_INSIGHT_CHARTS)
  .refine((cs) => new Set(cs.map((c) => c.id)).size === cs.length, "each id once")
  .refine((cs) => { const built = cs.filter((c) => c.kind === "chart").map((c) => c.chart); return new Set(built).size === built.length; }, "each chart once");
// A tab's order and hidden charts: built-in ids, or "pin:<id>" for an added
// chart (in the order only; an added chart is removed, not hidden).
const builtInId = z.string().regex(/^[a-z]{1,20}\.[A-Za-z]{1,40}$/);
const layoutId = z.union([builtInId, z.string().regex(/^pin:[0-9a-f-]{36}$/)]);
const idList = <T extends z.ZodType<string>>(id: T) =>
  z
    .array(id)
    .max(MAX_LAYOUT_IDS)
    .refine((ids) => new Set(ids).size === ids.length, "each id once");
const tabLayout = z.object({ order: idList(layoutId).optional(), hidden: idList(builtInId).optional(), tilesBelow: z.boolean().optional() }).strict();
export const insightLayoutSchema = z.partialRecord(z.enum(INSIGHT_TABS), tabLayout);
