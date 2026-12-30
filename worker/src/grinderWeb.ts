// Looking a grinder up on the web (docs/api/llm-contract.md §9c, "Grinder
// lookup"): its name and burrs go to a model with the web search tool, which
// answers with specs and typical settings, each with the page it's from. Kept
// only from pages the search really visited, like a bean's (labelWeb.ts).
import { PROMPT_TEXT } from "@barista/shared/aiPrompt";
import { dialError, publishedToSetting, type Dial, type PublishedSetting } from "@barista/shared/grindDial";
import type { GrinderLookupJobData, GrinderLookupResult, GrinderWebRange, GrinderWebSpecs, GrinderWebTypical } from "@barista/shared/jobs";
import { BURR_TYPES, METHOD_KINDS, RECIPE_STYLES, STYLES_BY_KIND } from "@barista/shared/schema";
import type OpenAI from "openai";
import { z } from "zod";
import type { AiClient } from "./ai/client.js";
import { resolveAi } from "./ai/resolve.js";
import { nullable } from "./label.js";
import { visitedPages, webAnswer, webFailure, webSources } from "./labelWeb.js";
import { respond, type WebReply } from "./llm.js";

// As many typical settings as a grinder holds, and as long a link (docs/api/grinders.md §3b).
const MAX_TYPICAL = 20;
const MAX_URL = 1000;

const SYSTEM =
  "You look up one coffee grinder on the web, given its name and maybe its burrs, to find its specifications and the grind " +
  "settings published for it. Search the maker's own site and manual first, then coffee sites that give settings for this " +
  "grinder. Give a value only when a page you found states it for this exact model (not a sibling model or other burrs), " +
  "with url the address of that page; null otherwise. Never guess, calculate or fill from general knowledge. " +
  "dial is for a grinder whose setting is counted in turns of a ring or knob: clicksPerTurn the clicks in one full turn, " +
  "numbersPerTurn how many numbers are marked around it, clicksPerNumber the clicks from one number to the next, each null " +
  "when the page doesn't say; numbersBackwards true only when a page says the numbers go down as the grind gets coarser. " +
  "dial is null for a grinder with one scale of settings. " +
  "range is the finest and coarsest setting of the whole dial, and stepSize the smallest step on a dial with one scale. " +
  "burrSizeMm is in whole millimetres. " +
  "typical lists the published range for each brew method, from the finer to the coarser setting, once per method and style; " +
  "leave out a method with only one setting given. method is filter, espresso, stovetop or other. style is null for the method " +
  "in general, and for pour over, drip machines and espresso; otherwise immersion (French press, AeroPress), cold_brew, " +
  "kyoto_drip, moka or ibrik (Turkish). " +
  "Copy each setting in the parts the page gives it in, and don't add them up: turns, numbers and clicks from zero (2.3 on a " +
  "dial of turns and numbers is turns 2, numbers 3; 1 turn and 12 clicks is turns 1, clicks 12); clicks alone when the page " +
  "counts all clicks from zero; number for the number on a dial with one scale. The other parts are null.";

const object = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const number = nullable({ type: "number" });
const found = (value: unknown) => nullable(object({ value, url: { type: "string" } }));
const range = { from: object({ turns: number, numbers: number, clicks: number, number }), to: object({ turns: number, numbers: number, clicks: number, number }), url: { type: "string" } };
const styles = RECIPE_STYLES.filter((s) => s !== "other");
const GRINDER_WEB_JSON_SCHEMA = object({
  dial: found(object({ clicksPerTurn: number, numbersPerTurn: number, clicksPerNumber: number, numbersBackwards: { type: "boolean" } })),
  range: nullable(object(range)),
  stepSize: found({ type: "number" }),
  burrType: found({ type: "string", enum: [...BURR_TYPES] }),
  burrSizeMm: found({ type: "integer" }),
  typical: {
    type: "array",
    items: object({ method: { type: "string", enum: [...METHOD_KINDS] }, style: nullable({ type: "string", enum: styles }), ...range }),
  },
});

// Only these three of the job's fields are sent (GRINDER-DATA-3).
export function buildGrinderRequest(model: string, { name, burrType, burrSizeMm, webContext }: GrinderLookupJobData): OpenAI.Responses.ResponseCreateParamsNonStreaming {
  const known = { name, ...(burrType && { burrType }), ...(burrSizeMm && { burrSizeMm }) };
  return {
    model,
    instructions: `${SYSTEM} ${PROMPT_TEXT.end!}`,
    input: `The grinder: ${JSON.stringify(known)}.`,
    tools: [{ type: "web_search", search_context_size: webContext }],
    include: ["web_search_call.action.sources"],
    text: { format: { type: "json_schema", name: "grinder_web", strict: true, schema: GRINDER_WEB_JSON_SCHEMA } },
  };
}

