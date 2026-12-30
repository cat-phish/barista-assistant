import type { AiDetail } from "@barista/shared/aiDetails";
import { GRIND_DELTAS } from "@barista/shared/jobs";
import { RESEARCH_PREFIX, ownFindingKey, RESEARCH_DRAFT_SYSTEM } from "./prompt.js";
import { RESEARCH_LEVERS, RESEARCH_SCOPES } from "@barista/shared/research";
import { MAX_FINDING_SOURCE, MAX_FINDING_TEXT, MAX_FINDING_TITLE, MAX_RESEARCH_DRAFTS, OWN_EVIDENCE } from "@barista/shared/researchSettings";
import { ANALYSIS_CONFIDENCE, MAX_SUGGESTED_ROUTES, SUGGEST_ALTERNATIVES, type AiRequest, type AlternativeKind, type SuggestedAlternative, type SuggestedRoute } from "@barista/shared/schema";
import { UnrecoverableError } from "bullmq";
import OpenAI from "openai";
import { z } from "zod";
import { completeWithAnthropic, respondWithAnthropic, streamWithAnthropic } from "./ai/anthropic.js";
import { withoutKey, type AiClient } from "./ai/client.js";
import type { BrewContext } from "./context.js";
import { settingFromAi } from "./equipment.js";
import type { BeanReviewContext } from "./beanReview.js";
import type { PeriodContext } from "./periodContext.js";
import { INSTRUCTIONS_INTRO, LOCKED_SECTIONS, NOTE_INTRO } from "@barista/shared/aiPrompt";
import { PREFERENCES_SYSTEM, BEAN_REVIEW_SECTIONS, buildChatData, buildChatSystem, buildRecapSystem, customized, toPeriodInput, withTurnsDial, buildSystemPrompt, PROMPT_SECTIONS, promptSections, SUGGEST_SECTIONS, toBeanReviewInput, toLlmInput, grindUnknown, toSuggestInput, typicalGrind, type LlmInput, type PromptCustom, type PromptSection } from "./prompt.js";
import type { SuggestContext } from "./suggestContext.js";
import type { LearnInput } from "./learnPreferences.js";
import { MAX_LEARNED_CHANGES, MAX_PREFERENCE_TEXT, PREFERENCE_CHANGES } from "@barista/shared/aiPreferences";

// The input and system prompt are built in prompt.ts; the schema and its
// checks are here (docs/api/llm-contract.md §9). PROMPT_VERSION (prompt.ts)
// is stored with each analysis; bump it when any of them change.
export { PROMPT_VERSION } from "./prompt.js";

export const BREW_ANALYSIS_JSON_SCHEMA = {
  type: "object",
  properties: {
    reasoning: {
      type: "string",
      description: "A concise 1-2 sentence diagnosis of extraction quality and why adjustments are needed.",
    },
    nextStep: {
      type: "string",
      description: "The one concrete thing to do on the next brew, in plain words (at most 140 characters).",
    },
    confidence: {
      type: "string",
      enum: [...ANALYSIS_CONFIDENCE],
      description: "How sure the suggestion is: low with vague notes, no comparable brew, or measurements that look wrong.",
    },
    suggestedGrindDelta: {
      type: "string",
      enum: [...GRIND_DELTAS],
    },
    suggestedTempDelta: {
      type: "number",
      description: "Suggested change in Celsius (e.g., -1.5, 0, 2.0).",
    },
    suggestedRpmDelta: {
      type: ["integer", "null"],
      description: "Change in grinder speed (RPM) for a variable-speed grinder; null otherwise or to keep the speed.",
    },
    suggestedDoseDelta: {
      type: ["number", "null"],
      description: "Espresso only: change in dose in grams (e.g., 0.5, -1); null for other brews or to keep the dose.",
    },
    suggestedYieldDelta: {
      type: ["number", "null"],
      description: "Espresso only: change in shot weight (beverage out) in grams (e.g., 4, -3); null for other brews or to keep it.",
    },
  },
  required: ["reasoning", "nextStep", "confidence", "suggestedGrindDelta", "suggestedTempDelta", "suggestedRpmDelta", "suggestedDoseDelta", "suggestedYieldDelta"],
  additionalProperties: false,
} as const;

const MAX_TEMP_DELTA_C = 10;
const MAX_DOSE_DELTA_G = 5;
const MAX_YIELD_DELTA_G = 30;

// Grams to the column's 1 decimal, within ±max (outside fails the attempt).
const gramsDelta = (max: number) =>
  z
    .number()
    .transform((n) => Math.round(n * 10) / 10)
    .refine((n) => Math.abs(n) <= max, `must be within ±${max} g`)
    .nullable();

