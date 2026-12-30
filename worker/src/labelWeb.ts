// Looking a bean up on the web (docs/api/llm-contract.md §9c, step 2): after
// the label is read, its text (never the photos) goes to a model with the
// web search tool, limited to the roaster's site when its address is known.
// Each value comes with the page it's from, and is kept only when that page
// is one the search really visited (and on the roaster's site, if limited).
import { EMPTY_AI_PROMPT, LABEL_INSTRUCTIONS_INTRO, PROMPT_TEXT, type AiPrompt } from "@barista/shared/aiPrompt";
import { LABEL_WEB_FIELDS, type LabelFields, type LabelReadJobData, type LabelReadResult, type LabelWebFinds } from "@barista/shared/jobs";
import { UnrecoverableError } from "bullmq";
import type OpenAI from "openai";
import type { AiClient } from "./ai/client.js";
import { labelJsonSchema, labelSchema } from "./label.js";
import { respond, type WebReply } from "./llm.js";

// "https://www.onyxcoffeelab.com/x" → "onyxcoffeelab.com"; null if not a web address.
export function hostOf(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(address) ? address : `https://${address}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return host.includes(".") ? host : null;
  } catch {
    return null;
  }
}
const onSite = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

interface Page {
  host: string;
  key: string;
  href: string;
}
// One page, however it was written: `key` is host (no www.), path without
// trailing slashes and query without tracking parameters; `href` the address
// without them or a #fragment. Null if not an http(s) address.
function normalizePage(address: string): Page | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const host = hostOf(url.href);
  if (!host || !/^https?:$/.test(url.protocol)) return null;
  url.hash = "";
  for (const param of [...url.searchParams.keys()]) if (param.startsWith("utm_")) url.searchParams.delete(param);
  return { host, key: `${host}${url.pathname.replace(/\/+$/, "")}${url.search}`, href: url.href };
}

// The page a value names, as the search visited it (the AI may write another
// port or http), and only when it really visited that page, not just its host,
// and on `site` when the search was limited to it. For the bean and the
// grinder lookup.
export function visitedPages(visited: readonly string[], site: string | null = null): (url: unknown) => Page | null {
  const pages = new Map<string, Page>();
  for (const page of visited.map(normalizePage)) if (page && !pages.has(page.key)) pages.set(page.key, page);
  return (url) => {
    const page = pages.get((typeof url === "string" && normalizePage(url)?.key) || "");
    return page && (!site || onSite(page.host, site)) ? page : null;
  };
}

// A web reply's JSON, its values still unchecked.
export function webAnswer(reply: WebReply): Record<string, unknown> {
  if (reply.refusal) throw new Error(`LLM refused: ${reply.refusal}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(reply.text);
  } catch {
    throw new Error("LLM returned invalid JSON");
  }
  if (typeof parsed !== "object" || parsed === null) throw new Error("LLM returned invalid JSON");
  return parsed as Record<string, unknown>;
}

// Logs a failed lookup and says why: a provider that refused web search, or
// one that didn't manage it this time (`button` tries again).
export function webFailure(err: unknown, started: number, button: string): string {
  console.error(`Web lookup failed after ${Math.round((Date.now() - started) / 1000)} s:`, err instanceof Error ? err.message : String(err));
  return err instanceof UnrecoverableError
    ? "The web lookup didn't work: the AI provider or model may not support web search."
    : `The web lookup didn't work this time. Try “${button}” again.`;
}

// The answer: each field null, or { value, url }; value as the label's schema has it.
export function labelWebJsonSchema(processes: readonly string[]): Record<string, unknown> {
  const label = labelJsonSchema(processes) as { properties: Record<string, { anyOf?: unknown[] }> };
  const properties = Object.fromEntries(
    LABEL_WEB_FIELDS.map((field) => {
      const value = label.properties[field]!;
      // Not nullable inside: a value that isn't there is the whole field null.
      const inner = value.anyOf ? value.anyOf[0] : value;
      return [
        field,
        {
          anyOf: [
            { type: "object", additionalProperties: false, required: ["value", "url"], properties: { value: inner, url: { type: "string" } } },
            { type: "null" },
          ],
        },
      ];
    }),
  );
  return { type: "object", additionalProperties: false, required: [...LABEL_WEB_FIELDS], properties };
}

export function webSystemPrompt(prompt: AiPrompt = EMPTY_AI_PROMPT): string {
  const parts = [prompt.overrides.labelWeb || PROMPT_TEXT.labelWeb!];
  if (prompt.labelInstructions) parts.push(`${LABEL_INSTRUCTIONS_INTRO} ${prompt.labelInstructions}`);
  parts.push(PROMPT_TEXT.end!);
  return parts.join(" ");
}