// What the grinder's form takes (backend/src/routes/grinders.ts).
const hundredths = z.number().transform((n) => Math.round(n * 100) / 100);
const part = hundredths.pipe(z.number().min(0).max(9999)).nullable();
const setting: z.ZodType<PublishedSetting> = z
  .object({ turns: part, numbers: part, clicks: z.number().int().min(0).max(9999).nullable(), number: part })
  .refine((s) => Object.values(s).some((n) => n !== null));
const rangeSchema = z.object({ from: setting, to: setting });
const dialSchema = z
  .object({ clicksPerTurn: z.number().nullable(), numbersPerTurn: z.number().nullable(), clicksPerNumber: z.number().nullable(), numbersBackwards: z.boolean() })
  .transform((d): Dial => {
    if (d.numbersPerTurn === null) return { dialStyle: "turns", clicksPerTurn: d.clicksPerTurn, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false };
    // Pages often give two of the three.
    const clicksPerNumber = d.clicksPerNumber ?? (d.clicksPerTurn === null ? null : d.clicksPerTurn / d.numbersPerTurn);
    const clicksPerTurn = d.clicksPerTurn ?? (clicksPerNumber === null ? null : clicksPerNumber * d.numbersPerTurn);
    return { ...d, dialStyle: "numbers", clicksPerNumber, clicksPerTurn };
  })
  .refine((d) => dialError(d) === null);
const stepSchema = hundredths.pipe(z.number().positive().lt(1000));
const burrTypeSchema = z.enum(BURR_TYPES);
const burrSizeSchema = z.number().int().min(10).max(200);
const targetSchema = z
  .object({ method: z.enum(METHOD_KINDS), style: z.enum(styles).nullable() })
  .refine((t) => t.style === null || STYLES_BY_KIND[t.method].includes(t.style));

// Each value checked on its own, so a bad one doesn't lose the rest; the
// published settings are converted here, not by the AI (GRINDER-DATA-8, 9).
export function parseGrinderReply(reply: WebReply, dial: Dial): Pick<GrinderLookupResult, "specs" | "typical"> {
  const answer = webAnswer(reply);
  const pageOf = visitedPages(reply.visited);
  const linkOf = (entry: unknown): string | null => {
    const href = pageOf((entry as { url?: unknown } | null)?.url)?.href;
    return href && href.length <= MAX_URL ? href : null;
  };
  const value = <T>(key: string, schema: z.ZodType<T>): { value: T; url: string } | undefined => {
    const url = linkOf(answer[key]);
    const checked = schema.safeParse((answer[key] as { value?: unknown } | null | undefined)?.value);
    return url && checked.success ? { value: checked.data, url } : undefined;
  };
  // Both ends or neither; undefined when from isn't lower than to.
  const rangeOf = (entry: unknown): GrinderWebRange | undefined => {
    const url = linkOf(entry);
    const checked = rangeSchema.safeParse(entry);
    if (!url || !checked.success) return undefined;
    const published = checked.data;
    const from = publishedToSetting(dial, published.from);
    const to = publishedToSetting(dial, published.to);
    if (from === null || to === null) return { from: null, to: null, published, url };
    return from < to ? { from, to, published, url } : undefined;
  };

  const specs: GrinderWebSpecs = {
    dial: value("dial", dialSchema),
    range: rangeOf(answer.range),
    stepSize: value("stepSize", stepSchema),
    burrType: value("burrType", burrTypeSchema),
    burrSizeMm: value("burrSizeMm", burrSizeSchema),
  };
  for (const key of Object.keys(specs) as Array<keyof GrinderWebSpecs>) if (!specs[key]) delete specs[key];

  const typical = new Map<string, GrinderWebTypical>();
  for (const entry of Array.isArray(answer.typical) ? answer.typical : []) {
    const target = targetSchema.safeParse(entry);
    const row = rangeOf(entry);
    if (!target.success || !row) continue;
    const key = `${target.data.method}/${target.data.style}`;
    if (!typical.has(key) && typical.size < MAX_TYPICAL) typical.set(key, { ...target.data, ...row });
  }
  return { specs, typical: [...typical.values()] };
}

// A failed search isn't a failed job: it answers error, as a bean's does.
export async function lookUpGrinder(ai: AiClient, data: GrinderLookupJobData): Promise<GrinderLookupResult> {
  const started = Date.now();
  try {
    const reply = await respond(ai, buildGrinderRequest(ai.models.web, data));
    const { specs, typical } = parseGrinderReply(reply, data.dial);
    console.log(
      `Grinder lookup: ${Math.round((Date.now() - started) / 1000)} s, ${reply.visited.length} pages seen, ` +
        `found ${[...Object.keys(specs), ...(typical.length ? [`${typical.length} typical`] : [])].join(", ") || "nothing"}`,
    );
    return { specs, typical, sources: webSources(reply.visited, [...Object.values(specs), ...typical], null), error: null };
  } catch (err) {
    return { specs: {}, typical: [], sources: [], error: webFailure(err, started, "Look up this grinder") };
  }
}

export const processGrinderLookup = async (data: GrinderLookupJobData): Promise<GrinderLookupResult> => lookUpGrinder(await resolveAi(data.workspaceId, "web"), data);
