import { randomUUID } from "node:crypto";
import { aiChatMessages, aiChats, beans, brewers, brewLogs, grinders, recipes, recipeSteps, users, workspaces, type ChatProposal } from "@barista/shared/schema";
import type { ChatStreamEvent } from "@barista/shared/jobs";
import { PLAIN_DIAL, type Dial } from "@barista/shared/grindDial";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiClient } from "../src/ai/client.js";
import { resolveAi } from "../src/ai/resolve.js";
import { chatTurns, processChatReply, type ChatPublisher } from "../src/chat.js";
import { checkProposal, checkProposals, proposalFilter, refTable, splitProposals, type RefTable } from "../src/chatProposals.js";
import { db } from "../src/db.js";
import { streamReply } from "../src/llm.js";

vi.mock("../src/llm.js", async (importOriginal) => ({ ...(await importOriginal<typeof import("../src/llm.js")>()), streamReply: vi.fn() }));
vi.mock("../src/ai/resolve.js", () => ({ resolveAi: vi.fn() }));
const stream = vi.mocked(streamReply);
vi.mocked(resolveAi).mockResolvedValue({ provider: "openai", apiKey: "k", models: { main: "m", vision: "m", web: "m" } } as unknown as AiClient);

const block = (json: object) => "```proposal\n" + JSON.stringify(json) + "\n```";

describe("proposalFilter", () => {
  const run = (pieces: string[]) => {
    const out: string[] = [];
    const f = proposalFilter((t) => out.push(t));
    pieces.forEach((p) => f.add(p));
    f.end();
    return out.join("");
  };
  it("passes text on and holds back a proposal block, even split across pieces", () => {
    expect(run(["Grind finer.\n\n``", "`prop", 'osal\n{"kind":', '"brew"}\n```'])).toBe("Grind finer.");
  });
  it("lets go of backticks that turn out not to start a proposal", () => {
    expect(run(["Use `code` and ``", "`js\nx\n```"])).toBe("Use `code` and ```js\nx\n```");
    expect(run(["ends with ``"])).toBe("ends with ``");
  });
});

