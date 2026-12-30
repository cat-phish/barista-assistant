import { LABEL_INSTRUCTIONS_INTRO, PROMPT_TEXT } from "@barista/shared/aiPrompt";
import { LABEL_WEB_FIELDS, type LabelFields } from "@barista/shared/jobs";
import { describe, expect, it } from "vitest";
import { WEB_SOURCES_MAX, buildWebRequest, hostOf, labelWebJsonSchema, parseWebReply, webSources, webSystemPrompt } from "../src/labelWeb.js";

const PROCESSES = ["Washed", "Natural"];
const LABEL: LabelFields = {
  roasterName: "Proud Mary Coffee Roasters",
  beanName: "Elida Estate",
  processName: "Natural",
  processText: null,
  country: "Panama",
  region: null,
  producer: null,
  altitudeMasl: null,
  varieties: ["Geisha"],
  species: null,
  flavorProfile: null,
  roastDate: "2026-10-20",
  detailedRoastLevel: null,
  roastLevel: null,
  roastType: null,
  blendType: null,
  decaf: null,
  bagWeightGrams: 250,
  batchNumber: "B12",
  website: "https://proudmarycoffee.com/",
};
const job = { images: [], processes: PROCESSES, requestedBy: "u", lookUp: LABEL };
const reply = (body: unknown, visited: string[] = ["https://proudmarycoffee.com/products/elida"]) => ({ text: JSON.stringify(body), refusal: null, visited });
const none = Object.fromEntries(LABEL_WEB_FIELDS.map((f) => [f, null]));

describe("looking a bean up on the web (docs/api/llm-contract.md §9c)", () => {
  it("searches the roaster's site with the label's text, never the photos or one bag's details", () => {
    expect(hostOf("https://www.proudmarycoffee.com/x")).toBe("proudmarycoffee.com");
    expect(hostOf("javascript:alert(1)")).toBeNull();
    const request = buildWebRequest("test-model", LABEL, job);
    expect(request.tools).toEqual([{ type: "web_search", search_context_size: "high", filters: { allowed_domains: ["proudmarycoffee.com"] } }]);
    expect(request.input).toContain("Elida Estate");
    expect(request.input).toContain("product page");
    expect(request.input).not.toContain("2026-10-20");
    expect(request.input).not.toContain("B12");
    // No website: the whole web.
    expect(buildWebRequest("test-model", { ...LABEL, website: null }, job).tools).toEqual([{ type: "web_search", search_context_size: "high" }]);
    // The workspace's labelWebContext.
    expect(buildWebRequest("test-model", { ...LABEL, website: null }, { ...job, webContext: "low" }).tools).toEqual([{ type: "web_search", search_context_size: "low" }]);
    const schema = labelWebJsonSchema(PROCESSES) as { required: string[] };
    expect(schema.required).not.toContain("roastDate");
    expect(schema.required).not.toContain("batchNumber");
  });

  it("uses the person's label prompt", () => {
    expect(webSystemPrompt()).toBe(`${PROMPT_TEXT.labelWeb} ${PROMPT_TEXT.end}`);
    expect(webSystemPrompt({ instructions: "x", labelInstructions: "Prefer the shop page.", overrides: { labelWeb: "Look it up." } })).toBe(
      `Look it up. ${LABEL_INSTRUCTIONS_INTRO} Prefer the shop page. ${PROMPT_TEXT.end}`,
    );
  });

  it("keeps a value only with a page the search visited, on the roaster's site", () => {
    const page = "https://proudmarycoffee.com/products/elida";
    const finds = parseWebReply(
      reply({
        ...none,
        producer: { value: "Lamastus family", url: page },
        altitudeMasl: { value: 1900, url: page },
        region: { value: "Boquete", url: "https://some-blog.com/elida" }, // never visited
        flavorProfile: { value: "Jasmine, peach", url: "https://shop.example.com/elida" }, // visited, but off the roaster's site
        processName: { value: "Natural", url: page },
        processText: { value: "Natural", url: page },
        bagWeightGrams: { value: -3, url: page }, // not a weight
      }, [page, "https://shop.example.com/elida"]),
      PROCESSES,
      "proudmarycoffee.com",
    );
    expect(finds).toEqual({
      producer: { value: "Lamastus family", url: page },
      altitudeMasl: { value: 1900, url: page },
      processName: { value: "Natural", url: page },
    });
    // Unlimited search: any page it visited, but that page (however written), not just its host.
    // The link is the visited page's, not the AI's way of writing it.
    const cited = "https://www.shop.example.com/elida/?utm_source=openai#:~:text=Boquete";
    expect(parseWebReply(reply({ ...none, region: { value: "Boquete", url: "https://shop.example.com/elida" } }, [cited]), PROCESSES, null)).toEqual({
      region: { value: "Boquete", url: "https://www.shop.example.com/elida/" },
    });
    expect(parseWebReply(reply({ ...none, region: { value: "Boquete", url: "https://shop.example.com/elida" } }, ["https://shop.example.com/"]), PROCESSES, null)).toEqual({});
    expect(parseWebReply(reply({ ...none, region: { value: "Boquete", url: "http://shop.example.com:8080/elida" } }, ["https://shop.example.com/elida"]), PROCESSES, null)).toEqual({
      region: { value: "Boquete", url: "https://shop.example.com/elida" },
    });
  });

  it("fails on a refusal or a reply that isn't JSON", () => {
    expect(() => parseWebReply({ text: "", refusal: "no", visited: [] }, PROCESSES, null)).toThrow(/refused/);
    expect(() => parseWebReply({ text: "nope", refusal: null, visited: [] }, PROCESSES, null)).toThrow(/invalid JSON/);
  });

  it("lists the pages it looked at, those with a find first, once each", () => {
    const page = "https://proudmarycoffee.com/products/elida";
    const finds = { producer: { value: "Lamastus family", url: page }, altitudeMasl: { value: 1900, url: page } };
    const visited = [
      "https://www.proudmarycoffee.com/collections/all",
      `${page}/?utm_source=openai#:~:text=1900`, // the same page, cited
      "https://shop.example.com/elida", // off the roaster's site
      "not a url",
    ];
    expect(webSources(visited, finds, "proudmarycoffee.com")).toEqual([page, "https://www.proudmarycoffee.com/collections/all"]);
    // Unlimited search: any site.
    expect(webSources(visited, {}, null)).toEqual([
      "https://www.proudmarycoffee.com/collections/all",
      `${page}/`,
      "https://shop.example.com/elida",
    ]);
    const many = Array.from({ length: 20 }, (_, i) => `https://proudmarycoffee.com/p/${i}`);
    expect(webSources(many, {}, null)).toHaveLength(WEB_SOURCES_MAX);
  });
});