// Strict mode should guarantee the shape; validate anyway (§9). Temp delta is
// rounded to the column's 1 decimal; out-of-range values fail the attempt.
const MAX_RPM_DELTA = 1000;
const analysisSchema = z.object({
  reasoning: z.string().trim().min(1).max(2000),
  nextStep: z.string().trim().min(1).max(200), // the column's size; asked for 140
  confidence: z.enum(ANALYSIS_CONFIDENCE),
  suggestedRpmDelta: z.number().int().min(-MAX_RPM_DELTA).max(MAX_RPM_DELTA).nullable(),
  suggestedDoseDelta: gramsDelta(MAX_DOSE_DELTA_G),
  suggestedYieldDelta: gramsDelta(MAX_YIELD_DELTA_G),
  suggestedGrindDelta: z.enum(GRIND_DELTAS),
  suggestedTempDelta: z
    .number()
    .transform((n) => Math.round(n * 10) / 10)
    .refine((n) => Math.abs(n) <= MAX_TEMP_DELTA_C, `must be within ±${MAX_TEMP_DELTA_C} °C`),
});

export type BrewAnalysis = z.infer<typeof analysisSchema>;

// The exact request sent to OpenAI (pure, so tests can check it against §9):
// the compact input, and the prompt sections it needs. `hidden` is what the
// workspace keeps from the AI (Settings → AI); `custom` what the barista
// adds to the prompt (docs/api/auth.md §1c).
export function buildCompletionRequest(
  model: string,
  context: BrewContext,
  hidden: ReadonlySet<AiDetail> = new Set(),
  custom?: PromptCustom,
): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  const input = toLlmInput(context, hidden);
  return {
    model,
    messages: [
      { role: "system", content: buildSystemPrompt(input, PROMPT_SECTIONS, custom) },
      { role: "user", content: JSON.stringify(input) },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "brew_analysis", strict: true, schema: BREW_ANALYSIS_JSON_SCHEMA },
    },
  };
}

// What was sent, as saved with the result (docs/api/analysis.md §8c): read
// back from the input and sections themselves, so it can't drift.
// SEC-22 / S3: what one person wrote or learned for themselves (their
// instructions, section overrides, this request's note, their own research
// findings, and their personal learned preferences & recent votes) is shown
// to every member as a placeholder, not verbatim. Workspace-level findings
// and workspace preferences belong to every member and stay visible.
export const PRIVATE_SHOWN = "[written by the person who asked; not shown to other members]";
function redactedSystem(input: LlmInput, sectionList: PromptSection[], custom: PromptCustom | undefined): string {
  const overrides = custom?.prompt.overrides;
  const privateKeys = new Set((custom?.research?.own ?? []).filter((f) => f.private).map((f) => `research.${ownFindingKey(f)}`));
  return customized(sectionList, custom)
    .filter((s) => s.when(input))
    .map((s) => {
      if (s.key === "instructions") return `${INSTRUCTIONS_INTRO} ${PRIVATE_SHOWN}`;
      if (s.key === "note") return `${NOTE_INTRO} ${PRIVATE_SHOWN}`;
      if (privateKeys.has(s.key)) return `${RESEARCH_PREFIX} (own.private) ${PRIVATE_SHOWN}`;
      if (overrides && Object.hasOwn(overrides, s.key) && overrides[s.key] && !LOCKED_SECTIONS.includes(s.key)) {
        return PRIVATE_SHOWN;
      }
      return s.text;
    })
    .join(" ");
}
function redactedInput(raw: Record<string, unknown>): Record<string, unknown> {
  const prefs = raw.preferences;
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) return raw;
  const nextPrefs: Record<string, unknown> = { ...(prefs as Record<string, unknown>) };
  if (Array.isArray(nextPrefs.mine) && nextPrefs.mine.length > 0) {
    nextPrefs.mine = [PRIVATE_SHOWN];
  }
  if (Array.isArray(nextPrefs.recentVotes) && nextPrefs.recentVotes.length > 0) {
    nextPrefs.recentVotes = [PRIVATE_SHOWN];
  }
  return { ...raw, preferences: nextPrefs };
}
// A person's own finding's key in the saved sections is the same for all of
// them, so other members can't tell which (or how many) were used (SEC-04).
export const PRIVATE_FINDING_SECTION = "research.own.private";
function redactedSections(sections: string[], custom: PromptCustom | undefined): string[] {
  const privateKeys = new Set((custom?.research?.own ?? []).filter((f) => f.private).map((f) => `research.${ownFindingKey(f)}`));
  return [...new Set(sections.map((k) => (privateKeys.has(k) ? PRIVATE_FINDING_SECTION : k)))];
}
function sent(input: LlmInput, sectionList: PromptSection[], custom?: PromptCustom): AiRequest {
  const sections = promptSections(input, sectionList, custom);
  return {
    sections: redactedSections(sections, custom),
    system: redactedSystem(input, sectionList, custom),
    input: redactedInput(JSON.parse(JSON.stringify(input)) as Record<string, unknown>),
  };
}
export function analysisSent(context: BrewContext, hidden: ReadonlySet<AiDetail> = new Set(), custom?: PromptCustom): AiRequest {
  return sent(toLlmInput(context, hidden), PROMPT_SECTIONS, custom);
}
export function suggestionSent(context: SuggestContext, hidden: ReadonlySet<AiDetail> = new Set(), custom?: PromptCustom): AiRequest {
  return sent(toSuggestInput(context, hidden), SUGGEST_SECTIONS, custom);
}

