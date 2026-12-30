import { PLAIN_DIAL, publishedToSetting, writeDial, type Dial, type PublishedSetting } from "@barista/shared/grindDial";
import type { GrinderLookupJobData } from "@barista/shared/jobs";
import OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import type { AiClient } from "../src/ai/client.js";
import { buildGrinderRequest, lookUpGrinder, parseGrinderReply } from "../src/grinderWeb.js";

const JX: Dial = { dialStyle: "numbers", clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
const K6: Dial = { dialStyle: "turns", clicksPerTurn: 60, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false };
const PAGE = "https://1zpresso.coffee/grind-setting";
const set = (parts: Partial<PublishedSetting>): PublishedSetting => ({ turns: null, numbers: null, clicks: null, number: null, ...parts });
const none = { dial: null, range: null, stepSize: null, burrType: null, burrSizeMm: null, typical: [] };
const reply = (body: unknown, visited: string[] = [PAGE]) => ({ text: JSON.stringify(body), refusal: null, visited });
const row = (from: PublishedSetting, to: PublishedSetting, more: Record<string, unknown> = {}) => ({ method: "filter", style: null, from, to, url: PAGE, ...more });
const job: GrinderLookupJobData = { workspaceId: "w", name: "1Zpresso JX", burrType: "conical", burrSizeMm: 48, dial: JX, webContext: "medium" };

describe("looking a grinder up on the web (docs/api/llm-contract.md §9c)", () => {
  it("test_GRINDER_DATA_3_sends_only_the_name_burr_type_and_burr_size", () => {
    const request = buildGrinderRequest("test-model", job);
    expect(request.input).toBe('The grinder: {"name":"1Zpresso JX","burrType":"conical","burrSizeMm":48}.');
    expect(request.tools).toEqual([{ type: "web_search", search_context_size: "medium" }]);
    expect(buildGrinderRequest("test-model", { ...job, burrType: null, burrSizeMm: null }).input).toBe('The grinder: {"name":"1Zpresso JX"}.');
    // The rest of the job, its dial, stays out of the whole request.
    expect(buildGrinderRequest("test-model", { ...job, dial: PLAIN_DIAL })).toEqual(request);
  });

  it("test_GRINDER_DATA_9_published_2_3_is_69_clicks_and_2_7_0_on_the_JX", () => {
    const { typical } = parseGrinderReply(reply({ ...none, typical: [row(set({ turns: 2, numbers: 3 }), set({ turns: 3, numbers: 0 }))] }), JX);
    expect(typical).toEqual([
      { method: "filter", style: null, from: 69, to: 90, published: { from: set({ turns: 2, numbers: 3 }), to: set({ turns: 3, numbers: 0 }) }, url: PAGE },
    ]);
    expect(writeDial(JX, typical[0]!.from!)).toBe("2.7.0");
  });

  it.each<[string, Dial, Partial<PublishedSetting>, number | null]>([
    ["turns and clicks", K6, { turns: 2, clicks: 42 }, 162],
    ["half a turn", K6, { turns: 1.5 }, 90],
    ["total clicks", JX, { clicks: 69 }, 69],
    ["turns and clicks on a dial with numbers", JX, { turns: 2, clicks: 9 }, 69],
    ["clicks on a plain dial", PLAIN_DIAL, { clicks: 22 }, 22],
    ["the number on a plain dial", PLAIN_DIAL, { number: 5.5 }, 5.5],
    ["turns on a plain dial, without clicks per turn", PLAIN_DIAL, { turns: 2, numbers: 3 }, null],
    ["numbers on a dial without them", K6, { turns: 2, numbers: 3 }, null],
    ["a number the dial doesn't have", JX, { turns: 2, numbers: 12 }, null],
    ["more clicks than a turn has", K6, { turns: 1, clicks: 90 }, null],
    ["a bare number on a dial with turns", JX, { number: 23 }, null],
    ["past the highest setting", JX, { turns: 900 }, null],
  ])("test_GRINDER_DATA_9_%s", (_, dial, parts, clicks) => {
    expect(publishedToSetting(dial, set(parts))).toBe(clicks);
  });

  it("test_GRINDER_DATA_10_keeps_a_range_as_published_without_clicks_per_turn", () => {
    const body = { ...none, range: { from: set({ clicks: 0 }), to: set({ turns: 4 }), url: PAGE }, typical: [row(set({ turns: 2, numbers: 3 }), set({ turns: 3 }))] };
    const { specs, typical } = parseGrinderReply(reply(body), PLAIN_DIAL);
    expect(typical).toEqual([{ method: "filter", style: null, from: null, to: null, published: { from: set({ turns: 2, numbers: 3 }), to: set({ turns: 3 }) }, url: PAGE }]);
    // One end alone isn't a range.
    expect(specs.range).toMatchObject({ from: null, to: null });
  });

  it("test_GRINDER_DATA_5_specs_with_their_page", () => {
    const at = (value: unknown) => ({ value, url: `${PAGE}/?utm_source=openai#dial` });
    const dial = { clicksPerTurn: null, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
    const { specs } = parseGrinderReply(
      reply({ ...none, dial: at(dial), range: { from: set({ clicks: 0 }), to: set({ turns: 4 }), url: PAGE }, stepSize: at(1), burrType: at("conical"), burrSizeMm: at(48) }),
      JX,
    );
    const url = PAGE; // as the search visited it, not as the AI wrote it
    expect(specs).toEqual({
      dial: { value: JX, url }, // clicks per turn worked out here
      range: { from: 0, to: 120, published: { from: set({ clicks: 0 }), to: set({ turns: 4 }) }, url: PAGE },
      stepSize: { value: 1, url },
      burrType: { value: "conical", url },
      burrSizeMm: { value: 48, url },
    });
    // Clicks and numbers in a turn give the clicks between two numbers.
    const dialOf = (d: object) => parseGrinderReply(reply({ ...none, dial: at({ ...dial, ...d }) }), PLAIN_DIAL).specs.dial?.value;
    expect(dialOf({ clicksPerTurn: 30, clicksPerNumber: null })).toEqual(JX);
    expect(dialOf({ clicksPerTurn: 60, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false })).toEqual(K6);
  });

  it("test_GRINDER_DATA_8_drops_a_page_the_search_did_not_visit_and_links_that_are_not_http", () => {
    const good = row(set({ clicks: 60 }), set({ clicks: 90 }));
    const body = (url: unknown) => ({ ...none, burrSizeMm: { value: 48, url }, typical: [{ ...good, url }] });
    for (const url of ["https://1zpresso.coffee/other", "https://blog.example.com/jx", "javascript:alert(1)", "ftp://1zpresso.coffee/grind-setting", "nope", null, 5]) {
      expect(parseGrinderReply(reply(body(url), [PAGE, "javascript:alert(1)", "ftp://1zpresso.coffee/grind-setting"]), JX)).toMatchObject({ specs: {}, typical: [] });
    }
    // Too long to save with the grinder.
    const long = `https://1zpresso.coffee/${"a".repeat(1000)}`;
    expect(parseGrinderReply(reply(body(long), [long]), JX).typical).toEqual([]);
    expect(parseGrinderReply(reply(body(PAGE)), JX).typical).toHaveLength(1);
  });

  it("drops values of the wrong type or size, and keeps the rest", () => {
    const at = (value: unknown) => ({ value, url: PAGE });
    const ok = row(set({ clicks: 60 }), set({ clicks: 90 }));
    const { specs, typical } = parseGrinderReply(
      reply({
        dial: at({ clicksPerTurn: 1, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false }),
        range: { from: "0", to: set({ clicks: 90 }), url: PAGE },
        stepSize: at(0),
        burrType: at("ghost"),
        burrSizeMm: at(4800),
        typical: [
          row(set({ clicks: -1 }), set({ clicks: 90 })),
          row(set({}), set({})),
          row(set({ clicks: 90 }), set({ clicks: 60 })), // from isn't lower
          { ...ok, style: "moka" }, // not a filter style
          { ...ok, method: "toast" },
          "text",
          ok,
          row(set({ clicks: 10 }), set({ clicks: 20 })), // filter again
          { ...ok, style: "cold_brew" },
        ],
      }),
      JX,
    );
    expect(specs).toEqual({});
    expect(typical.map((t) => [t.method, t.style, t.from, t.to])).toEqual([["filter", null, 60, 90], ["filter", "cold_brew", 60, 90]]);
    expect(parseGrinderReply(reply({ typical: "none" }), JX)).toMatchObject({ specs: {}, typical: [] });
  });

  // The provider stood in, so its reply goes through respond() as a real one does.
  const answering = (create: () => Promise<unknown>) =>
    ({ provider: "openai", apiKey: "sk-secret", models: { main: "m", vision: "m", web: "web-model" }, openai: { responses: { create } } }) as unknown as AiClient;
  const found = (body: unknown) => async () => ({
    output: [{ type: "web_search_call", action: { type: "search", sources: [{ url: "https://shop.example.com/jx" }, { url: PAGE }] } }],
    output_text: JSON.stringify(body),
  });

  it("test_GRINDER_DATA_8_14_lists_the_pages_also_when_nothing_was_found", async () => {
    const some = await lookUpGrinder(answering(found({ ...none, typical: [row(set({ clicks: 60 }), set({ clicks: 90 }))] })), job);
    expect(some).toMatchObject({ specs: {}, typical: [{ from: 60, to: 90 }], sources: [PAGE, "https://shop.example.com/jx"], error: null });
    expect(await lookUpGrinder(answering(found(none)), job)).toEqual({ specs: {}, typical: [], sources: ["https://shop.example.com/jx", PAGE], error: null });
  });

  it("test_GRINDER_DATA_13_says_whether_it_is_not_supported_or_did_not_work", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rejected = new OpenAI.APIError(400, undefined, "web_search is not supported", new Headers());
    expect(await lookUpGrinder(answering(() => Promise.reject(rejected)), job)).toEqual({
      specs: {}, typical: [], sources: [], error: "The web lookup didn't work: the AI provider or model may not support web search.",
    });
    const again = "The web lookup didn't work this time. Try “Look up this grinder” again.";
    expect((await lookUpGrinder(answering(() => Promise.reject(new Error("Connection error."))), job)).error).toBe(again);
    // No answer at all isn't "nothing found".
    expect((await lookUpGrinder(answering(async () => ({ output: [], output_text: "" })), job)).error).toBe(again);
    quiet.mockRestore();
  });
});