describe("splitProposals", () => {
  it("takes the blocks out of the text, and reads one cut off at the end", () => {
    const { text, blocks } = splitProposals(`Try this.\n\n${block({ a: 1 })}\n\n${"```proposal\n"}{"b":2}`);
    expect(text).toBe("Try this.");
    expect(blocks).toEqual([{ a: 1 }, { b: 2 }]);
  });
  it("leaves out a block that isn't JSON", () => {
    expect(splitProposals("Hi\n```proposal\nnot json\n```").blocks).toEqual([]);
  });
});

describe("checkProposal", () => {
  const refs: RefTable = new Map([
    [
      "a1",
      {
        kind: "brew",
        id: "brew1",
        label: "Brew",
        bean: { id: "bean1", label: "Onyx Guji" },
        recipe: { id: "rec1", label: "House V60" },
        brewer: { id: "v60", label: "V60", kind: "filter" },
        grinder: { id: "g1", label: "C40", min: 0, max: 40, dialStyle: "plain" },
      },
    ],
    ["a2", { kind: "recipe", id: "rec2", label: "Espresso", recipe: { id: "rec2", label: "Espresso" }, brewer: { id: "lm", label: "Linea", kind: "espresso" } }],
    ["a3", { kind: "bean", id: "bean2", label: "Kenya", bean: { id: "bean2", label: "Kenya" } }],
  ]);
  const why = { title: "One finer", why: "It was sour." };

  it("reads a brew from an attached brew, rounding and leaving out what doesn't apply", () => {
    expect(checkProposal({ kind: "brew", ...why, from: "a1", bean: "a3", grindSetting: 18.456, tempC: 95.04, ratio: 16.666 }, refs)).toEqual({
      kind: "brew",
      ...why,
      state: "open",
      beanId: "bean2",
      beanLabel: "Kenya",
      recipeId: "rec1",
      recipeLabel: "House V60",
      grinderId: "g1",
      grinderLabel: "C40",
      grindSetting: 18.46,
      tempC: 95,
      ratio: 16.67,
    });
    // Off the dial, no grinder, a ratio the method doesn't brew at.
    expect(checkProposal({ kind: "brew", ...why, from: "a1", grindSetting: 55 }, refs)).toMatchObject({ grindSetting: null, grinderId: null, beanId: "bean1" });
    expect(checkProposal({ kind: "brew", ...why, recipe: "a2", grindSetting: 10, ratio: 16 }, refs)).toMatchObject({ recipeId: "rec2", grindSetting: null, ratio: null });
    expect(checkProposal({ kind: "brew", ...why, recipe: "a2", ratio: 2 }, refs)).toMatchObject({ ratio: 2 });
  });
  it("drops one naming what isn't attached, or of the wrong kind, or with nothing in it", () => {
    expect(checkProposal({ kind: "brew", ...why, from: "a9", tempC: 94 }, refs)).toBeNull();
    expect(checkProposal({ kind: "brew", ...why, from: "a3", tempC: 94 }, refs)).toBeNull();
    expect(checkProposal({ kind: "brew", ...why, bean: "a2" }, refs)).toBeNull();
    expect(checkProposal({ kind: "brew", ...why }, refs)).toBeNull();
    expect(checkProposal({ kind: "brew", ...why, tempC: 140 }, refs)).toBeNull();
    expect(checkProposal({ kind: "teleport", ...why }, refs)).toBeNull();
  });
  it("reads a recipe change, from a recipe or a brew's recipe", () => {
    expect(checkProposal({ kind: "recipeChange", ...why, recipe: "a1", changes: { targetTempC: 93.25, steps: [{ stepType: "bloom", durationSec: 45, targetWaterGrams: 45 }] } }, refs)).toEqual({
      kind: "recipeChange",
      ...why,
      state: "open",
      recipeId: "rec1",
      recipeLabel: "House V60",
      changes: { targetTempC: 93.3, steps: [{ stepType: "bloom", label: null, durationSec: 45, targetWaterGrams: 45, targetTempC: null, pressureBar: null, flowRate: null }] },
    });
    // The kettle, pour style and notes only when written: left out keeps the old step's.
    const kettle = checkProposal({ kind: "recipeChange", ...why, recipe: "a1", changes: { steps: [
      { stepType: "wait", durationSec: 20, kettleSetC: 91.96, noteBefore: " Open switch ", noteAfter: null },
      { stepType: "pour", durationSec: 30, targetWaterGrams: 145, pourStyle: "laminar", pourRateGs: 3 },
    ] } }, refs);
    expect(kettle?.kind === "recipeChange" && kettle.changes.steps).toEqual([
      { stepType: "wait", label: null, durationSec: 20, targetWaterGrams: null, targetTempC: null, pressureBar: null, flowRate: null, kettleSetC: 92, noteBefore: "Open switch", noteAfter: null },
      { stepType: "pour", label: null, durationSec: 30, targetWaterGrams: 145, targetTempC: null, pressureBar: null, flowRate: null, pourStyle: "laminar", pourRateGs: 3 },
    ]);
    expect(checkProposal({ kind: "recipeChange", ...why, recipe: "a1", changes: { steps: [{ stepType: "pour", durationSec: 30, targetWaterGrams: 145, pourStyle: "waterfall" }] } }, refs)).toBeNull();
    expect(checkProposal({ kind: "recipeChange", ...why, recipe: "a3", changes: { targetTempC: 93 } }, refs)).toBeNull();
    expect(checkProposal({ kind: "recipeChange", ...why, recipe: "a2", changes: {} }, refs)).toBeNull();
    expect(checkProposal({ kind: "recipeChange", ...why, recipe: "a2", changes: { expectedFinishMinSec: 40, expectedFinishMaxSec: 30 } }, refs)).toBeNull();
    expect(checkProposal({ kind: "recipeChange", ...why, recipe: "a2", changes: { steps: [{ stepType: "dance" }] } }, refs)).toBeNull();
  });
  it("STEP-TEMPS-24: a pour temp on a step that doesn't pour becomes its kettle setting, unless it has one or it's espresso", () => {
    const temps = (p: ReturnType<typeof checkProposal>) => {
      const steps = p?.kind === "recipeChange" ? p.changes.steps : p?.kind === "newRecipe" ? p.recipe.steps : undefined;
      return steps?.map((s) => [s.targetTempC, s.kettleSetC]);
    };
    const steps = [
      { stepType: "bloom", durationSec: 30, targetWaterGrams: 45, targetTempC: 85 },
      { stepType: "wait", durationSec: 20, targetTempC: 90.04 },
      { stepType: "swirl", durationSec: 5, targetTempC: 90, kettleSetC: 92 },
      { stepType: "wait", durationSec: 20 }, // still keeps the old step's
    ];
    expect(temps(checkProposal({ kind: "recipeChange", ...why, recipe: "a1", changes: { steps } }, refs))).toEqual([[85, undefined], [null, 90], [null, 92], [null, undefined]]);
    expect(temps(checkProposal({ kind: "newRecipe", ...why, recipe: { name: "New", targetDoseGrams: 15, steps } }, refs))).toEqual([[85, undefined], [null, 90], [null, 92], [null, undefined]]);
    const shot = [{ stepType: "prep", label: "Flush", targetTempC: 95 }, { stepType: "soak", durationSec: 5, targetTempC: 91 }, { stepType: "pressure", durationSec: 20, pressureBar: 9, targetTempC: 93 }];
    const espresso = [[null, undefined], [null, undefined], [93, undefined]];
    expect(temps(checkProposal({ kind: "recipeChange", ...why, recipe: "a2", changes: { steps: shot } }, refs))).toEqual(espresso);
    expect(temps(checkProposal({ kind: "newRecipe", ...why, basedOn: "a2", recipe: { name: "New", targetDoseGrams: 18, steps: shot } }, refs))).toEqual(espresso);
  });
  it("reads a new recipe, on what it's based on's brewer or none", () => {
    expect(checkProposal({ kind: "newRecipe", ...why, basedOn: "a2", recipe: { name: "Turbo", targetDoseGrams: 18, expectedYieldGrams: 54 } }, refs)).toMatchObject({
      brewerId: "lm",
      brewerLabel: "Linea",
      recipe: { name: "Turbo", targetDoseGrams: 18, expectedYieldGrams: 54 },
    });
    expect(checkProposal({ kind: "newRecipe", ...why, recipe: { name: "Iced", targetDoseGrams: 20 } }, refs)).toMatchObject({ brewerId: null });
    expect(checkProposal({ kind: "newRecipe", ...why, recipe: { name: "No dose" } }, refs)).toBeNull();
    expect(checkProposal({ kind: "newRecipe", ...why, basedOn: "a3", recipe: { name: "X", targetDoseGrams: 15 } }, refs)).toBeNull();
  });
  it("flags steps that don't hold up, without dropping the proposal (@barista/shared/recipeChecks)", () => {
    // A saved recipe that already pours short of its water: not the proposal's doing.
    const current = {
      targetWaterGrams: 300,
      expectedFinishMinSec: 180,
      expectedFinishMaxSec: 210,
      steps: [{ stepType: "bloom" as const, durationSec: 40, targetWaterGrams: 50 }, { stepType: "pour" as const, durationSec: 140, targetWaterGrams: 280 }],
    };
    const withCurrent: RefTable = new Map([["a1", { kind: "recipe", id: "rec3", label: "V60", recipe: { id: "rec3", label: "V60", current }, brewer: { id: "v60", label: "V60", kind: "filter" } }]]);
    const rushed = [
      { stepType: "bloom", durationSec: 11, targetWaterGrams: 50 },
      { stepType: "wait", durationSec: 22 },
      { stepType: "pour", durationSec: 11, targetWaterGrams: 200 },
      { stepType: "wait", durationSec: 22 },
      { stepType: "pour", durationSec: 11, targetWaterGrams: 300 },
      { stepType: "wait", durationSec: 22 },
    ];
    expect(checkProposal({ kind: "recipeChange", ...why, recipe: "a1", changes: { targetTempC: 92 } }, withCurrent)).not.toHaveProperty("warnings");
    expect(checkProposal({ kind: "recipeChange", ...why, recipe: "a1", changes: { steps: rushed } }, withCurrent)).toMatchObject({
      kind: "recipeChange",
      warnings: ["Step 3 pours 150 g in 11 s (13.6 g/s), faster than a kettle pours.", "The steps end at 1:39, well before the target finish (3:00–3:30)."],
    });
    // The window moved to fit: checked against the recipe's own steps.
    expect(checkProposal({ kind: "recipeChange", ...why, recipe: "a1", changes: { expectedFinishMinSec: 170, expectedFinishMaxSec: 200 } }, withCurrent)).toMatchObject({
      warnings: ["The steps pour to 280 g, but the recipe's water is 300 g."],
    });
    expect(checkProposal({ kind: "newRecipe", ...why, basedOn: "a1", recipe: { name: "Rushed", targetDoseGrams: 20, targetWaterGrams: 320, steps: rushed } }, withCurrent)).toMatchObject({
      kind: "newRecipe",
      warnings: ["Step 3 pours 150 g in 11 s (13.6 g/s), faster than a kettle pours.", "The steps pour to 300 g, but the recipe's water is 320 g."],
    });
  });
  it("keeps experiment: true on recipe proposals only (chat.md §12)", () => {
    const refs: RefTable = new Map([["a1", { kind: "recipe", id: "rec3", label: "V60", recipe: { id: "rec3", label: "V60" }, brewer: { id: "v60", label: "V60", kind: "filter" } }]]);
    const steps = [{ stepType: "bloom", durationSec: 40, targetWaterGrams: 50, targetTempC: 55 }];
    const change = { kind: "recipeChange", ...why, recipe: "a1", changes: { steps } };
    expect(checkProposal({ ...change, experiment: true }, refs)).toMatchObject({ kind: "recipeChange", experiment: true });
    expect(checkProposal({ kind: "newRecipe", ...why, recipe: { name: "Cool bloom", targetDoseGrams: 20 }, experiment: true }, refs)).toMatchObject({ kind: "newRecipe", experiment: true });
    for (const flag of [false, "true", 1, null]) expect(checkProposal({ ...change, experiment: flag }, refs)).not.toHaveProperty("experiment");
    expect(checkProposal(change, refs)).not.toHaveProperty("experiment");
    expect(checkProposal({ kind: "brew", ...why, tempC: 92, experiment: true }, refs)).not.toHaveProperty("experiment");
  });
  it("keeps at most 3", () => {
    expect(checkProposals(Array.from({ length: 5 }, () => ({ kind: "brew", ...why, tempC: 94 })), refs)).toHaveLength(3);
  });
});

describe("refTable and processChatReply", () => {
  let workspaceId: string;
  let chatId: string;
  let replyId: string;
  let ids: { bean: string; brewer: string; recipe: string; grinder: string; brew: string };
  let events: ChatStreamEvent[];
  const publisher: ChatPublisher = { publish: async (_id, event) => void events.push(event) };

  beforeEach(async () => {
    stream.mockReset();
    events = [];
    workspaceId = randomUUID();
    ids = { bean: randomUUID(), brewer: randomUUID(), recipe: randomUUID(), grinder: randomUUID(), brew: randomUUID() };
    await db.insert(workspaces).values({ id: workspaceId, name: "W", slug: workspaceId });
    await db.insert(beans).values({ id: ids.bean, workspaceId, roasterName: "Onyx", beanName: "Guji" });
    await db.insert(brewers).values({ id: ids.brewer, workspaceId, name: "V60", kind: "filter" });
    await db.insert(recipes).values({ id: ids.recipe, workspaceId, name: "House V60", brewerId: ids.brewer, targetDoseGrams: 15, targetWaterGrams: 250 });
    await db.insert(grinders).values({ id: ids.grinder, workspaceId, name: "C40", settingMin: 0, settingMax: 40 });
    await db.insert(brewLogs).values({ id: ids.brew, workspaceId, beanId: ids.bean, recipeId: ids.recipe, brewerId: ids.brewer, grinderId: ids.grinder, actualDoseGrams: 15, actualTimeSec: 180 });
    const userId = randomUUID();
    chatId = randomUUID();
    replyId = randomUUID();
    await db.insert(users).values({ id: userId, email: `${userId}@example.com`, passwordHash: "x" });
    await db.insert(aiChats).values({ id: chatId, workspaceId, userId, title: "T" });
    await db.insert(aiChatMessages).values([
      { id: randomUUID(), chatId, position: 1, role: "user", content: "Sour?", status: "done", attachments: [{ kind: "brew", id: ids.brew, label: "Brew" }] },
      { id: replyId, chatId, position: 2, role: "assistant", content: "", status: "pending" },
    ]);
  });

  it("reads what a brew ref names from this workspace only", async () => {
    const table = await refTable([{ kind: "bean", id: ids.bean, label: "B" }, { kind: "brew", id: ids.brew, label: "Brew" }], workspaceId);
    expect(table.get("a1")).toMatchObject({ bean: { id: ids.bean, label: "Onyx Guji" } });
    expect(table.get("a2")).toMatchObject({ recipe: { id: ids.recipe }, brewer: { id: ids.brewer, kind: "filter" }, grinder: { id: ids.grinder, min: 0, max: 40 } });
    expect((await refTable([{ kind: "brew", id: ids.brew, label: "Brew" }], randomUUID())).size).toBe(0);
  });

  it("loads the saved recipe and its steps in order, for checking a change", async () => {
    await db.insert(recipeSteps).values([
      { id: randomUUID(), recipeId: ids.recipe, stepOrder: 2, stepType: "pour", durationSec: 60, targetWaterGrams: 250 },
      { id: randomUUID(), recipeId: ids.recipe, stepOrder: 1, stepType: "bloom", durationSec: 40, targetWaterGrams: 45 },
    ]);
    const table = await refTable([{ kind: "recipe", id: ids.recipe, label: "R" }], workspaceId);
    expect(table.get("a1")?.recipe?.current).toEqual({
      targetWaterGrams: 250,
      expectedFinishMinSec: null,
      expectedFinishMaxSec: null,
      steps: [
        { stepType: "bloom", durationSec: 40, targetWaterGrams: 45 },
        { stepType: "pour", durationSec: 60, targetWaterGrams: 250 },
      ],
    });
  });

  it("streams the text without the blocks and saves the proposals on the reply", async () => {
    stream.mockImplementation(async (_ai, request, onText) => {
      expect(JSON.stringify(request.messages[1])).toContain('\\"ref\\":\\"a1\\"');
      onText("Go one finer.\n\n");
      onText(block({ kind: "brew", title: "One finer", why: "Sour.", from: "a1", grindSetting: 17 }));
      onText("\n" + block({ kind: "brew", title: "Bad", why: "x", from: "a7", tempC: 90 }));
      return { refusal: null, usage: null };
    });
    expect(await processChatReply({ messageId: replyId, photos: [] }, publisher)).toEqual({ status: "saved" });
    const streamed = events.flatMap((e) => (e.type === "text" ? [e.text] : [])).join("");
    expect(streamed).toBe("Go one finer.");
    const [row] = await db.select().from(aiChatMessages).where(eq(aiChatMessages.id, replyId));
    expect(row!.content).toBe("Go one finer.");
    expect(row!.proposals).toEqual([
      { kind: "brew", title: "One finer", why: "Sour.", state: "open", beanId: ids.bean, beanLabel: "Onyx Guji", recipeId: ids.recipe, recipeLabel: "House V60", grinderId: ids.grinder, grinderLabel: "C40", grindSetting: 17, tempC: null, ratio: null },
    ]);
  });

  const oneFiner = block({ kind: "brew", title: "One finer", why: "Sour.", from: "a1", grindSetting: 33.6 });
  const savedCards = async () => (await db.select().from(aiChatMessages).where(eq(aiChatMessages.id, replyId)))[0]!.proposals;
  const turns = { dialStyle: "turns" as const, clicksPerTurn: 60 };

  it("GRIND-DIAL-30: a card's setting on a dial with turns is a whole click", async () => {
    await db.update(grinders).set(turns).where(eq(grinders.id, ids.grinder));
    stream.mockImplementation(async (_ai, _request, onText) => {
      onText(oneFiner);
      return { refusal: null, usage: null };
    });
    await processChatReply({ messageId: replyId, photos: [] }, publisher);
    expect(await savedCards()).toMatchObject([{ grinderId: ids.grinder, grindSetting: 34 }]);
  });

  it("GRIND-DIAL-23: a card has no setting when the dial changed while the reply was written", async () => {
    stream.mockImplementation(async (_ai, _request, onText) => {
      await db.update(grinders).set(turns).where(eq(grinders.id, ids.grinder));
      onText(oneFiner);
      return { refusal: null, usage: null };
    });
    await processChatReply({ messageId: replyId, photos: [] }, publisher);
    expect(await savedCards()).toMatchObject([{ title: "One finer", beanId: ids.bean, grinderId: null, grinderLabel: null, grindSetting: null }]);
  });

  it("saves a reply with no proposals as before", async () => {
    stream.mockImplementation(async (_ai, _request, onText) => {
      onText("Hi");
      return { refusal: null, usage: null };
    });
    await processChatReply({ messageId: replyId, photos: [] }, publisher);
    const [row] = await db.select().from(aiChatMessages).where(eq(aiChatMessages.id, replyId));
    expect(row).toMatchObject({ content: "Hi", proposals: null });
  });
});

describe("chatTurns with proposals", () => {
  it("GRIND-DIAL-24, 28: an earlier card's setting has its unit on a dial with turns, and an old one is left out", () => {
    const card = (grindSetting: number): ChatProposal => ({ kind: "brew", title: "T", why: "W", state: "open", beanId: null, beanLabel: null, recipeId: null, recipeLabel: null, grinderId: "g1", grinderLabel: "K6", grindSetting, tempC: null, ratio: null });
    const said = (grindSetting: number, dial: Dial) =>
      chatTurns([{ position: 1, role: "user", status: "done", content: "Hi" }, { position: 2, role: "assistant", status: "done", content: "Try", proposals: [card(grindSetting)] }], 3, [], 0, new Map([["g1", dial]]))[1]!.content;
    const k6: Dial = { ...PLAIN_DIAL, dialStyle: "turns", clicksPerTurn: 60 };
    expect(said(162, k6)).toContain('"grindSetting":162,"tempC":null,"ratio":null,"settingUnit":"clicks from zero"');
    expect(said(2.75, k6)).toContain('"grindSetting":null');
    expect(said(2.75, PLAIN_DIAL)).toContain('"grindSetting":2.75,"tempC":null,"ratio":null,"dismissed":false');
  });

  it("tells the AI what an earlier reply proposed and whether it was dismissed", () => {
    const proposals: ChatProposal[] = [{ kind: "newRecipe", title: "Iced", why: "Hot day.", state: "dismissed", brewerId: null, brewerLabel: null, recipe: { name: "Iced", targetDoseGrams: 20 } }];
    const turns = chatTurns(
      [
        { position: 1, role: "user", status: "done", content: "Hi" },
        { position: 2, role: "assistant", status: "done", content: "Try this.", proposals },
      ],
      3,
    );
    expect(turns[1]!.content).toContain("Try this.\n\n[Shown as proposal cards with this reply:");
    expect(turns[1]!.content).toContain('"dismissed":true');
    expect(turns[1]!.content).not.toContain('"state"');
  });
});