export type LlmMessage = { content?: string | null; refusal?: string | null } | undefined;

// Turns the model's reply into what the schema says, or throws (which makes
// BullMQ retry the job).
export function parseMessage<T extends z.ZodType>(message: LlmMessage, schema: T): z.infer<T> {
  if (message?.refusal) throw new Error(`LLM refused: ${message.refusal}`);
  if (!message?.content) throw new Error("LLM returned an empty response");

  let parsed: unknown;
  try {
    parsed = JSON.parse(message.content);
  } catch {
    throw new Error("LLM returned invalid JSON");
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`LLM response failed validation: ${result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  return result.data;
}

export function parseAnalysisMessage(message: LlmMessage): BrewAnalysis {
  return parseMessage(message, analysisSchema);
}

export async function analyzeWithLlm(ai: AiClient, context: BrewContext, hidden: ReadonlySet<AiDetail> = new Set(), custom?: PromptCustom): Promise<BrewAnalysis> {
  return (await requestAnalysis(ai, context, hidden, custom)).analysis;
}

// The analysis plus what it cost, for the eval script (src/eval.ts).
export type Usage = { promptTokens: number; completionTokens: number } | null;
export interface AnalysisRun {
  analysis: BrewAnalysis;
  usage: Usage;
}

function safeError(err: unknown, ai: AiClient): unknown {
  if (err instanceof Error) err.message = withoutKey(err.message, ai.apiKey);
  return err;
}

export async function complete(ai: AiClient, request: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming): Promise<{ message: LlmMessage; usage: Usage }> {
  if (ai.provider === "anthropic") return completeWithAnthropic(ai, request);
  let completion: OpenAI.Chat.Completions.ChatCompletion;
  try {
    completion = await ai.openai.chat.completions.create(request);
  } catch (err) {
    // Bad key, unknown model, malformed request: retrying won't help.
    if (err instanceof OpenAI.APIError && err.status !== undefined && [400, 401, 403, 404].includes(err.status)) {
      throw new UnrecoverableError(withoutKey(`OpenAI rejected the request (${err.status}): ${err.message}`, ai.apiKey));
    }
    throw safeError(err, ai); // 429 / 5xx / network: let BullMQ retry with backoff
  }
  const usage = completion.usage ? { promptTokens: completion.usage.prompt_tokens, completionTokens: completion.usage.completion_tokens } : null;
  return { message: completion.choices[0]?.message, usage };
}

// A chat reply (docs/api/llm-contract.md §9e): the system prompt, a user turn
// with the summary and attachments when there are any (data, not
// instructions: SEC-81), then the conversation so far; no schema, since it's
// read as it's written.
type UserContent = OpenAI.Chat.Completions.ChatCompletionUserMessageParam["content"];
export type ChatTurn = { role: "user"; content: UserContent } | { role: "assistant"; content: string };
export function buildChatRequest(model: string, turns: ChatTurn[], custom?: PromptCustom, attached: LlmInput[] = [], summary?: string | null, experiments?: string[] | null, dials?: string[] | null): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  const data = buildChatData(attached, summary, experiments, dials);
  return { model, messages: [{ role: "system", content: buildChatSystem(custom, !!dials) }, ...(data ? [{ role: "user" as const, content: data }] : []), ...turns] };
}

export interface StreamedReply {
  refusal: string | null;
  usage: Usage;
}
export async function streamReply(ai: AiClient, request: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming, onText: (text: string) => void): Promise<StreamedReply> {
  if (ai.provider === "anthropic") return streamWithAnthropic(ai, request, onText);
  let refusal = "";
  let usage: Usage = null;
  try {
    const stream = await ai.openai.chat.completions.create({ ...request, stream: true, stream_options: { include_usage: true } });
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta;
      if (delta?.content) onText(delta.content);
      if (delta?.refusal) refusal += delta.refusal;
      if (chunk.usage) usage = { promptTokens: chunk.usage.prompt_tokens, completionTokens: chunk.usage.completion_tokens };
    }
  } catch (err) {
    if (err instanceof OpenAI.APIError && err.status !== undefined && [400, 401, 403, 404].includes(err.status)) {
      throw new UnrecoverableError(withoutKey(`OpenAI rejected the request (${err.status}): ${err.message}`, ai.apiKey));
    }
    throw safeError(err, ai);
  }
  return { refusal: refusal || null, usage };
}

// A Responses API call (the web lookup, docs/api/llm-contract.md §9c): its
// text, a refusal if there was one, and every web address the search
// visited or cited, so an answer can only point at pages it really saw.
export interface WebReply {
  text: string;
  refusal: string | null;
  visited: string[];
}
export async function respond(ai: AiClient, request: OpenAI.Responses.ResponseCreateParamsNonStreaming): Promise<WebReply> {
  if (ai.provider === "anthropic") return respondWithAnthropic(ai, request);
  let response: OpenAI.Responses.Response;
  try {
    response = await ai.openai.responses.create(request);
  } catch (err) {
    if (err instanceof OpenAI.APIError && err.status !== undefined && [400, 401, 403, 404].includes(err.status)) {
      throw new UnrecoverableError(withoutKey(`OpenAI rejected the request (${err.status}): ${err.message}`, ai.apiKey));
    }
    throw safeError(err, ai);
  }
  const visited: string[] = [];
  let refusal: string | null = null;
  for (const item of response.output) {
    if (item.type === "web_search_call") {
      const action = item.action;
      if (action.type === "search") visited.push(...(action.sources ?? []).map((s) => s.url));
      else if ("url" in action && typeof action.url === "string") visited.push(action.url);
    } else if (item.type === "message") {
      for (const part of item.content) {
        if (part.type === "refusal") refusal = part.refusal;
        else for (const a of part.annotations) if (a.type === "url_citation") visited.push(a.url);
      }
    }
  }
  return { text: response.output_text, refusal, visited };
}

export async function requestAnalysis(ai: AiClient, context: BrewContext, hidden: ReadonlySet<AiDetail> = new Set(), custom?: PromptCustom): Promise<AnalysisRun> {
  const { message, usage } = await complete(ai, buildCompletionRequest(ai.models.main, context, hidden, custom));
  return { analysis: onlyWhatApplies(parseAnalysisMessage(message), context, hidden), usage };
}

// Drops the changes that don't apply to this brew (§9), whatever the model said.
export function onlyWhatApplies(analysis: BrewAnalysis, context: BrewContext, hidden: ReadonlySet<AiDetail>): BrewAnalysis {
  const out = { ...analysis };
  // A speed change only means something on a variable-speed grinder whose speed the AI may see.
  if (!context.brew.grinder?.variableSpeed || hidden.has("rpm")) out.suggestedRpmDelta = null;
  // Dose and shot weight are espresso's levers; a filter brew's ratio comes from its recipe.
  if (context.brew.methodKind !== "espresso") {
    out.suggestedDoseDelta = null;
    out.suggestedYieldDelta = null;
  }
  // A change of nothing is no change.
  if (out.suggestedDoseDelta === 0) out.suggestedDoseDelta = null;
  if (out.suggestedYieldDelta === 0) out.suggestedYieldDelta = null;
  return out;
}

// ---- "Suggest parameters" (docs/api/llm-contract.md §9b) -------------------------

// One route's values (docs/api/analysis.md §8b): each is a different way to
// brew it, the first the main pick.
const ROUTE_JSON_SCHEMA = {
  type: "object",
  properties: {
    label: { type: "string", description: "A few words naming the route, e.g. Longer ratio." },
    why: { type: "string", description: "Why this route, in plain words (at most 140 characters)." },
    findings: { type: "array", items: { type: "string" }, description: "The keys of the research findings it follows, e.g. sourStrong; empty for none." },
    grindSetting: { type: ["number", "null"], description: "The setting on the named grinder's dial; null without one to go on." },
    grindRpm: { type: ["integer", "null"], description: "Grinder speed for a variable-speed grinder; null otherwise." },
    tempC: { type: ["number", "null"], description: "Water temperature in Celsius." },
    ratio: {
      type: ["number", "null"],
      description: "The brew ratio for the batch: (water + ice) / dose, or for espresso shot weight / dose; null to keep the batch's.",
    },
  },
  required: ["label", "why", "findings", "grindSetting", "grindRpm", "tempC", "ratio"],
  additionalProperties: false,
} as const;

export const PARAMETER_SUGGESTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    recap: {
      type: "string",
      description: "2-3 sentences looking back at this coffee: how often and on what it was brewed (history's counts), what worked, and which brews these values lean on (at most 600 characters).",
    },
    reasoning: { type: "string", description: "A concise 1-2 sentence explanation of the routes." },
    nextStep: { type: "string", description: "The one thing to do or watch on this brew, in plain words (at most 140 characters)." },
    confidence: {
      type: "string",
      enum: [...ANALYSIS_CONFIDENCE],
      description: "How sure the values are: low with no comparable brews, vague notes or measurements that look wrong.",
    },
    routes: { type: "array", description: `2-${MAX_SUGGESTED_ROUTES} ways to brew it, the main pick first.`, items: ROUTE_JSON_SCHEMA },
    alternatives: {
      type: "array",
      description: "Something else to try from options, at most one of each kind; empty when there are no options or nothing stands out.",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: [...SUGGEST_ALTERNATIVES] },
          option: { type: "string", description: "The option's ref, e.g. r2." },
          why: { type: "string", description: "Why, in plain words (at most 140 characters)." },
        },
        required: ["kind", "option", "why"],
        additionalProperties: false,
      },
    },
  },
  required: ["recap", "reasoning", "nextStep", "confidence", "routes", "alternatives"],
  additionalProperties: false,
} as const;

const routeSchema = z.object({
  label: z.string().trim().min(1).transform((s) => s.slice(0, 60).trimEnd()),
  why: z.string().trim().min(1).transform((s) => s.slice(0, 300).trimEnd()),
  findings: z.array(z.string().trim()).max(20),
  grindSetting: z
    .number()
    .transform((n) => Math.round(n * 100) / 100)
    .refine((n) => n >= 0 && n < 10000, "must be from 0 to 10000")
    .nullable(),
  grindRpm: z.number().int().min(50).max(5000).nullable(),
  tempC: z
    .number()
    .transform((n) => Math.round(n * 10) / 10)
    .refine((n) => n >= 0 && n <= 100, "must be from 0 to 100 °C")
    .nullable(),
  ratio: z
    .number()
    .transform((n) => Math.round(n * 100) / 100)
    .refine((n) => n > 0 && n < 1000, "must be over 0 and under 1000")
    .nullable(),
});
const suggestionSchema = z.object({
  recap: z.string().trim().min(1).transform((s) => s.slice(0, 600).trimEnd()),
  reasoning: z.string().trim().min(1).max(2000),
  nextStep: z.string().trim().min(1).max(200),
  confidence: z.enum(ANALYSIS_CONFIDENCE),
  // More than asked for is cut, not failed.
  routes: z.array(routeSchema).min(1).transform((r) => r.slice(0, MAX_SUGGESTED_ROUTES)),
  alternatives: z.array(z.object({ kind: z.enum(SUGGEST_ALTERNATIVES), option: z.string().trim(), why: z.string().trim().min(1).max(300) })).max(10),
});
export type ParameterSuggestionResult = z.infer<typeof suggestionSchema>;

export function buildSuggestRequest(
  model: string,
  context: SuggestContext,
  hidden: ReadonlySet<AiDetail> = new Set(),
  custom?: PromptCustom,
): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  const input = toSuggestInput(context, hidden);
  return {
    model,
    messages: [
      { role: "system", content: buildSystemPrompt(input, SUGGEST_SECTIONS, custom) },
      { role: "user", content: JSON.stringify(input) },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "parameter_suggestion", strict: true, schema: PARAMETER_SUGGESTION_JSON_SCHEMA },
    },
  };
}

export function parseSuggestionMessage(message: LlmMessage): ParameterSuggestionResult {
  return parseMessage(message, suggestionSchema);
}

// Ratios a brew can sensibly use: espresso from ristretto to lungo and
// beyond; filter from a cold brew concentrate to a very light pour over.
export const RATIO_RANGE = { espresso: [0.75, 5], filter: [2, 25] } as const;

// What's saved: the routes that apply, the first one's values also as the
// suggestion's own (what older readers use), and the alternatives as the
// rows they name.
export type SuggestionValues = Omit<ParameterSuggestionResult, "alternatives" | "routes"> &
  Pick<SuggestedRoute, "grindSetting" | "grindRpm" | "tempC" | "ratio"> & { routes: SuggestedRoute[]; alternatives: SuggestedAlternative[] };

// The alternatives that name an option sent, of a kind asked, one of each
// kind (the first), with the row's id and name.
export function alternativesThatApply(given: ParameterSuggestionResult["alternatives"], options: SuggestContext["options"]): SuggestedAlternative[] {
  const named = new Map<string, { kind: AlternativeKind; id: string; name: string }>();
  for (const r of options.recipes ?? []) named.set(r.ref, { kind: "recipe", id: r.id, name: `${r.name} (${r.brewer})` });
  for (const b of options.brewers ?? []) named.set(b.ref, { kind: "brewer", id: b.id, name: b.name });
  for (const b of options.beans ?? []) named.set(b.ref, { kind: "bean", id: b.id, name: `${b.bean.roasterName} ${b.bean.beanName}` });
  const out: SuggestedAlternative[] = [];
  for (const a of given) {
    const option = named.get(a.option);
    if (!option || option.kind !== a.kind || out.some((x) => x.kind === a.kind)) continue;
    out.push({ ...option, why: a.why.slice(0, 200) });
  }
  return out;
}

// The research findings a route may name: only those this request's prompt
// held (docs/api/research.md §1f), so a key can't be made up or forged.
export function researchKeysSent(context: SuggestContext, hidden: ReadonlySet<AiDetail>, custom?: PromptCustom): Set<string> {
  const prefix = "research.";
  return new Set(
    promptSections(toSuggestInput(context, hidden), SUGGEST_SECTIONS, custom)
      .filter((k) => k.startsWith(prefix) && k !== "research.own")
      .map((k) => k.slice(prefix.length)),
  );
}

// Drops the values that don't fit the brew being set up, whatever the model
// said, then the routes left the same as an earlier one.
export function onlySuggestionsThatApply(s: ParameterSuggestionResult, context: SuggestContext, hidden: ReadonlySet<AiDetail>, custom?: PromptCustom): SuggestionValues {
  const g = context.grinder;
  const espresso = (context.recipe?.methodKind ?? context.brewer?.kind) === "espresso";
  const [min, max] = espresso ? RATIO_RANGE.espresso : RATIO_RANGE.filter;
  const allowed = researchKeysSent(context, hidden, custom);
  const typical = typicalGrind(context, hidden);
  const fit = (r: ParameterSuggestionResult["routes"][number]): SuggestedRoute => {
    const out: SuggestedRoute = { ...r, findings: [...new Set(r.findings)].filter((k) => allowed.has(k)) };
    // A setting only means something on the grinder chosen, within its dial or the typical range sent.
    out.grindSetting = !g || (grindUnknown(context) && !typical) ? null : settingFromAi(typical ? { ...g, settingMin: typical.from, settingMax: typical.to } : g, out.grindSetting);
    if (!g?.variableSpeed || hidden.has("rpm")) out.grindRpm = null;
    if (hidden.has("temp")) out.tempC = null;
    // A ratio outside what the method brews at is a slip (e.g. 1:2 for a pour
    // over), as is the batch's own: either way the batch keeps its ratio.
    if (out.ratio !== null && (out.ratio < min || out.ratio > max || out.ratio === context.batch.ratio)) out.ratio = null;
    return out;
  };
  const same = (a: SuggestedRoute, b: SuggestedRoute) => a.grindSetting === b.grindSetting && a.grindRpm === b.grindRpm && a.tempC === b.tempC && a.ratio === b.ratio;
  const routes: SuggestedRoute[] = [];
  for (const r of s.routes.map(fit)) if (!routes.some((x) => same(x, r))) routes.push(r);
  const { grindSetting, grindRpm, tempC, ratio } = routes[0]!;
  return {
    recap: s.recap,
    reasoning: s.reasoning,
    nextStep: s.nextStep,
    confidence: s.confidence,
    grindSetting,
    grindRpm,
    tempC,
    ratio,
    routes,
    alternatives: alternativesThatApply(s.alternatives, context.options),
  };
}

export interface SuggestionRun {
  suggestion: SuggestionValues;
  usage: Usage;
}
export async function requestSuggestion(ai: AiClient, context: SuggestContext, hidden: ReadonlySet<AiDetail> = new Set(), custom?: PromptCustom): Promise<SuggestionRun> {
  const { message, usage } = await complete(ai, buildSuggestRequest(ai.models.main, context, hidden, custom));
  return { suggestion: onlySuggestionsThatApply(parseSuggestionMessage(message), context, hidden, custom), usage };
}

// A draft of a bean's Review (docs/api/llm-contract.md §9d).
export const BEAN_REVIEW_JSON_SCHEMA = {
  type: "object",
  properties: {
    review: { type: "string" },
    suggestedRating: { type: "number" },
  },
  required: ["review", "suggestedRating"],
  additionalProperties: false,
} as const;

// A long review is cut rather than failed: the barista edits it anyway.
const beanReviewSchema = z.object({
  review: z.string().trim().min(1).transform((s) => s.slice(0, 2000).trimEnd()),
  suggestedRating: z.number().transform((n) => Math.min(5, Math.max(0.5, Math.round(n * 2) / 2))),
});
export type BeanReviewDraft = z.infer<typeof beanReviewSchema>;

export function buildBeanReviewRequest(
  model: string,
  context: BeanReviewContext,
  hidden: ReadonlySet<AiDetail> = new Set(),
  custom?: PromptCustom,
): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  const input = toBeanReviewInput(context, hidden);
  return {
    model,
    messages: [
      { role: "system", content: buildSystemPrompt(input, BEAN_REVIEW_SECTIONS, custom) },
      { role: "user", content: JSON.stringify(input) },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "bean_review", strict: true, schema: BEAN_REVIEW_JSON_SCHEMA },
    },
  };
}
export function beanReviewSent(context: BeanReviewContext, hidden: ReadonlySet<AiDetail> = new Set(), custom?: PromptCustom): AiRequest {
  return sent(toBeanReviewInput(context, hidden), BEAN_REVIEW_SECTIONS, custom);
}
export function parseBeanReviewMessage(message: LlmMessage): BeanReviewDraft {
  return parseMessage(message, beanReviewSchema);
}
export async function requestBeanReview(ai: AiClient, context: BeanReviewContext, hidden: ReadonlySet<AiDetail> = new Set(), custom?: PromptCustom): Promise<BeanReviewDraft> {
  const { message } = await complete(ai, buildBeanReviewRequest(ai.models.main, context, hidden, custom));
  return parseBeanReviewMessage(message);
}

// A recap's summary (docs/api/llm-contract.md §9f).
export const RECAP_JSON_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    highlights: { type: "array", items: { type: "string" } },
  },
  required: ["summary", "highlights"],
  additionalProperties: false,
} as const;

// Long answers are cut rather than failed.
const recapSchema = z.object({
  summary: z.string().trim().min(1).transform((s) => s.slice(0, 1500).trimEnd()),
  highlights: z
    .array(z.string())
    .transform((list) => list.map((h) => h.trim().slice(0, 200)).filter(Boolean).slice(0, 4)),
});
export type RecapSummary = z.infer<typeof recapSchema>;

export function buildRecapRequest(model: string, context: PeriodContext, hidden: ReadonlySet<AiDetail> = new Set(), custom?: PromptCustom): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  const input = toPeriodInput(context, hidden);
  return {
    model,
    messages: [{ role: "system", content: buildRecapSystem(custom, input) }, { role: "user", content: JSON.stringify(input) }],
    response_format: { type: "json_schema", json_schema: { name: "recap_summary", strict: true, schema: RECAP_JSON_SCHEMA } },
  };
}
export function parseRecapMessage(message: LlmMessage): RecapSummary {
  return parseMessage(message, recapSchema);
}
export async function requestRecapSummary(ai: AiClient, context: PeriodContext, hidden: ReadonlySet<AiDetail> = new Set(), custom?: PromptCustom): Promise<{ summary: RecapSummary; usage: Usage }> {
  const { message, usage } = await complete(ai, buildRecapRequest(ai.models.main, context, hidden, custom));
  return { summary: parseRecapMessage(message), usage };
}

// Learning preferences (docs/api/llm-contract.md §9g).
export const PREFERENCES_JSON_SCHEMA = {
  type: "object",
  properties: {
    changes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          change: { type: "string", enum: [...PREFERENCE_CHANGES] },
          id: { type: ["string", "null"], description: "The line's id from current.mine, for an edit or removal; null for an add." },
          text: { type: ["string", "null"], description: "The line, for an add or edit; null for a removal." },
          basis: { type: "integer", description: "How many brews or votes back it." },
          why: { type: "string" },
          dislikeRef: { type: ["string", "null"], description: "The ref of the dislike (votes or analysisVotes) it comes from; null otherwise." },
        },
        required: ["change", "id", "text", "basis", "why", "dislikeRef"],
        additionalProperties: false,
      },
    },
  },
  required: ["changes"],
  additionalProperties: false,
} as const;

// Long text is cut rather than failed; too many changes are cut to the first.
const learnedSchema = z.object({
  changes: z
    .array(
      z.object({
        change: z.enum(PREFERENCE_CHANGES),
        id: z.string().nullable(),
        text: z.string().nullable().transform((t) => (t === null ? null : t.trim().slice(0, MAX_PREFERENCE_TEXT) || null)),
        basis: z.number().transform((n) => Math.max(0, Math.min(999, Math.round(n)))),
        why: z.string().transform((w) => w.trim().slice(0, 200)),
        dislikeRef: z.string().nullable(),
      }),
    )
    .transform((list) => list.slice(0, MAX_LEARNED_CHANGES)),
});
export type LearnedPreferences = z.infer<typeof learnedSchema>;

export function buildPreferencesRequest(model: string, input: LearnInput): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  return {
    model,
    messages: [
      { role: "system", content: withTurnsDial(PREFERENCES_SYSTEM, input) },
      { role: "user", content: JSON.stringify(input) },
    ],
    response_format: { type: "json_schema", json_schema: { name: "learned_preferences", strict: true, schema: PREFERENCES_JSON_SCHEMA } },
  };
}
export function parsePreferencesMessage(message: LlmMessage): LearnedPreferences {
  return parseMessage(message, learnedSchema);
}
export async function requestLearnedPreferences(ai: AiClient, input: LearnInput): Promise<LearnedPreferences & { usage: Usage }> {
  const { message, usage } = await complete(ai, buildPreferencesRequest(ai.models.main, input));
  return { ...parsePreferencesMessage(message), usage };
}

// Research drafts from text (docs/api/llm-contract.md §9h, research.md §1f).
export const RESEARCH_DRAFT_JSON_SCHEMA = {
  type: "object",
  properties: {
    drafts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "A few words naming the finding." },
          text: { type: "string", description: "The finding as a rule a barista can follow, in plain words; only what the text supports." },
          levers: { type: "array", items: { type: "string", enum: [...RESEARCH_LEVERS] }, description: "What it's about." },
          evidence: { type: "string", enum: [...OWN_EVIDENCE], description: "Only as strong as the text itself claims." },
          scope: { type: "string", enum: [...RESEARCH_SCOPES] },
          source: { type: ["string", "null"], description: "The source as the text names it; null when it names none." },
        },
        required: ["title", "text", "levers", "evidence", "scope", "source"],
        additionalProperties: false,
      },
    },
  },
  required: ["drafts"],
  additionalProperties: false,
} as const;

// Long text is cut rather than failed (the person edits the card anyway);
// too many drafts are cut to the first.
const researchDraftSchema = z.object({
  drafts: z
    .array(
      z.object({
        title: z.string().transform((t) => t.trim().slice(0, MAX_FINDING_TITLE)),
        text: z.string().transform((t) => t.trim().slice(0, MAX_FINDING_TEXT)),
        levers: z.array(z.enum(RESEARCH_LEVERS)),
        evidence: z.enum(OWN_EVIDENCE),
        scope: z.enum(RESEARCH_SCOPES),
        source: z.string().nullable().transform((s) => (s === null ? null : s.trim().slice(0, MAX_FINDING_SOURCE) || null)),
      }),
    )
    .transform((list) => list.slice(0, MAX_RESEARCH_DRAFTS)),
});
export type ResearchDraftAnswer = z.infer<typeof researchDraftSchema>;

export function buildResearchDraftRequest(model: string, text: string): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  return {
    model,
    messages: [
      { role: "system", content: RESEARCH_DRAFT_SYSTEM },
      { role: "user", content: text },
    ],
    response_format: { type: "json_schema", json_schema: { name: "research_drafts", strict: true, schema: RESEARCH_DRAFT_JSON_SCHEMA } },
  };
}
export function parseResearchDraftMessage(message: LlmMessage): ResearchDraftAnswer {
  return parseMessage(message, researchDraftSchema);
}
export async function requestResearchDrafts(ai: AiClient, text: string): Promise<ResearchDraftAnswer & { usage: Usage }> {
  const { message, usage } = await complete(ai, buildResearchDraftRequest(ai.models.main, text));
  return { ...parseResearchDraftMessage(message), usage };
}
