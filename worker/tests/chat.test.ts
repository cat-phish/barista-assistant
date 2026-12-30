import { randomUUID } from "node:crypto";
import { aiChatMessages, aiChats, beans, brewLogs, grinders, users, workspaces } from "@barista/shared/schema";
import type { ChatStreamEvent } from "@barista/shared/jobs";
import { UnrecoverableError } from "bullmq";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Redis } from "ioredis";
import { config } from "../src/config.js";
import type { AiClient } from "../src/ai/client.js";
import { resolveAi } from "../src/ai/resolve.js";
import { attachedIn, chatTurns, loadAttachments, processChatReply, type ChatPublisher } from "../src/chat.js";
import { db } from "../src/db.js";
import { buildChatRequest, streamReply } from "../src/llm.js";
import { RESEARCH_FINDINGS } from "@barista/shared/research";
import { CHAT_EXPERIMENTS, CHAT_NAME_NOTE, CHAT_PROPOSALS, CHAT_SYSTEM } from "../src/prompt.js";

// Real database, fake LLM.
vi.mock("../src/llm.js", async (importOriginal) => ({ ...(await importOriginal<typeof import("../src/llm.js")>()), streamReply: vi.fn() }));
vi.mock("../src/ai/resolve.js", () => ({ resolveAi: vi.fn() }));
const stream = vi.mocked(streamReply);
vi.mocked(resolveAi).mockResolvedValue({ provider: "openai", apiKey: "k", models: { main: "m", vision: "m", web: "m" } } as unknown as AiClient);

const redis = new Redis(config.redis.url, config.redis.password ? { password: config.redis.password } : {});
afterAll(() => redis.disconnect());

const turn = (position: number, role: "user" | "assistant", status = "done") => ({ position, role, status, content: `m${position}` });

describe("chatTurns", () => {
  it("leaves out failed replies and this reply", () => {
    expect(chatTurns([turn(1, "user"), turn(2, "assistant", "failed"), turn(3, "user"), turn(4, "assistant", "pending")], 4)).toEqual([
      { role: "user", content: "m1" },
      { role: "user", content: "m3" },
    ]);
  });
  it("starts on one of the person's", () => {
    const long = Array.from({ length: 51 }, (_, i) => turn(i + 1, i % 2 ? "assistant" : "user"));
    const turns = chatTurns(long, 52);
    expect(turns[0]).toEqual({ role: "user", content: "m13" });
    expect(turns).toHaveLength(39);
  });
});

describe("chatTurns with photos", () => {
  it("puts each photo on the message it came on", () => {
    const messages = [{ ...turn(1, "user"), id: "a" }, { ...turn(2, "assistant"), id: "b" }, { ...turn(3, "user"), id: "c" }];
    const turns = chatTurns(messages, 4, [{ messageId: "c", base64: "AAA" }]);
    expect(turns[0]).toEqual({ role: "user", content: "m1" });
    expect(turns[2]).toEqual({ role: "user", content: [{ type: "text", text: "m3" }, { type: "image_url", image_url: { url: "data:image/webp;base64,AAA" } }] });
  });
});

describe("attachedIn", () => {
  it("takes each item once, from the turns sent, the latest up to the limit", () => {
    const a = (i: number) => ({ kind: "bean" as const, id: `b${i}`, label: `B${i}` });
    const messages = [
      { ...turn(1, "user"), attachments: Array.from({ length: 25 }, (_, i) => a(i)) },
      { ...turn(2, "assistant", "failed") },
      { ...turn(3, "user"), attachments: [a(24)] },
    ];
    const sent = attachedIn(messages, 4, 20);
    expect(sent).toHaveLength(20);
    expect(sent.at(-1)!.id).toBe("b24");
    expect(sent.filter((x) => x.id === "b24")).toHaveLength(1);
    expect(attachedIn(messages, 1, 20)).toEqual([]);
    expect(attachedIn(messages, 4, 50)).toHaveLength(25);
  });
  it("keeps what was attached before the window of turns sent", () => {
    const period = { kind: "period" as const, id: "p", label: "Brews, last 7 days" };
    const long = Array.from({ length: 60 }, (_, i) => ({ ...turn(i + 1, i % 2 ? "assistant" : "user"), attachments: i === 0 ? [period] : null }));
    expect(chatTurns(long, 61).some((t) => t.content === "m1")).toBe(false);
    expect(attachedIn(long, 61, 20)).toEqual([period]);
  });
});