// The site to keep to: the bean's website (the label's, else the form's).
export const siteFor = (fields: LabelFields): string | null => hostOf(fields.website);

export function buildWebRequest(model: string, fields: LabelFields, data: LabelReadJobData, prompt: AiPrompt = EMPTY_AI_PROMPT): OpenAI.Responses.ResponseCreateParamsNonStreaming {
  const site = siteFor(fields);
  // What the label says, without what belongs to one bag.
  const { roastDate: _date, batchNumber: _batch, ...label } = fields;
  const known = Object.fromEntries(Object.entries(label).filter(([, v]) => v !== null));
  const processes = data.processes.length ? data.processes.join(", ") : "none";
  return {
    model,
    instructions: webSystemPrompt(prompt),
    input:
      `The label says: ${JSON.stringify(known)}. Processes to choose from: ${processes}.` +
      (site ? ` Search only the roaster's site, ${site}, for this coffee's own product page.` : " Look for the roaster's own product page for this coffee."),
    // How much of each page is read: the workspace's labelWebContext.
    tools: [{ type: "web_search", search_context_size: data.webContext ?? "high", ...(site ? { filters: { allowed_domains: [site] } } : {}) }],
    include: ["web_search_call.action.sources"],
    text: { format: { type: "json_schema", name: "bean_web", strict: true, schema: labelWebJsonSchema(data.processes) } },
  };
}

// Each value checked as a label value is; the page must be one the search
// visited (the same page, not just the same host), and on the roaster's site
// when the search was limited to it. A website must be on the roaster's site,
// else on the host of the page it was read from (SEC-83).
export function parseWebReply(reply: WebReply, processes: readonly string[], site: string | null): LabelWebFinds {
  const answer = webAnswer(reply);
  const pageOf = visitedPages(reply.visited, site);
  const shape = labelSchema(processes).shape;
  const finds: Record<string, { value: unknown; url: string }> = {};
  for (const field of LABEL_WEB_FIELDS) {
    const found = answer[field];
    if (typeof found !== "object" || found === null) continue;
    const { value, url } = found as { value?: unknown; url?: unknown };
    const page = pageOf(url);
    if (!page) continue;
    const checked: unknown = shape[field].parse(value ?? null);
    if (field === "website") {
      const own = typeof checked === "string" ? hostOf(checked) : null;
      if (!own || !onSite(own, site ?? page.host)) continue;
    }
    if (checked !== null) finds[field] = { value: checked, url: page.href };
  }
  // A process that matched isn't repeated as text.
  if (finds.processName) delete finds.processText;
  return finds as LabelWebFinds;
}

// The pages listed under the form's AI card, to look for what wasn't picked
// out (docs/api/bean-label.md §4d): those a value came from first, then the
// rest the search visited or cited, once each (no tracking parameters or
// #fragment), on the roaster's site when the search was limited to it.
export const WEB_SOURCES_MAX = 8;
export function webSources(visited: readonly string[], finds: Readonly<Record<string, { url: string } | undefined>> | ReadonlyArray<{ url: string }>, site: string | null): string[] {
  const found = Object.values(finds).flatMap((f) => (f ? [f.url] : []));
  const pages = new Map<string, string>();
  for (const address of [...found, ...visited]) {
    const page = normalizePage(address);
    if (!page || (site && !onSite(page.host, site))) continue;
    if (!pages.has(page.key)) pages.set(page.key, page.href);
    if (pages.size === WEB_SOURCES_MAX) break;
  }
  return [...pages.values()];
}

export async function lookUpBean(ai: AiClient, fields: LabelFields, data: LabelReadJobData, prompt: AiPrompt): Promise<Pick<LabelReadResult, "web" | "webSources">> {
  const started = Date.now();
  const reply = await respond(ai, buildWebRequest(ai.models.web, fields, data, prompt));
  const site = siteFor(fields);
  const web = parseWebReply(reply, data.processes, site);
  const sources = webSources(reply.visited, web, site);
  // One line per lookup, to see why one finds nothing (where it looked, how long).
  console.log(
    `Web lookup: ${Math.round((Date.now() - started) / 1000)} s, ${site ? `on ${site}` : "any site"}, ` +
      `${reply.visited.length} pages seen, found ${Object.keys(web).join(", ") || "nothing"}`,
  );
  return { web, webSources: sources };
}