describe("loadAttachments", () => {
  let workspaceId: string;
  let beanId: string;
  let brewId: string;
  const attach = (kind: "bean" | "brew" | "recipe", id: string) => ({ kind, id, label: "L" });

  beforeEach(async () => {
    workspaceId = randomUUID();
    beanId = randomUUID();
    brewId = randomUUID();
    await db.insert(workspaces).values({ id: workspaceId, name: "W", slug: workspaceId });
    await db.insert(beans).values({ id: beanId, workspaceId, roasterName: "Onyx", beanName: "Guji", country: "Ethiopia", altitudeMasl: 2100 });
    await db.insert(brewLogs).values({ id: brewId, workspaceId, beanId, timestamp: new Date("2026-10-02T08:00:00Z"), actualDoseGrams: 15, actualTimeSec: 180, actualTempC: 94, rating: null });
  });

  it("sends a bean and a brew in full, whatever the workspace hides from analyses", async () => {
    await db.update(workspaces).set({ settings: { aiHidden: ["origin", "temp", "analyzeUnrated", "unratedHistory"] } }).where(eq(workspaces.id, workspaceId));
    const [bean, brew] = await loadAttachments([attach("bean", beanId), attach("brew", brewId)], workspaceId);
    expect(bean).toMatchObject({ kind: "bean", data: { beanName: "Guji", country: "Ethiopia", altitudeMasl: 2100 } });
    expect(brew).toMatchObject({ kind: "brew", data: { bean: { country: "Ethiopia" }, brew: { actualDoseGrams: 15, actualTempC: 94 } } });
  });

  it("sends a chart as its snapshot", async () => {
    const chart = { tab: "beans", title: "Beans by country", note: null, filters: "All time", head: ["Country", "Beans"], rows: [["Kenya", 2]], cut: 4 };
    const [sent] = await loadAttachments([{ kind: "chart", id: randomUUID(), label: "Beans by country", chart }], workspaceId);
    expect(sent).toEqual({ ref: "a1", kind: "chart", label: "Beans by country", data: { insightsTab: "beans", covers: "All time", columns: ["Country", "Beans"], rows: [["Kenya", 2]], rowsLeftOut: 4 } });
  });

  it("marks what's gone or from another workspace as unavailable", async () => {
    const other = randomUUID();
    await db.insert(workspaces).values({ id: other, name: "O", slug: other });
    const seen = await loadAttachments([attach("bean", beanId), attach("recipe", randomUUID())], other);
    expect(seen).toEqual([{ ref: "a1", kind: "bean", label: "L", unavailable: true }, { ref: "a2", kind: "recipe", label: "L", unavailable: true }]);
  });
});

describe("buildChatRequest", () => {
  it("is the conversation, with no schema, and the person's instructions", () => {
    const request = buildChatRequest("m", [{ role: "user", content: "Hi" }], { prompt: { instructions: "Be brief.", labelInstructions: null, overrides: {} }, note: null });
    expect(request.response_format).toBeUndefined();
    expect(request.messages[0]).toEqual({ role: "system", content: `${CHAT_SYSTEM} The barista's own instructions: Be brief. ${CHAT_PROPOSALS} ${CHAT_EXPERIMENTS}` });
    expect(request.messages[1]).toEqual({ role: "user", content: "Hi" });
  });
  it("tells the AI the name the person gave it, quoted, and nothing when unset (auth.md §1)", () => {
    const base = { prompt: { instructions: null, labelInstructions: null, overrides: {} }, note: null };
    const named = String(buildChatRequest("m", [{ role: "user", content: "Hi" }], { ...base, chatName: 'Bo "the bean"' }).messages[0]!.content);
    expect(named).toBe(`${CHAT_SYSTEM} ${CHAT_NAME_NOTE('Bo "the bean"')} ${CHAT_PROPOSALS} ${CHAT_EXPERIMENTS}`);
    expect(named).toContain('They call you "Bo \\"the bean\\"". It\'s only a nickname');
    const unnamed = String(buildChatRequest("m", [{ role: "user", content: "Hi" }], { ...base, chatName: null }).messages[0]!.content);
    expect(unnamed).not.toContain("They call you");
  });
  it("gives the chat the experiment findings, as ideas (llm-contract.md §9e)", () => {
    const system = String(buildChatRequest("m", [{ role: "user", content: "Hi" }]).messages[0]!.content);
    for (const f of RESEARCH_FINDINGS.filter((x) => x.experiment)) expect(system).toContain(f.text);
    expect(system).toContain('"experiment": true');
  });
  it("puts attachments in a user turn ahead of the conversation, not the system prompt", () => {
    const request = buildChatRequest("m", [{ role: "user", content: "Hi" }], undefined, [{ kind: "bean", label: "Guji", data: { beanName: "Guji" } }]);
    expect(String(request.messages[0]!.content)).not.toContain("Guji");
    expect(request.messages[1]!.role).toBe("user");
    expect(String(request.messages[1]!.content)).toContain('[{"kind":"bean","label":"Guji","data":{"beanName":"Guji"}}]');
    expect(request.messages[2]).toEqual({ role: "user", content: "Hi" });
  });
});

describe("processChatReply", () => {
  let chatId: string;
  let replyId: string;
  let workspaceId: string;
  let events: ChatStreamEvent[];
  const publisher: ChatPublisher = { publish: async (_id, event) => void events.push(event) };
  const saved = async () => (await db.select().from(aiChatMessages).where(eq(aiChatMessages.id, replyId)))[0]!;
  const text = () => events.flatMap((e) => (e.type === "text" ? [e.text] : [])).join("");

  beforeEach(async () => {
    stream.mockReset();
    events = [];
    const userId = randomUUID();
    workspaceId = randomUUID();
    chatId = randomUUID();
    replyId = randomUUID();
    await db.insert(users).values({ id: userId, email: `${userId}@example.com`, passwordHash: "x" });
    await db.insert(workspaces).values({ id: workspaceId, name: "W", slug: workspaceId });
    await db.insert(aiChats).values({ id: chatId, workspaceId, userId, title: "T" });
    await db.insert(aiChatMessages).values([
      { id: randomUUID(), chatId, position: 1, role: "user", content: "Why sour?", status: "done" },
      { id: replyId, chatId, position: 2, role: "assistant", content: "", status: "pending" },
    ]);
  });

  it("publishes the reply as it's written and saves it, then ends", async () => {
    stream.mockImplementation(async (_ai, _request, onText) => {
      onText("Grind ");
      onText("finer.");
      return { refusal: null, usage: { promptTokens: 5, completionTokens: 2 } };
    });
    expect(await processChatReply({ messageId: replyId, photos: [] }, publisher)).toEqual({ status: "saved" });
    expect(text()).toBe("Grind finer.");
    expect(events.at(-1)).toEqual({ type: "end" });
    expect(await saved()).toMatchObject({ content: "Grind finer.", status: "done", model: "m", promptTokens: 5, completionTokens: 2 });
    expect(stream.mock.calls[0]![1].messages[1]).toEqual({ role: "user", content: "Why sour?" });
  });

  it("uses the vision model when photos are sent", async () => {
    vi.mocked(resolveAi).mockResolvedValueOnce({ provider: "openai", apiKey: "k", models: { main: "m", vision: "v", web: "m" } } as unknown as AiClient);
    stream.mockImplementation(async (_ai, _request, onText) => {
      onText("A puck");
      return { refusal: null, usage: null };
    });
    const [first] = await db.select({ id: aiChatMessages.id }).from(aiChatMessages).where(and(eq(aiChatMessages.chatId, chatId), eq(aiChatMessages.position, 1)));
    await processChatReply({ messageId: replyId, photos: [{ messageId: first!.id, base64: "AAA" }] }, publisher);
    expect(stream.mock.calls[0]![1].model).toBe("v");
    expect(await saved()).toMatchObject({ model: "v" });
  });

  it("tells the AI the name its person gave it (auth.md §1 chatName)", async () => {
    const [chat] = await db.select({ userId: aiChats.userId }).from(aiChats).where(eq(aiChats.id, chatId));
    await db.update(users).set({ preferences: { chatName: "Bo" } }).where(eq(users.id, chat!.userId));
    stream.mockResolvedValueOnce({ refusal: null, usage: null });
    await processChatReply({ messageId: replyId, photos: [] }, publisher);
    expect(String(stream.mock.calls[0]![1].messages[0]!.content)).toContain('They call you "Bo". It\'s only a nickname');
  });

  it("sends the workspace's number of attachments, the latest", async () => {
    await db.update(workspaces).set({ settings: { chatMaxAttachments: 2 } }).where(eq(workspaces.id, workspaceId));
    const attachments = [0, 1, 2].map((i) => ({ kind: "bean" as const, id: randomUUID(), label: `Bean${i}` }));
    await db.update(aiChatMessages).set({ attachments }).where(and(eq(aiChatMessages.chatId, chatId), eq(aiChatMessages.position, 1)));
    stream.mockResolvedValueOnce({ refusal: null, usage: null });
    await processChatReply({ messageId: replyId, photos: [] }, publisher);
    const data = JSON.stringify(stream.mock.calls[0]![1].messages[1]);
    expect(data).not.toContain("Bean0");
    expect(data).toContain("Bean1");
    expect(data).toContain("Bean2");
  });

  it("keeps what was written when the AI fails part way, and still ends", async () => {
    stream.mockImplementation(async (_ai, _request, onText) => {
      onText("Grind");
      throw new UnrecoverableError("OpenAI rejected the request (400): nope");
    });
    await redis.set(`aicharge:${replyId}`, "{}", "EX", 60);
    expect(await processChatReply({ messageId: replyId, photos: [] }, publisher)).toEqual({ status: "failed" });
    expect(await saved()).toMatchObject({ content: "Grind", status: "failed", error: "The AI service refused the request" });
    expect(await redis.get(`aicharge:${replyId}`)).toBeNull();
    expect(events.at(-1)).toEqual({ type: "end" });
  });

  describe("on a grinder that counts in turns", () => {
    const reply = (text: string) =>
      stream.mockImplementationOnce(async (_ai, _request, onText) => {
        onText(text);
        return { refusal: null, usage: null };
      });
    const sent = () => JSON.stringify(stream.mock.calls[0]![1].messages);
    let grinderId: string;
    beforeEach(async () => {
      grinderId = randomUUID();
      await db.insert(grinders).values({ id: grinderId, workspaceId, name: "1Zpresso JX", dialStyle: "numbers", clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true });
    });

    it("GRIND-DIAL-35, 37: a setting is written the dial's way once, as the reply is saved", async () => {
      reply('Stay at [[grind 34 | 1Zpresso JX]].\n```proposal\n{"kind":"newRecipe","title":"Try it","why":"At [[grind 36 | 1Zpresso JX]]","recipe":{"name":"R","targetDoseGrams":15}}\n```');
      await processChatReply({ messageId: replyId, photos: [] }, publisher);
      expect(text()).toBe("Stay at [[grind 34 | 1Zpresso JX]].");
      expect(await saved()).toMatchObject({ status: "done", content: "Stay at 1.9.1 (34 clicks).", proposals: [{ why: "At 1.8.0 (36 clicks)" }] });
      // The dial's setup changes later: the old reply keeps what it said.
      await db.update(grinders).set({ numbersBackwards: false }).where(eq(grinders.id, grinderId));
      expect((await saved()).content).toBe("Stay at 1.9.1 (34 clicks).");
    });

    it("GRIND-DIAL-36: a reply that fails halfway through a setting keeps nothing of it", async () => {
      stream.mockImplementationOnce(async (_ai, _request, onText) => {
        onText("From [[grind 34 | 1Zpresso JX]] to [[grind 3");
        throw new UnrecoverableError("nope");
      });
      await processChatReply({ messageId: replyId, photos: [] }, publisher);
      expect(await saved()).toMatchObject({ status: "failed", content: "From 1.9.1 (34 clicks) to " });
    });

    it("GRIND-DIAL-38: the AI gets the dial's setup, unless Grinder details is off", async () => {
      reply("Hi");
      await processChatReply({ messageId: replyId, photos: [] }, publisher);
      expect(sent()).toContain("1.9.0 = 33");
      expect(sent()).toContain("[[grind 34 | 1Zpresso JX]]");
      stream.mockClear();
      await db.update(workspaces).set({ settings: { aiHidden: ["grinderDetails"] } }).where(eq(workspaces.id, workspaceId));
      await db.update(aiChatMessages).set({ status: "pending" }).where(eq(aiChatMessages.id, replyId));
      reply("Hi");
      await processChatReply({ messageId: replyId, photos: [] }, publisher);
      expect(sent()).not.toContain("1.9.0 = 33");
      expect(sent()).toContain("[[grind 34 | 1Zpresso JX]]");
    });
  });

  it("treats a refusal or an empty reply as failed", async () => {
    stream.mockResolvedValueOnce({ refusal: null, usage: null });
    expect(await processChatReply({ messageId: replyId, photos: [] }, publisher)).toEqual({ status: "failed" });
    await db.update(aiChatMessages).set({ status: "pending", error: null }).where(eq(aiChatMessages.id, replyId));
    stream.mockResolvedValueOnce({ refusal: "No", usage: null });
    expect(await processChatReply({ messageId: replyId, photos: [] }, publisher)).toEqual({ status: "failed" });
  });

  it("skips a chat that's gone or a reply already finished", async () => {
    await db.update(aiChatMessages).set({ status: "done" }).where(eq(aiChatMessages.id, replyId));
    expect((await processChatReply({ messageId: replyId, photos: [] }, publisher)).status).toBe("skipped");
    await db.delete(aiChats).where(eq(aiChats.id, chatId));
    expect((await processChatReply({ messageId: replyId, photos: [] }, publisher)).status).toBe("skipped");
    expect(stream).not.toHaveBeenCalled();
  });
});
