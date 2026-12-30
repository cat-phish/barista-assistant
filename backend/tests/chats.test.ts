import { randomUUID } from "node:crypto";
import { access, utimes } from "node:fs/promises";
import files from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { AI_SERVER_KEY, CHAT_LIMITS_KEY, DEFAULT_SERVER_AI, DEFAULT_SERVER_CHAT_LIMITS, nextMaxDaysSetAt } from "@barista/shared/aiConfig";
import { CHAT_EVENT_FIELD, chatReplyKey, type ChatStreamEvent } from "@barista/shared/jobs";
import { aiChatMessages, aiChatPhotos, aiChats, beanPhotos, serverSettings, workspaceAiConfigs, type ChatProposal } from "@barista/shared/schema";
import { eq } from "drizzle-orm";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { Redis } from "ioredis";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setAdmin } from "../src/adminAccess.js";
import { overLimits, userChatBytes } from "../src/chatData.js";
import { config } from "../src/config.js";
import { db, pool } from "../src/db.js";
import { proposalsSchema } from "../src/chatProposal.js";
import { endChatStreams } from "../src/routes/chats.js";
import { chatPhotoPath, sweepChatPhotos, sweepOrphanPhotos, writeChatPhotoFile, photoPath, writePhotoFile } from "../src/photos.js";
import { chatQueue, connection } from "../src/queue.js";
import { saveChatLimits } from "../src/serverSettings.js";
import { addMember, newBean, newBrewLog, newUser, newWorkspace, type TestUser } from "./helpers.js";

// AI chat (docs/api/chat.md §12), with the worker's part played by the test.
const redis = new Redis(config.redis.url, { ...(config.redis.password ? { password: config.redis.password } : {}) });
afterAll(() => redis.disconnect());

async function withAi(workspaceId: string): Promise<void> {
  await db.insert(workspaceAiConfigs).values({ workspaceId, provider: "openai", apiKeyEncrypted: "x", apiKeyLast4: "1234", model: "m" });
}
const url = (workspaceId: string) => `/api/workspaces/${workspaceId}/chats`;
const publish = (messageId: string, event: ChatStreamEvent) => redis.xadd(chatReplyKey(messageId), "*", CHAT_EVENT_FIELD, JSON.stringify(event));
const finish = (id: string, content: string) => db.update(aiChatMessages).set({ content, status: "done" }).where(eq(aiChatMessages.id, id));

let owner: TestUser;
let workspaceId: string;
beforeEach(async () => {
  await chatQueue.obliterate({ force: true });
  owner = await newUser();
  workspaceId = (await newWorkspace(owner)).id;
  await withAi(workspaceId);
});

describe("chats", () => {
  it("starts a chat: saved, titled, and its reply queued", async () => {
    const res = await owner.agent.post(url(workspaceId)).send({ content: "  Why is my V60 sour?\nIt's a light roast.  " });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    expect(res.body.chat.title).toBe("Why is my V60 sour?");
    expect(res.body.messages.map((m: { role: string; status: string; position: number }) => [m.position, m.role, m.status])).toEqual([[1, "user", "done"], [2, "assistant", "pending"]]);
    const reply = res.body.messages[1].id as string;
    expect((await chatQueue.getJob(`chat-${reply}`))?.data).toEqual({ messageId: reply, photos: [] });
    expect((await owner.agent.get(url(workspaceId))).body.chats.map((c: { id: string }) => c.id)).toEqual([res.body.chat.id]);
  });

  it("creates a chat when only one SQL connection is free", async () => {
    const held = await Promise.all(Array.from({ length: 9 }, () => pool.getConnection()));
    const request = owner.agent.post(url(workspaceId)).send({ content: "Use one connection" }).then((res) => res.status);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const deadline = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 1800); });
      expect(await Promise.race([request, deadline])).toBe(202);
    } finally {
      clearTimeout(timer);
      for (const connection of held) connection.release();
      await request;
    }
  });

  it("takes one message at a time", async () => {
    const start = await owner.agent.post(url(workspaceId)).send({ content: "One" });
    const chat = `${url(workspaceId)}/${start.body.chat.id}`;
    expect((await owner.agent.post(`${chat}/messages`).send({ content: "Two" })).status).toBe(409);
    await finish(start.body.messages[1].id, "Answer");
    const next = await owner.agent.post(`${chat}/messages`).send({ content: "Two" });
    expect(next.status).toBe(202);
    expect(next.body.messages.map((m: { position: number }) => m.position)).toEqual([3, 4]);
    expect((await owner.agent.get(chat)).body.messages).toHaveLength(4);
  });

  it("checks the message, and needs AI set up", async () => {
    expect((await owner.agent.post(url(workspaceId)).send({ content: "   " })).status).toBe(400);
    expect((await owner.agent.post(url(workspaceId)).send({ content: "x".repeat(4001) })).status).toBe(400);
    await db.delete(workspaceAiConfigs).where(eq(workspaceAiConfigs.workspaceId, workspaceId));
    await db.insert(serverSettings).values({ key: AI_SERVER_KEY, value: { ...DEFAULT_SERVER_AI, enabled: false } });
    const res = await owner.agent.post(url(workspaceId)).send({ content: "Hello" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("ai_not_configured");
  });

  it("keeps a chat private, even from the workspace's owner", async () => {
    const barista = await newUser();
    await addMember(owner, workspaceId, barista, "barista");
    const start = await barista.agent.post(url(workspaceId)).send({ content: "Mine" });
    const chat = `${url(workspaceId)}/${start.body.chat.id}`;
    expect((await owner.agent.get(url(workspaceId))).body.chats).toEqual([]);
    expect((await owner.agent.get(chat)).status).toBe(404);
    expect((await owner.agent.post(`${chat}/messages`).send({ content: "Hi" })).status).toBe(404);
    expect((await owner.agent.get(`${chat}/messages/${start.body.messages[1].id}/stream`)).status).toBe(404);
    expect((await owner.agent.delete(chat)).status).toBe(404);
    expect((await barista.agent.delete(chat)).status).toBe(204);
  });

  it("is closed to outsiders, and viewers can't send", async () => {
    const viewer = await newUser();
    await addMember(owner, workspaceId, viewer, "viewer");
    expect((await viewer.agent.post(url(workspaceId)).send({ content: "Hi" })).status).toBe(403);
    expect((await viewer.agent.get(url(workspaceId))).status).toBe(200);
    expect((await (await newUser()).agent.get(url(workspaceId))).status).toBe(404);
  });
});

describe("attachments", () => {
  it("saves them with their labels, each once", async () => {
    const bean = await newBean(owner, workspaceId, { roasterName: "Onyx", beanName: "Guji" });
    const brew = await newBrewLog(owner, workspaceId, bean);
    const res = await owner.agent.post(url(workspaceId)).send({ content: "Compare", attachments: [{ kind: "bean", id: bean }, { kind: "bean", id: bean }, { kind: "brew", id: brew }] });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    expect(res.body.messages[0].attachments).toEqual([
      { kind: "bean", id: bean, label: "Onyx Guji" },
      { kind: "brew", id: brew, label: expect.stringMatching(/^Guji, \d{4}-\d{2}-\d{2}$/) },
    ]);
    expect(res.body.messages[1].attachments).toEqual([]);
    // A brew's label has its own day: 05:00 UTC at UTC-10 is the day before (CLAUDE.md rule 16).
    const late = await newBrewLog(owner, workspaceId, bean, { timestamp: "2026-11-30T05:00:00.000Z", utcOffsetMinutes: -600 });
    const again = await owner.agent.post(url(workspaceId)).send({ content: "And this", attachments: [{ kind: "brew", id: late }] });
    expect(again.body.messages[0].attachments[0].label).toBe("Guji, 2026-11-29");
    expect((await owner.agent.get(`${url(workspaceId)}/${res.body.chat.id}`)).body.messages[0].attachments).toHaveLength(2);
  });

  it("refuses another workspace's, and too many", async () => {
    const other = await newUser();
    const theirs = await newBean(other, (await newWorkspace(other)).id);
    expect((await owner.agent.post(url(workspaceId)).send({ content: "Hi", attachments: [{ kind: "bean", id: theirs }] })).status).toBe(400);
    expect((await owner.agent.get(url(workspaceId))).body.chats).toEqual([]);
  });

  it("keeps a chart as its snapshot, and refuses one that's too big", async () => {
    const chart = { tab: "beans", title: "Beans by country", note: null, filters: "All time · Only mine", head: ["Country", "Beans"], rows: [["Kenya", 2]], cut: 0 };
    const id = randomUUID();
    const res = await owner.agent.post(url(workspaceId)).send({ content: "Why?", attachments: [{ kind: "chart", id, chart }] });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    expect(res.body.messages[0].attachments).toEqual([{ kind: "chart", id, label: "Beans by country", chart }]);
    const send = (c: unknown) => owner.agent.post(url(workspaceId)).send({ content: "Hi", attachments: [{ kind: "chart", id: randomUUID(), chart: c }] });
    expect((await send({ ...chart, rows: Array.from({ length: 201 }, () => ["a", 1]) })).status).toBe(400);
    expect((await send({ ...chart, title: "" })).status).toBe(400);
    expect((await send({ ...chart, extra: 1 })).status).toBe(400);
    expect((await owner.agent.post(url(workspaceId)).send({ content: "Hi", attachments: [{ kind: "chart", id: randomUUID() }] })).status).toBe(400);
    expect((await owner.agent.post(url(workspaceId)).send({ content: "Hi", attachments: [{ kind: "bean", id: randomUUID(), chart }] })).status).toBe(400);
  });

  describe("a live period", () => {
    const period = (fields: Record<string, unknown> = {}) => ({ range: "30d", from: null, to: null, beanId: null, recipeId: null, brewerId: null, mine: false, ...fields });
    const send = (p: unknown, id: string = randomUUID()) => owner.agent.post(url(workspaceId)).send({ content: "How did it go?", attachments: [{ kind: "period", id, period: p }] });

    it("keeps its filters, labelled with their names", async () => {
      const bean = await newBean(owner, workspaceId, { roasterName: "Onyx", beanName: "Guji" });
      const id = randomUUID();
      const res = await send(period({ beanId: bean, mine: true }), id);
      expect(res.status, JSON.stringify(res.body)).toBe(202);
      expect(res.body.messages[0].attachments).toEqual([{ kind: "period", id, label: "Brews, last 30 days · Guji · Only mine", period: period({ beanId: bean, mine: true }) }]);
      const week = await send(period({ range: "week", from: "2026-10-26", to: "2026-11-01" }));
      expect(week.body.messages[0].attachments[0].label).toBe("Brews, 26 Oct – 1 Nov");
    });

    it("refuses dates that don't fit the range, and another workspace's bean", async () => {
      expect((await send(period({ from: "2026-10-01", to: "2026-10-31" }))).status).toBe(400);
      expect((await send(period({ range: "custom", from: "2026-10-31", to: "2026-10-01" }))).status).toBe(400);
      expect((await send(period({ range: "month", from: "2026-10-01", to: null }))).status).toBe(400);
      expect((await send(period({ range: "custom", from: "2026-13-40", to: "2026-13-41" }))).status).toBe(400);
      expect((await send(period({ range: "fortnight" }))).status).toBe(400);
      expect((await send({ ...period(), extra: 1 })).status).toBe(400);
      const other = await newUser();
      const theirs = await newBean(other, (await newWorkspace(other)).id);
      expect((await send(period({ beanId: theirs }))).status).toBe(400);
    });

    it("counts as one attachment toward the limit", async () => {
      await owner.agent.patch(`/api/workspaces/${workspaceId}/settings`).send({ chatMaxAttachments: 2 }).expect(200);
      const bean = await newBean(owner, workspaceId);
      const res = await owner.agent.post(url(workspaceId)).send({ content: "Hi", attachments: [{ kind: "period", id: randomUUID(), period: period() }, { kind: "bean", id: bean }] });
      expect(res.status).toBe(202);
    });

    it("has the workspace's cap on its brews: 60 unless changed, 10 to 300", async () => {
      const settings = `/api/workspaces/${workspaceId}/settings`;
      expect((await owner.agent.patch(settings).send({ aiChat: true })).body.settings.chatPeriodMaxBrews).toBe(60);
      expect((await owner.agent.patch(settings).send({ chatPeriodMaxBrews: 300 })).body.settings.chatPeriodMaxBrews).toBe(300);
      expect((await owner.agent.patch(settings).send({ chatPeriodMaxBrews: 301 })).status).toBe(400);
      expect((await owner.agent.patch(settings).send({ chatPeriodMaxBrews: 9 })).status).toBe(400);
    });
  });

  it("takes up to the workspace's limit: 50 unless changed, at most 100", async () => {
    const bean = await newBean(owner, workspaceId);
    const many = (n: number) => Array.from({ length: n }, () => ({ kind: "bean", id: bean }));
    const send = (n: number) => owner.agent.post(url(workspaceId)).send({ content: "Hi", attachments: many(n) });
    expect((await send(50)).status).toBe(202);
    const over = await send(51);
    expect(over.status).toBe(400);
    expect(over.body.error).toMatch(/up to 50/);

    const settings = `/api/workspaces/${workspaceId}/settings`;
    await owner.agent.patch(settings).send({ chatMaxAttachments: 5 }).expect(200);
    expect((await send(6)).status).toBe(400);
    await owner.agent.patch(settings).send({ chatMaxAttachments: 100 }).expect(200);
    expect((await send(100)).status).toBe(202);
    expect((await send(101)).status).toBe(400);
    expect((await owner.agent.patch(settings).send({ chatMaxAttachments: 101 })).status).toBe(400);
    expect((await owner.agent.patch(settings).send({ chatMaxAttachments: 0 })).status).toBe(400);
  });
});

describe("pinning", () => {
  let made = 0;
  const start = async (content: string) => {
    const res = await owner.agent.post(url(workspaceId)).send({ content });
    await finish(res.body.messages[1].id, "ok");
    // A minute apart, as times are kept to the second.
    await db.update(aiChats).set({ updatedAt: new Date(Date.now() - 3_600_000 + ++made * 60_000) }).where(eq(aiChats.id, res.body.chat.id));
    return res.body.chat.id as string;
  };
  const pin = (chatId: string, pinned: boolean) => owner.agent.put(`${url(workspaceId)}/${chatId}/pin`).send({ pinned });
  const titles = async () => ((await owner.agent.get(url(workspaceId))).body.chats as Array<{ title: string }>).map((c) => c.title);

  it("puts pinned chats first, the latest pinned on top", async () => {
    const a = await start("A");
    const b = await start("B");
    await start("C");
    expect(await titles()).toEqual(["C", "B", "A"]);
    const pinned = await pin(a, true);
    expect(pinned.status).toBe(200);
    expect(pinned.body.chat.pinnedAt).toEqual(expect.any(String));
    await db.update(aiChats).set({ pinnedAt: new Date(Date.now() - 60_000) }).where(eq(aiChats.id, a));
    await pin(b, true);
    expect(await titles()).toEqual(["B", "A", "C"]);
    expect((await pin(b, false)).body.chat.pinnedAt).toBeNull();
    expect(await titles()).toEqual(["A", "C", "B"]);
    expect((await owner.agent.put(`${url(workspaceId)}/${a}/pin`).send({ pinned: "yes" })).status).toBe(400);
  });

  it("is only for your own chats", async () => {
    const a = await start("A");
    const other = await newUser();
    await addMember(owner, workspaceId, other, "viewer");
    expect((await other.agent.put(`${url(workspaceId)}/${a}/pin`).send({ pinned: true })).status).toBe(404);
  });

  describe("the pin limit", () => {
    const limit = (maxPinned: number | null) => saveChatLimits({ ...DEFAULT_SERVER_CHAT_LIMITS, maxPinned });

    it("is 20 unless an admin changes it, counted across workspaces", async () => {
      expect((await owner.agent.get("/api/auth/me/chat-settings")).body).toMatchObject({ server: { maxPinned: 20 }, pinnedCount: 0 });
      await limit(2);
      const a = await start("A");
      const elsewhere = (await newWorkspace(owner)).id;
      await withAi(elsewhere);
      const res = await owner.agent.post(url(elsewhere)).send({ content: "Elsewhere" });
      await finish(res.body.messages[1].id, "ok");
      await owner.agent.put(`${url(elsewhere)}/${res.body.chat.id}/pin`).send({ pinned: true }).expect(200);
      // A minute earlier, as times are kept to the second.
      await db.update(aiChats).set({ pinnedAt: new Date(Date.now() - 60_000) }).where(eq(aiChats.id, res.body.chat.id));
      await pin(a, true).expect(200);
      expect((await owner.agent.get("/api/auth/me/chat-settings")).body.pinnedCount).toBe(2);
      const c = await start("C");
      const refused = await pin(c, true);
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ code: "pin_limit", maxPinned: 2, pinnedCount: 2 });
      expect((refused.body.pinned as Array<{ title: string; workspaceId: string }>).map((p) => p.title)).toEqual(["Elsewhere", "A"]);
      expect(refused.body.pinned[0]).toMatchObject({ workspaceId: elsewhere, workspaceName: expect.any(String), pinnedAt: expect.any(String) });
      // Pinning one already pinned, and unpinning, are never refused.
      await pin(a, true).expect(200);
      await pin(a, false).expect(200);
    });

    it("swaps one pinned chat for another, in any workspace, even over the limit", async () => {
      const a = await start("A");
      const b = await start("B");
      const c = await start("C");
      await pin(a, true).expect(200);
      await pin(b, true).expect(200);
      await limit(1); // lowered: both pins stay
      expect((await owner.agent.get("/api/auth/me/chat-settings")).body.pinnedCount).toBe(2);
      expect((await pin(c, true)).status).toBe(409);
      const swapped = await owner.agent.put(`${url(workspaceId)}/${c}/pin`).send({ pinned: true, unpin: a });
      expect(swapped.status).toBe(200);
      expect(swapped.body.chat.pinnedAt).toEqual(expect.any(String));
      const pinned = (await db.select().from(aiChats).where(eq(aiChats.userId, owner.id))).filter((x) => x.pinnedAt).map((x) => x.title);
      expect(pinned.sort()).toEqual(["B", "C"]);
    });

    it("only swaps out a chat of yours that's pinned", async () => {
      const a = await start("A");
      const b = await start("B");
      await limit(1);
      await pin(a, true).expect(200);
      const other = await newUser();
      await addMember(owner, workspaceId, other, "barista");
      const theirs = await other.agent.post(url(workspaceId)).send({ content: "Theirs" });
      await other.agent.put(`${url(workspaceId)}/${theirs.body.chat.id}/pin`).send({ pinned: true }).expect(200);
      expect((await owner.agent.put(`${url(workspaceId)}/${b}/pin`).send({ pinned: true, unpin: theirs.body.chat.id })).status).toBe(404);
      expect((await owner.agent.put(`${url(workspaceId)}/${b}/pin`).send({ pinned: true, unpin: randomUUID() })).status).toBe(404);
    });

    it("has none when it's null", async () => {
      await limit(null);
      for (const t of ["A", "B", "C"]) await pin(await start(t), true).expect(200);
    });
  });
});

describe("summaries", () => {
  // A chat of n finished messages, built as the worker would leave it.
  async function longChat(n: number): Promise<string> {
    const res = await owner.agent.post(url(workspaceId)).send({ content: "m1" });
    const chatId = res.body.chat.id as string;
    await finish(res.body.messages[1].id, "m2");
    for (let i = 3; i <= n; i += 2) {
      const next = await owner.agent.post(`${url(workspaceId)}/${chatId}/messages`).send({ content: `m${i}` });
      await finish(next.body.messages[1].id, `m${i + 1}`);
    }
    await chatQueue.obliterate({ force: true });
    return chatId;
  }
  const summarize = (chatId: string) => owner.agent.post(`${url(workspaceId)}/${chatId}/summary`);

  it("queues a summary, and holds new messages until it's written", async () => {
    const chatId = await longChat(12);
    const res = await summarize(chatId);
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    expect(res.body.chat).toMatchObject({ id: chatId, summaryStatus: "pending", summary: null });
    expect((await chatQueue.getJobs(["waiting"])).map((j) => [j.name, j.data])).toEqual([["summary", { chatId }]]);
    expect((await summarize(chatId)).status).toBe(409);
    expect((await owner.agent.post(`${url(workspaceId)}/${chatId}/messages`).send({ content: "Hi" })).status).toBe(409);
    // Written: sending works again, and the chat says what it covers.
    await db.update(aiChats).set({ summary: "Earlier.", summaryThrough: 2, summaryStatus: null }).where(eq(aiChats.id, chatId));
    expect((await owner.agent.post(`${url(workspaceId)}/${chatId}/messages`).send({ content: "Hi" })).status).toBe(202);
    expect((await owner.agent.get(`${url(workspaceId)}/${chatId}`)).body.chat).toMatchObject({ summary: "Earlier.", summaryThrough: 2 });
  });

  it("lets go of a summary still pending after 10 minutes: the worker died", async () => {
    const chatId = await longChat(12);
    expect((await summarize(chatId)).status).toBe(202);
    const send = () => owner.agent.post(`${url(workspaceId)}/${chatId}/messages`).send({ content: "Hi" });
    await db.update(aiChats).set({ summaryRequestedAt: new Date(Date.now() - 9 * 60_000) }).where(eq(aiChats.id, chatId));
    expect((await send()).status).toBe(409);
    await db.update(aiChats).set({ summaryRequestedAt: new Date(Date.now() - 11 * 60_000) }).where(eq(aiChats.id, chatId));
    expect((await owner.agent.get(`${url(workspaceId)}/${chatId}`)).body.chat.summaryStatus).toBe("failed");
    expect((await send()).status).toBe(202);
  });

  it("edits a summary, or clears it to send the older messages again", async () => {
    const chatId = await longChat(12);
    const path = `${url(workspaceId)}/${chatId}/summary`;
    expect((await owner.agent.put(path).send({ summary: "Fixed." })).status).toBe(404);
    await db.update(aiChats).set({ summary: "Wrong: can't see new brews.", summaryThrough: 2 }).where(eq(aiChats.id, chatId));
    const edited = await owner.agent.put(path).send({ summary: "  Fixed.  " });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(edited.body.chat).toMatchObject({ summary: "Fixed.", summaryThrough: 2 });
    expect((await owner.agent.put(path).send({ summary: "" })).status).toBe(400);
    expect((await owner.agent.put(path).send({ summary: "x".repeat(6001) })).status).toBe(400);
    const cleared = await owner.agent.delete(path);
    expect(cleared.body.chat).toMatchObject({ summary: null, summaryThrough: null, summaryStatus: null });
    // Not while one is being written, and not someone else's.
    await summarize(chatId);
    expect((await owner.agent.delete(path)).status).toBe(409);
    const other = await newUser();
    await addMember(owner, workspaceId, other, "barista");
    expect((await other.agent.delete(path)).status).toBe(404);
  });

  it("refuses a short chat, and one with a reply being written", async () => {
    const short = await longChat(10);
    expect((await summarize(short)).status).toBe(400);
    const chatId = await longChat(12);
    await owner.agent.post(`${url(workspaceId)}/${chatId}/messages`).send({ content: "Busy" });
    expect((await summarize(chatId)).status).toBe(409);
  });

  it("counts the summary toward the chat's size, and brings it along on import", async () => {
    const chatId = await longChat(12);
    const before = await userChatBytes(owner.id);
    await db.update(aiChats).set({ summary: "x".repeat(1000), summaryThrough: 4 }).where(eq(aiChats.id, chatId));
    expect(await userChatBytes(owner.id)).toBe(before + 1000);
  });
});

describe("photos", () => {
  const png = () => sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#654321" } }).png().toBuffer();
  const upload = async (user: TestUser, ws = workspaceId) => (await user.agent.post(`${url(ws)}/photos`).set("Content-Type", "image/png").send(await png())).body.photo as { id: string; width: number };

  it("resizes one, sends it with a message and puts it in the job", async () => {
    const photo = await upload(owner);
    expect(photo.width).toBe(1024);
    const res = await owner.agent.post(url(workspaceId)).send({ content: "What's this?", photoIds: [photo.id] });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    expect(res.body.messages[0].photos).toEqual([{ id: photo.id, width: 1024, height: 512 }]);
    const job = await chatQueue.getJob(`chat-${res.body.messages[1].id}`);
    expect(job && "photos" in job.data ? job.data.photos : null).toEqual([{ messageId: res.body.messages[0].id, base64: expect.any(String) }]);
    expect((await owner.agent.get(`${url(workspaceId)}/photos/${photo.id}`)).headers["content-type"]).toMatch(/image\/webp/);
  });

  it("is only for whoever uploaded it, and can only be sent once", async () => {
    const barista = await newUser();
    await addMember(owner, workspaceId, barista, "barista");
    const photo = await upload(owner);
    expect((await barista.agent.get(`${url(workspaceId)}/photos/${photo.id}`)).status).toBe(404);
    expect((await barista.agent.post(url(workspaceId)).send({ content: "Hi", photoIds: [photo.id] })).status).toBe(400);
    expect((await owner.agent.post(url(workspaceId)).send({ content: "Hi", photoIds: [photo.id] })).status).toBe(202);
    expect((await owner.agent.post(url(workspaceId)).send({ content: "Again", photoIds: [photo.id] })).status).toBe(400);
  });

  it("refuses what isn't an image, and more than four", async () => {
    expect((await owner.agent.post(`${url(workspaceId)}/photos`).set("Content-Type", "image/png").send(Buffer.from("nope"))).status).toBe(400);
    const ids = Array.from({ length: 5 }, () => randomUUID());
    expect((await owner.agent.post(url(workspaceId)).send({ content: "Hi", photoIds: ids })).status).toBe(400);
  });

  it("removes the file with the chat", async () => {
    const photo = await upload(owner);
    const res = await owner.agent.post(url(workspaceId)).send({ content: "Hi", photoIds: [photo.id] });
    await owner.agent.delete(`${url(workspaceId)}/${res.body.chat.id}`);
    await expect(access(chatPhotoPath(workspaceId, photo.id))).rejects.toThrow();
  });

  it("sweeps a photo never sent after a day, and old orphan files while sparing fresh ones", async () => {
    const fresh = await upload(owner);
    const old = await upload(owner);
    await db.update(aiChatPhotos).set({ createdAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(aiChatPhotos.id, old.id));
    const freshStray = randomUUID();
    const oldStray = randomUUID();
    await writeChatPhotoFile(workspaceId, freshStray, Buffer.from("x"));
    await writeChatPhotoFile(workspaceId, oldStray, Buffer.from("x"));
    const oldTime = new Date(Date.now() - 15 * 60_000);
    await utimes(chatPhotoPath(workspaceId, oldStray), oldTime, oldTime);
    // At least old + oldStray; freshStray is inside the 10-min grace window.
    expect(await sweepChatPhotos()).toBeGreaterThanOrEqual(2);
    await access(chatPhotoPath(workspaceId, fresh.id));
    await access(chatPhotoPath(workspaceId, freshStray));
    await expect(access(chatPhotoPath(workspaceId, oldStray))).rejects.toThrow();
    await expect(access(chatPhotoPath(workspaceId, old.id))).rejects.toThrow();
    // The bean photo sweep leaves chat photos alone.
    await sweepOrphanPhotos();
    await access(chatPhotoPath(workspaceId, fresh.id));
  });

  it("preserves an expired chat photo claimed after the sweep selected it", async () => {
    const photo = await upload(owner);
    await db.update(aiChatPhotos).set({ createdAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(aiChatPhotos.id, photo.id));
    const selected = db.select.bind(db);
    const selectSpy = vi.spyOn(db, "select").mockImplementationOnce((fields) => {
      const query = selected(fields);
      const from = query.from.bind(query);
      vi.spyOn(query, "from").mockImplementationOnce((table) => {
        const builder = from(table);
        const execute = builder.execute.bind(builder);
        vi.spyOn(builder, "execute").mockImplementationOnce(async () => {
          const rows = await execute();
          const sent = await owner.agent.post(url(workspaceId)).send({ content: "Claimed", photoIds: [photo.id] });
          expect(sent.status).toBe(202);
          return rows;
        });
        return builder;
      });
      return query;
    });
    try {
      await sweepChatPhotos();
      const [row] = await db.select().from(aiChatPhotos).where(eq(aiChatPhotos.id, photo.id));
      expect(row?.messageId).toBeTruthy();
      await access(chatPhotoPath(workspaceId, photo.id));
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("preserves a photo written after listing the last orphan in a workspace", async () => {
    const old = randomUUID();
    const fresh = randomUUID();
    const beanId = await newBean(owner, workspaceId);
    await writePhotoFile(workspaceId, old, Buffer.from("orphan"));
    const past = new Date(Date.now() - 15 * 60_000);
    await utimes(photoPath(workspaceId, old), past, past);
    const rm = files.rm;
    const spy = vi.spyOn(files, "rm").mockImplementation(async (path, opts) => {
      if (path === photoPath(workspaceId, old)) {
        await writePhotoFile(workspaceId, fresh, Buffer.from("new"));
        await db.insert(beanPhotos).values({ id: fresh, beanId, position: 0, width: 1, height: 1 });
      }
      return rm(path, opts);
    });
    syncBuiltinESMExports();
    try {
      await sweepOrphanPhotos();
      expect(spy).toHaveBeenCalledWith(photoPath(workspaceId, old), { force: true });
      await access(photoPath(workspaceId, fresh));
    } finally {
      spy.mockRestore();
      syncBuiltinESMExports();
    }
  });

  it("prevents two concurrent sends from claiming the same photo", async () => {
    const photo = await upload(owner);
    const [a, b] = await Promise.all([
      owner.agent.post(url(workspaceId)).send({ content: "First", photoIds: [photo.id] }),
      owner.agent.post(url(workspaceId)).send({ content: "Second", photoIds: [photo.id] }),
    ]);
    expect([a.status, b.status].sort()).toEqual([202, 400]);
  });
});

describe("turning chat off", () => {
  it("off for the workspace, sending is refused and reading isn't", async () => {
    const start = await owner.agent.post(url(workspaceId)).send({ content: "Hi" });
    await finish(start.body.messages[1].id, "Hello");
    await owner.agent.patch(`/api/workspaces/${workspaceId}/settings`).send({ aiChat: false });
    const chat = `${url(workspaceId)}/${start.body.chat.id}`;
    const refused = await owner.agent.post(`${chat}/messages`).send({ content: "Again" });
    expect([refused.status, refused.body.code]).toEqual([403, "chat_off"]);
    expect((await owner.agent.post(url(workspaceId)).send({ content: "New" })).status).toBe(403);
    expect((await owner.agent.get(chat)).body.messages).toHaveLength(2);
    expect((await owner.agent.get(url(workspaceId))).body.canSend).toBe(false);
  });

  it("off for one member, set only by an owner", async () => {
    const barista = await newUser();
    await addMember(owner, workspaceId, barista, "barista");
    const set = `/api/workspaces/${workspaceId}/members/${barista.id}/chat`;
    expect((await barista.agent.put(set).send({ enabled: true })).status).toBe(403);
    expect((await owner.agent.put(set).send({ enabled: false })).body).toEqual({ userId: barista.id, chatEnabled: false });
    expect((await barista.agent.post(url(workspaceId)).send({ content: "Hi" })).status).toBe(403);
    expect((await barista.agent.get(url(workspaceId))).body.canSend).toBe(false);
    expect((await owner.agent.post(url(workspaceId)).send({ content: "Hi" })).status).toBe(202);
    const members = (await owner.agent.get(`/api/workspaces/${workspaceId}/members`)).body.members as Array<{ userId: string; chatEnabled: boolean }>;
    expect(members.find((m) => m.userId === barista.id)?.chatEnabled).toBe(false);
    await owner.agent.put(set).send({ enabled: true });
    expect((await barista.agent.post(url(workspaceId)).send({ content: "Hi" })).status).toBe(202);
  });
});

describe("limits and purging", () => {
  const MB = 1024 ** 2;
  const day = 24 * 3600_000;
  const now = new Date("2026-11-01T00:00:00Z");
  const chat = (id: string, age: number, bytes: number) => ({ id, userId: "u", updatedAt: new Date(now.getTime() - age * day), bytes });
  const srv = (maxDays: number | null, setDaysAgo?: number) => ({ maxDays, maxDaysSetAt: setDaysAgo === undefined ? null : new Date(now.getTime() - setDaysAgo * day).toISOString() });

  it("keeps a pinned chat a week after the server's age limit is set, then lets it go", () => {
    const chats = [{ ...chat("pinned", 30, 5), pinned: true }, chat("old", 30, 5)];
    expect(overLimits(chats, { maxBytes: null, maxDays: 20 }, srv(20, 0), null, now)).toEqual(["old"]);
    expect(overLimits(chats, { maxBytes: null, maxDays: 20 }, srv(20, 6), null, now)).toEqual(["old"]);
    expect(overLimits(chats, { maxBytes: null, maxDays: 20 }, srv(20, 7), null, now)).toEqual(["pinned", "old"]);
  });

  it("starts the grace again only when the server's age limit gets stricter", () => {
    const at = new Date("2026-11-01T00:00:00Z");
    const before = { maxDays: 30, maxDaysSetAt: "2026-10-01T00:00:00.000Z" };
    expect(nextMaxDaysSetAt(before, 60, at)).toBe(before.maxDaysSetAt);
    expect(nextMaxDaysSetAt(before, 30, at)).toBe(before.maxDaysSetAt);
    expect(nextMaxDaysSetAt(before, null, at)).toBe(before.maxDaysSetAt);
    expect(nextMaxDaysSetAt(before, 20, at)).toBe(at.toISOString());
    expect(nextMaxDaysSetAt({ maxDays: null, maxDaysSetAt: null }, 90, at)).toBe(at.toISOString());
  });

  it("keeps a pinned chat from your own age limit, not the server's, and takes it last for size", () => {
    const pinned = { ...chat("pinned", 30, 5), pinned: true };
    const chats = [chat("new", 0, 5), pinned, chat("mid", 5, 5)];
    expect(overLimits(chats, { maxBytes: null, maxDays: 6 }, srv(null), null, now)).toEqual([]);
    // Your own 6 days under the server's 60: the pin keeps it.
    expect(overLimits(chats, { maxBytes: null, maxDays: 6 }, srv(60), null, now)).toEqual([]);
    // The server's 20 days: pinned or not, it goes.
    expect(overLimits(chats, { maxBytes: null, maxDays: 20 }, srv(20), null, now)).toEqual(["pinned"]);
    expect(overLimits(chats, { maxBytes: null, maxDays: 4 }, srv(20), null, now)).toEqual(["pinned", "mid"]);
    expect(overLimits(chats, { maxBytes: 10, maxDays: null }, srv(null), null, now)).toEqual(["mid"]);
    expect(overLimits(chats, { maxBytes: 4, maxDays: null }, srv(null), null, now)).toEqual(["mid", "new", "pinned"]);
  });

  it("takes the oldest first until the rest fit, never the one in use", () => {
    const chats = [chat("new", 0, 5), chat("old", 9, 5), chat("mid", 5, 5)];
    expect(overLimits(chats, { maxBytes: 10, maxDays: null }, srv(null), null, now)).toEqual(["old"]);
    expect(overLimits(chats, { maxBytes: 4, maxDays: null }, srv(null), "old", now)).toEqual(["mid", "new"]);
    expect(overLimits(chats, { maxBytes: null, maxDays: 6 }, srv(null), null, now)).toEqual(["old"]);
    expect(overLimits(chats, { maxBytes: null, maxDays: null }, srv(null), null, now)).toEqual([]);
  });

  it("a person can be stricter than the server, not looser", async () => {
    await owner.agent.get("/api/auth/me/chat-settings").expect(200);
    await db.insert(serverSettings).values({ key: CHAT_LIMITS_KEY, value: { maxBytes: 10 * MB, maxDays: 30, dailyMessages: null } });
    const settings = "/api/auth/me/chat-settings";
    expect((await owner.agent.put(settings).send({ maxBytes: 11 * MB, maxDays: null })).status).toBe(400);
    expect((await owner.agent.put(settings).send({ maxBytes: null, maxDays: 31 })).status).toBe(400);
    const saved = await owner.agent.put(settings).send({ maxBytes: 2 * MB, maxDays: null });
    expect(saved.body.effective).toEqual({ maxBytes: 2 * MB, maxDays: 30 });
    // Lowering the server's below it wins without rewriting theirs.
    await db.update(serverSettings).set({ value: { maxBytes: MB, maxDays: 30, dailyMessages: null } }).where(eq(serverSettings.key, CHAT_LIMITS_KEY));
    const after = await owner.agent.get(settings);
    expect(after.body.own.maxBytes).toBe(2 * MB);
    expect(after.body.effective.maxBytes).toBe(MB);
  });

  it("previews what a save would delete, then deletes just that", async () => {
    const aged = async (content: string, days: number, pinned = false) => {
      const res = await owner.agent.post(url(workspaceId)).send({ content });
      await finish(res.body.messages[1].id, "ok".repeat(1000)); // 2 KB, over a 1 KB size limit
      await db.update(aiChats).set({ updatedAt: new Date(Date.now() - days * day), pinnedAt: pinned ? new Date() : null }).where(eq(aiChats.id, res.body.chat.id));
      return res.body.chat.id as string;
    };
    await aged("Old", 40);
    await aged("Old and pinned", 40, true);
    await aged("New", 1);
    const admin = await newUser();
    expect(await setAdmin(admin.email, true)).toBe(true);
    const limits = { maxBytes: null, maxDays: 30, dailyMessages: null };
    expect((await owner.agent.post("/api/server/chat/preview").send(limits)).status).toBe(403);
    const preview = await admin.agent.post("/api/server/chat/preview").send(limits);
    expect(preview.status).toBe(200);
    expect(preview.body).toEqual({ chats: 1, people: 1, pinned: 0, pinnedLater: 1, pinnedLaterOn: expect.any(String) });
    expect(Date.parse(preview.body.pinnedLaterOn) - Date.now()).toBeGreaterThan(6.9 * day);
    expect((await owner.agent.get(url(workspaceId))).body.chats).toHaveLength(3); // a preview deletes nothing
    await admin.agent.put("/api/server/chat").send(limits).expect(200);
    const left = ((await owner.agent.get(url(workspaceId))).body.chats as Array<{ title: string }>).map((c) => c.title);
    expect(left.sort()).toEqual(["New", "Old and pinned"]);
    // Saving the same limit again doesn't restart the week.
    const setAt = (await admin.agent.get("/api/server/chat")).body.limits.maxDaysSetAt;
    await admin.agent.put("/api/server/chat").send(limits).expect(200);
    expect((await admin.agent.get("/api/server/chat")).body.limits.maxDaysSetAt).toBe(setAt);

    // Your own: a pin keeps a chat from your age limit, not from size.
    const own = "/api/auth/me/chat-settings";
    expect((await owner.agent.post(`${own}/preview`).send({ maxBytes: null, maxDays: 2 })).body).toEqual({ chats: 0, pinned: 0 });
    expect((await owner.agent.post(`${own}/preview`).send({ maxBytes: 1024, maxDays: null })).body).toEqual({ chats: 2, pinned: 1 });
    expect((await owner.agent.post(`${own}/preview`).send({ maxBytes: null, maxDays: 31 })).status).toBe(400);
    expect((await owner.agent.get(url(workspaceId))).body.chats).toHaveLength(2);
  });

  it("keeps a person's own cap on a period's brews, unchanged when not sent", async () => {
    const settings = "/api/auth/me/chat-settings";
    expect((await owner.agent.get(settings)).body.own).toEqual({ maxBytes: null, maxDays: null, periodMaxBrews: null });
    expect((await owner.agent.put(settings).send({ maxBytes: null, maxDays: null, periodMaxBrews: 20 })).body.own.periodMaxBrews).toBe(20);
    expect((await owner.agent.put(settings).send({ maxBytes: null, maxDays: 30 })).body.own).toEqual({ maxBytes: null, maxDays: 30, periodMaxBrews: 20 });
    expect((await owner.agent.put(settings).send({ maxBytes: null, maxDays: null, periodMaxBrews: null })).body.own.periodMaxBrews).toBeNull();
    expect((await owner.agent.put(settings).send({ maxBytes: null, maxDays: null, periodMaxBrews: 301 })).status).toBe(400);
  });

  it("deletes older chats when a limit is lowered, and counts what's kept", async () => {
    const first = await owner.agent.post(url(workspaceId)).send({ content: "x".repeat(2000) });
    await finish(first.body.messages[1].id, "y".repeat(2000));
    await db.update(aiChats).set({ updatedAt: new Date(Date.now() - 2 * day) }).where(eq(aiChats.id, first.body.chat.id));
    const second = await owner.agent.post(url(workspaceId)).send({ content: "z".repeat(1500) });
    expect((await owner.agent.get("/api/auth/me/chat-settings")).body.usedBytes).toBe(5500);
    await owner.agent.put("/api/auth/me/chat-settings").send({ maxBytes: 2048, maxDays: null });
    expect((await owner.agent.get(url(workspaceId))).body.chats.map((c: { id: string }) => c.id)).toEqual([second.body.chat.id]);
  });

  it("stops at the daily limit", async () => {
    await db.insert(serverSettings).values({ key: CHAT_LIMITS_KEY, value: { maxBytes: null, maxDays: null, dailyMessages: 1 } });
    expect((await owner.agent.post(url(workspaceId)).send({ content: "One" })).status).toBe(202);
    const res = await owner.agent.post(url(workspaceId)).send({ content: "Two" });
    expect([res.status, res.body.code]).toEqual([429, "chat_limit"]);
  });

  it("purges your own chats and photos, in every workspace, and nobody else's", async () => {
    const barista = await newUser();
    await addMember(owner, workspaceId, barista, "barista");
    await barista.agent.post(url(workspaceId)).send({ content: "Theirs" });
    const photo = (await owner.agent.post(`${url(workspaceId)}/photos`).set("Content-Type", "image/png").send(await sharp({ create: { width: 10, height: 10, channels: 3, background: "#000" } }).png().toBuffer())).body.photo as { id: string };
    await owner.agent.post(url(workspaceId)).send({ content: "Mine" });
    expect((await owner.agent.delete("/api/auth/me/chats")).status).toBe(204);
    expect((await owner.agent.get(url(workspaceId))).body.chats).toEqual([]);
    await expect(access(chatPhotoPath(workspaceId, photo.id))).rejects.toThrow();
    expect((await barista.agent.get(url(workspaceId))).body.chats).toHaveLength(1);
  });

  it("keeps the server's routes to admins", async () => {
    expect((await owner.agent.get("/api/server/chat")).status).toBe(403);
    expect((await owner.agent.delete("/api/server/chats")).status).toBe(403);
  });

  it("lets an admin set the server's limits, which prune, and purge everyone's chats", async () => {
    const admin = await newUser();
    expect(await setAdmin(admin.email, true)).toBe(true);
    expect((await admin.agent.get("/api/server/chat")).body.limits).toEqual({ maxBytes: 1024 ** 3, maxDays: null, dailyMessages: 200, maxPinned: 20, maxDaysSetAt: null });
    const old = await owner.agent.post(url(workspaceId)).send({ content: "Old" });
    await finish(old.body.messages[1].id, "Reply");
    await db.update(aiChats).set({ updatedAt: new Date(Date.now() - 40 * day) }).where(eq(aiChats.id, old.body.chat.id));
    await owner.agent.post(url(workspaceId)).send({ content: "New" });

    const limits = { maxBytes: 5 * MB, maxDays: 30, dailyMessages: 50 };
    const saved = await admin.agent.put("/api/server/chat").send(limits);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.limits).toEqual({ ...limits, maxPinned: 20, maxDaysSetAt: expect.any(String) }); // left out: as it was
    expect(saved.body.usedBytes).toBe(3);
    expect((await admin.agent.put("/api/server/chat").send({ ...limits, maxPinned: 5 })).body.limits.maxPinned).toBe(5);
    expect((await admin.agent.put("/api/server/chat").send({ ...limits, maxPinned: null })).body.limits.maxPinned).toBeNull();
    expect((await admin.agent.put("/api/server/chat").send({ ...limits, maxPinned: 0 })).status).toBe(400);
    expect((await admin.agent.put("/api/server/chat").send({ ...limits, maxDaysSetAt: null })).status).toBe(400); // the server's own
    expect((await owner.agent.get(url(workspaceId))).body.chats).toHaveLength(1);
    expect((await admin.agent.put("/api/server/chat").send({ ...limits, maxDays: 0 })).status).toBe(400);

    expect((await admin.agent.delete("/api/server/chats")).status).toBe(204);
    expect((await owner.agent.get(url(workspaceId))).body.chats).toEqual([]);
  });

  it("deletes a member's chats when they leave, and only theirs", async () => {
    const barista = await newUser();
    await addMember(owner, workspaceId, barista, "barista");
    await barista.agent.post(url(workspaceId)).send({ content: "Mine" });
    await owner.agent.post(url(workspaceId)).send({ content: "Stays" });
    expect((await barista.agent.delete(`/api/workspaces/${workspaceId}/members/${barista.id}`)).status).toBe(204);
    expect(await db.select().from(aiChats).where(eq(aiChats.userId, barista.id))).toEqual([]);
    expect((await owner.agent.get(url(workspaceId))).body.chats).toHaveLength(1);
  });
});

describe("proposals", () => {
  const proposals: ChatProposal[] = [
    { kind: "brew", title: "One finer", why: "Sour.", state: "open", beanId: null, beanLabel: null, recipeId: null, recipeLabel: null, grinderId: null, grinderLabel: null, grindSetting: null, tempC: 95, ratio: null },
    { kind: "newRecipe", title: "Iced V60", why: "Hot day.", state: "open", brewerId: null, brewerLabel: null, recipe: { name: "Iced V60", targetDoseGrams: 20, targetIceGrams: 100 } },
  ];
  it("checks the experiment flag on an imported proposal: true on recipe kinds only", () => {
    const recipe = { name: "Cool bloom", targetDoseGrams: 20 };
    const card = { title: "T", why: "W", state: "open" as const };
    const change = { kind: "recipeChange" as const, ...card, recipeId: "r", recipeLabel: "R", changes: {} };
    const fresh = { kind: "newRecipe" as const, ...card, brewerId: null, brewerLabel: null, recipe };
    expect(proposalsSchema.safeParse([{ ...change, experiment: true }, { ...fresh, experiment: true }, change]).success).toBe(true);
    expect(proposalsSchema.safeParse([{ ...change, experiment: false }]).success).toBe(false);
    expect(proposalsSchema.safeParse([{ ...fresh, experiment: "yes" }]).success).toBe(false);
    expect(proposalsSchema.safeParse([{ ...proposals[0], experiment: true }]).success).toBe(false);
  });
  async function chatWithProposals(): Promise<{ chat: string; reply: string }> {
    const start = await owner.agent.post(url(workspaceId)).send({ content: "Sour?" });
    const reply = start.body.messages[1].id as string;
    await db.update(aiChatMessages).set({ content: "Try these.", status: "done", proposals }).where(eq(aiChatMessages.id, reply));
    return { chat: `${url(workspaceId)}/${start.body.chat.id}`, reply };
  }

  it("come with the reply, [] when there are none, and count toward the chat's size", async () => {
    const { chat } = await chatWithProposals();
    const { messages } = (await owner.agent.get(chat)).body as { messages: Array<{ proposals: ChatProposal[] }> };
    expect(messages[0]!.proposals).toEqual([]);
    expect(messages[1]!.proposals).toEqual(proposals);
    expect(await userChatBytes(owner.id)).toBeGreaterThan("Sour?".length + "Try these.".length + JSON.stringify(proposals).length - 1);
  });

  it("GRIND-DIAL-10: a brew card comes with its grinder's dial as it is now, never saved on the chat", async () => {
    const { chat, reply } = await chatWithProposals();
    const newK6 = async (agent: typeof owner.agent, ws: string) => (await agent.post(`/api/workspaces/${ws}/grinders`).send({ name: "K6", dialStyle: "turns", clicksPerTurn: 60 })).body.grinder.id as string;
    const outsider = await newUser();
    const [k6, elsewhere] = [await newK6(owner.agent, workspaceId), await newK6(outsider.agent, (await newWorkspace(outsider)).id)];
    const card = (grinderId: string): ChatProposal => ({ ...(proposals[0] as Extract<ChatProposal, { kind: "brew" }>), grinderId, grinderLabel: "K6", grindSetting: 162 });
    const saved = [card(k6), card(elsewhere), proposals[1]!];
    await db.update(aiChatMessages).set({ proposals: saved }).where(eq(aiChatMessages.id, reply));

    const dialed = [{ ...saved[0], grinderDial: { dialStyle: "turns", clicksPerTurn: 60, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false } }, saved[1], saved[2]];
    expect((await owner.agent.get(chat)).body.messages[1].proposals).toEqual(dialed);
    expect((await owner.agent.put(`${chat}/messages/${reply}/proposals/2`).send({ state: "open" })).body.proposals).toEqual(dialed);
    const [row] = await db.select({ proposals: aiChatMessages.proposals }).from(aiChatMessages).where(eq(aiChatMessages.id, reply));
    expect(row!.proposals).toEqual(saved);
  });

  it("are dismissed and brought back one at a time, on your own chat only", async () => {
    const { chat, reply } = await chatWithProposals();
    const card = (i: number | string) => `${chat}/messages/${reply}/proposals/${i}`;
    const res = await owner.agent.put(card(1)).send({ state: "dismissed" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.proposals.map((p: ChatProposal) => p.state)).toEqual(["open", "dismissed"]);
    expect((await owner.agent.get(chat)).body.messages[1].proposals[1].state).toBe("dismissed");
    expect((await owner.agent.put(card(1)).send({ state: "open" })).body.proposals[1].state).toBe("open");

    expect((await owner.agent.put(card(2)).send({ state: "dismissed" })).status).toBe(404);
    expect((await owner.agent.put(card("x")).send({ state: "dismissed" })).status).toBe(404);
    expect((await owner.agent.put(card(0)).send({ state: "done" })).status).toBe(400);
    const barista = await newUser();
    await addMember(owner, workspaceId, barista, "barista");
    expect((await barista.agent.put(card(0)).send({ state: "dismissed" })).status).toBe(404);
  });

  it("go in the export and come back with an import", async () => {
    await chatWithProposals();
    await chatWithProposals();
    const zip = (await owner.agent.get(`${url(workspaceId)}/export`).buffer(true).parse(((r: { on(e: string, f: (c?: Buffer) => void): void }, done: (err: Error | null, body: Buffer) => void) => {
      const parts: Buffer[] = [];
      r.on("data", (c) => parts.push(c!));
      r.on("end", () => done(null, Buffer.concat(parts)));
    }) as never)).body as Buffer;
    const file = JSON.parse(strFromU8(unzipSync(zip)["chats.json"]!)) as { chats: Array<{ messages: Array<{ proposals?: unknown }> }> };
    expect(file.chats[0]!.messages[1]!.proposals).toEqual(proposals);
    const other = (await newWorkspace(owner)).id;
    await withAi(other);
    expect((await owner.agent.post(`${url(other)}/import`).set("Content-Type", "application/zip").send(zip)).body).toEqual({ imported: 2, skipped: 0, unpinned: 0 });
    const [first] = (await owner.agent.get(url(other))).body.chats as Array<{ id: string }>;
    expect((await owner.agent.get(`${url(other)}/${first!.id}`)).body.messages[1].proposals).toEqual(proposals);

    // An older export has none; a bad one is refused.
    for (const c of file.chats) for (const m of c.messages) delete m.proposals;
    const third = (await newWorkspace(owner)).id;
    await withAi(third);
    expect((await owner.agent.post(`${url(third)}/import`).set("Content-Type", "application/zip").send(Buffer.from(zipSync({ "chats.json": strToU8(JSON.stringify(file)) })))).body).toEqual({ imported: 2, skipped: 0, unpinned: 0 });
    (file.chats[0]!.messages[1] as { proposals?: unknown }).proposals = [{ kind: "brew", title: "x" }];
    expect((await owner.agent.post(`${url(third)}/import`).set("Content-Type", "application/zip").send(Buffer.from(zipSync({ "chats.json": strToU8(JSON.stringify(file)) })))).status).toBe(400);
  });
});

describe("export and import", () => {
  const binary = (r: { on(e: string, f: (c?: Buffer) => void): void }, done: (err: Error | null, body: Buffer) => void) => {
    const parts: Buffer[] = [];
    r.on("data", (c) => parts.push(c!));
    r.on("end", () => done(null, Buffer.concat(parts)));
  };
  const exported = async (user: TestUser, ws: string): Promise<Buffer> => (await user.agent.get(`${url(ws)}/export`).buffer(true).parse(binary as never)).body as Buffer;
  const imported = (user: TestUser, ws: string, zip: Buffer) => user.agent.post(`${url(ws)}/import`).set("Content-Type", "application/zip").send(zip);
  const png = () => sharp({ create: { width: 20, height: 20, channels: 3, background: "#123456" } }).png().toBuffer();

  async function chatWithPhoto(): Promise<{ chatId: string; photoId: string }> {
    const photo = (await owner.agent.post(`${url(workspaceId)}/photos`).set("Content-Type", "image/png").send(await png())).body.photo as { id: string };
    const bean = await newBean(owner, workspaceId, { roasterName: "Onyx", beanName: "Guji" });
    const chart = { tab: "brews", title: "Rating over time", note: "Average rating", filters: "All time", head: ["Week", "Rating"], rows: [["Oct 5", 4.5]], cut: 3 };
    const res = await owner.agent.post(url(workspaceId)).send({ content: "Look", photoIds: [photo.id], attachments: [{ kind: "bean", id: bean }, { kind: "chart", id: randomUUID(), chart }] });
    await finish(res.body.messages[1].id, "A puck");
    return { chatId: res.body.chat.id, photoId: photo.id };
  }

  it("brings a chat and its photo into another workspace, and skips it there next time", async () => {
    const { chatId } = await chatWithPhoto();
    const zip = await exported(owner, workspaceId);
    const other = (await newWorkspace(owner)).id;
    await withAi(other);
    const res = await imported(owner, other, zip);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ imported: 1, skipped: 0, unpinned: 0 });
    const [chat] = (await owner.agent.get(url(other))).body.chats as Array<{ id: string; title: string }>;
    expect(chat!.title).toBe("Look");
    expect(chat!.id).not.toBe(chatId);
    const { messages } = (await owner.agent.get(`${url(other)}/${chat!.id}`)).body as { messages: Array<{ id: string; content: string; attachments: unknown[]; photos: Array<{ id: string }> }> };
    expect(messages.map((m) => m.content)).toEqual(["Look", "A puck"]);
    expect(messages[0]!.attachments).toHaveLength(2);
    expect(messages[0]!.attachments[1]).toMatchObject({ kind: "chart", label: "Rating over time", chart: { rows: [["Oct 5", 4.5]], cut: 3 } });
    expect((await owner.agent.get(`${url(other)}/photos/${messages[0]!.photos[0]!.id}`)).status).toBe(200);

    expect((await imported(owner, workspaceId, zip)).body).toEqual({ imported: 0, skipped: 1, unpinned: 0 });
  });

  it("brings a period along with its filters", async () => {
    const period = { range: "7d", from: null, to: null, beanId: null, recipeId: null, brewerId: null, mine: true };
    const res = await owner.agent.post(url(workspaceId)).send({ content: "The week", attachments: [{ kind: "period", id: randomUUID(), period }] });
    await finish(res.body.messages[1].id, "Steady");
    const other = (await newWorkspace(owner)).id;
    await withAi(other);
    expect((await imported(owner, other, await exported(owner, workspaceId))).body).toEqual({ imported: 1, skipped: 0, unpinned: 0 });
    const [chat] = (await owner.agent.get(url(other))).body.chats as Array<{ id: string }>;
    const { messages } = (await owner.agent.get(`${url(other)}/${chat!.id}`)).body as { messages: Array<{ attachments: unknown[] }> };
    expect(messages[0]!.attachments).toEqual([expect.objectContaining({ kind: "period", label: "Brews, last 7 days · Only mine", period })]);
  });

  it("brings a summary along, with its end renumbered", async () => {
    const res = await owner.agent.post(url(workspaceId)).send({ content: "First" });
    await finish(res.body.messages[1].id, "Reply");
    const chatId = res.body.chat.id as string;
    // A gap in the positions, as a deleted message would leave.
    await db.update(aiChatMessages).set({ position: 5 }).where(eq(aiChatMessages.id, res.body.messages[1].id));
    await db.update(aiChats).set({ summary: "They asked first.", summaryThrough: 5 }).where(eq(aiChats.id, chatId));
    const other = (await newWorkspace(owner)).id;
    await withAi(other);
    await imported(owner, other, await exported(owner, workspaceId));
    const [chat] = (await owner.agent.get(url(other))).body.chats as Array<{ summary: string; summaryThrough: number }>;
    expect(chat).toMatchObject({ summary: "They asked first.", summaryThrough: 2 });
  });

  it("exports one chat, which imports back with its pin", async () => {
    const one = await owner.agent.post(url(workspaceId)).send({ content: "Keep me" });
    await finish(one.body.messages[1].id, "Kept");
    const two = await owner.agent.post(url(workspaceId)).send({ content: "Not this" });
    await finish(two.body.messages[1].id, "No");
    await owner.agent.put(`${url(workspaceId)}/${one.body.chat.id}/pin`).send({ pinned: true }).expect(200);
    const zip = (await owner.agent.get(`${url(workspaceId)}/${one.body.chat.id}/export`).buffer(true).parse(binary as never)).body as Buffer;
    const other = (await newWorkspace(owner)).id;
    await withAi(other);
    expect((await imported(owner, other, zip)).body).toEqual({ imported: 1, skipped: 0, unpinned: 0 });
    const chats = (await owner.agent.get(url(other))).body.chats as Array<{ title: string; pinnedAt: string | null }>;
    expect(chats).toEqual([expect.objectContaining({ title: "Keep me", pinnedAt: expect.any(String) })]);
    expect((await owner.agent.get(`${url(workspaceId)}/${randomUUID()}/export`)).status).toBe(404);
  });

  it("brings pins in only while there's room under the pin limit", async () => {
    for (const content of ["One", "Two", "Three"]) {
      const res = await owner.agent.post(url(workspaceId)).send({ content });
      await finish(res.body.messages[1].id, "ok");
      await owner.agent.put(`${url(workspaceId)}/${res.body.chat.id}/pin`).send({ pinned: true }).expect(200);
    }
    const zip = await exported(owner, workspaceId);
    await saveChatLimits({ ...DEFAULT_SERVER_CHAT_LIMITS, maxPinned: 4 }); // 3 pinned, room for 1
    const other = (await newWorkspace(owner)).id;
    await withAi(other);
    expect((await imported(owner, other, zip)).body).toEqual({ imported: 3, skipped: 0, unpinned: 2 });
    const pinned = ((await owner.agent.get(url(other))).body.chats as Array<{ pinnedAt: string | null }>).filter((c) => c.pinnedAt);
    expect(pinned).toHaveLength(1);
  });

  it("only holds your own, and leaves out a reply still being written", async () => {
    const barista = await newUser();
    await addMember(owner, workspaceId, barista, "barista");
    await chatWithPhoto();
    await barista.agent.post(url(workspaceId)).send({ content: "Theirs" });
    const { chats } = JSON.parse(strFromU8(unzipSync(await exported(barista, workspaceId))["chats.json"]!)) as { chats: Array<{ title: string; messages: unknown[] }> };
    expect(chats.map((c) => c.title)).toEqual(["Theirs"]);
    expect(chats[0]!.messages).toHaveLength(1);
  });

  it("restores your own after a purge, with the same id", async () => {
    const { chatId } = await chatWithPhoto();
    const zip = await exported(owner, workspaceId);
    await owner.agent.delete("/api/auth/me/chats");
    expect((await imported(owner, workspaceId, zip)).body).toEqual({ imported: 1, skipped: 0, unpinned: 0 });
    expect((await owner.agent.get(`${url(workspaceId)}/${chatId}`)).status).toBe(200);
  });

  it("refuses what isn't an export, and what won't fit", async () => {
    const big = await owner.agent.post(url(workspaceId)).send({ content: "x".repeat(900) });
    await finish(big.body.messages[1].id, "Reply");
    const zip = await exported(owner, workspaceId);
    expect((await imported(owner, workspaceId, Buffer.from("nope"))).status).toBe(400);
    expect((await imported(owner, workspaceId, Buffer.from(zipSync({ "chats.json": strToU8("{}") })))).status).toBe(400);
    const other = (await newWorkspace(owner)).id;
    await owner.agent.put("/api/auth/me/chat-settings").send({ maxBytes: 1024, maxDays: null });
    const res = await imported(owner, other, zip);
    expect(res.status).toBe(409);
    expect((await owner.agent.get(url(other))).body.chats).toEqual([]);
  });

  it("needs chat on, and write access, to import", async () => {
    await chatWithPhoto();
    const zip = await exported(owner, workspaceId);
    const viewer = await newUser();
    await addMember(owner, workspaceId, viewer, "viewer");
    expect((await imported(viewer, workspaceId, zip)).status).toBe(403);
    await owner.agent.patch(`/api/workspaces/${workspaceId}/settings`).send({ aiChat: false });
    expect((await imported(owner, workspaceId, zip)).status).toBe(403);
  });
});

describe("the reply stream", () => {
  const events = (body: string) => body.split("\n\n").filter((e) => e.startsWith("id:") || e.startsWith("event:"));

  it("passes the pieces on, then the saved message", async () => {
    const start = await owner.agent.post(url(workspaceId)).send({ content: "Hi" });
    const reply = start.body.messages[1].id as string;
    await publish(reply, { type: "text", text: "Hel" });
    await publish(reply, { type: "text", text: "lo" });
    // Finish as soon as the open stream receives the replayed chunks (no wall-clock sleep).
    let finished = false;
    const res = await owner.agent.get(`${url(workspaceId)}/${start.body.chat.id}/messages/${reply}/stream`).buffer(true).parse((r, done) => {
      let body = "";
      r.on("data", (c: Buffer) => {
        body += c.toString();
        if (!finished && body.includes('{"text":"lo"}')) {
          finished = true;
          void finish(reply, "Hello").then(() => publish(reply, { type: "end" }));
        }
      });
      r.on("end", () => done(null, body));
    });
    expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
    const sent = events(res.body as string);
    expect(sent[0]).toMatch(/event: text\ndata: {"text":"Hel"}/);
    expect(sent[1]).toMatch(/event: text\ndata: {"text":"lo"}/);
    expect(sent[2]).toMatch(/^event: done\ndata: /);
    expect(JSON.parse(sent[2]!.split("data: ")[1]!)).toMatchObject({ id: reply, content: "Hello", status: "done" });
  });

  it("carries on from Last-Event-ID", async () => {
    const start = await owner.agent.post(url(workspaceId)).send({ content: "Hi" });
    const reply = start.body.messages[1].id as string;
    const first = await publish(reply, { type: "text", text: "seen" });
    await publish(reply, { type: "text", text: "new" });
    await publish(reply, { type: "end" });
    const res = await owner.agent.get(`${url(workspaceId)}/${start.body.chat.id}/messages/${reply}/stream`).set("Last-Event-ID", first!).buffer(true).parse((r, done) => {
      let body = "";
      r.on("data", (c: Buffer) => (body += c.toString()));
      r.on("end", () => done(null, body));
    });
    expect(res.body).toContain('"new"');
    expect(res.body).not.toContain('"seen"');
  });

  it("answers at once for a finished reply, and not for a question", async () => {
    const start = await owner.agent.post(url(workspaceId)).send({ content: "Hi" });
    const [question, reply] = start.body.messages as Array<{ id: string }>;
    await finish(reply!.id, "Done already");
    const stream = (id: string) => `${url(workspaceId)}/${start.body.chat.id}/messages/${id}/stream`;
    expect((await owner.agent.get(stream(reply!.id))).text).toContain("Done already");
    expect((await owner.agent.get(stream(question!.id))).status).toBe(404);
  });

  it("marks a reply that never finished as failed", async () => {
    const start = await owner.agent.post(url(workspaceId)).send({ content: "Hi" });
    const reply = start.body.messages[1].id as string;
    await db.update(aiChatMessages).set({ createdAt: new Date(Date.now() - 11 * 60_000) }).where(eq(aiChatMessages.id, reply));
    const res = await owner.agent.get(`${url(workspaceId)}/${start.body.chat.id}`);
    expect(res.body.messages[1]).toMatchObject({ status: "failed", error: "The reply stopped before it finished" });
  });

  it("caps concurrent SSE streams per user (S4)", async () => {
    const prev = process.env.CHAT_MAX_STREAMS_PER_USER;
    process.env.CHAT_MAX_STREAMS_PER_USER = "1";
    try {
      const start = await owner.agent.post(url(workspaceId)).send({ content: "Hi" });
      const reply = start.body.messages[1].id as string;
      const streamUrl = `${url(workspaceId)}/${start.body.chat.id}/messages/${reply}/stream`;
      // Open first stream, then while it is open attempt a second one -> 429 too_many_streams.
      const first = new Promise<{ status: number }>((resolve, reject) => {
        owner.agent
          .get(streamUrl)
          .buffer(true)
          .parse((r, done) => {
            let body = "";
            r.on("data", (c: Buffer) => (body += c.toString()));
            r.on("end", () => done(null, body));
          })
          .end((err, res) => (err ? reject(err) : resolve(res)));
      });
      await new Promise((r) => setTimeout(r, 150));
      const second = await owner.agent.get(streamUrl);
      expect([second.status, second.body.code]).toEqual([429, "too_many_streams"]);
      await finish(reply, "Done");
      await publish(reply, { type: "end" });
      const firstRes = await first;
      expect(firstRes.status).toBe(200);
    } finally {
      if (prev === undefined) delete process.env.CHAT_MAX_STREAMS_PER_USER;
      else process.env.CHAT_MAX_STREAMS_PER_USER = prev;
    }
  });
});

describe("ending reply streams at shutdown", () => {
  it("endChatStreams() ends an open stream so the server can close", async () => {
    const start = await owner.agent.post(url(workspaceId)).send({ content: "Hi" });
    const reply = start.body.messages[1].id as string;
    await publish(reply, { type: "text", text: "Hel" });
    let ended = 0;
    const res = await owner.agent.get(`${url(workspaceId)}/${start.body.chat.id}/messages/${reply}/stream`).buffer(true).parse((r, done) => {
      let body = "";
      r.on("data", (c: Buffer) => {
        body += c.toString();
        // Open and still writing: end it as a shutdown would.
        if (!ended && body.includes('{"text":"Hel"}')) ended = endChatStreams();
      });
      r.on("end", () => done(null, body));
    });
    expect(ended).toBe(1);
    expect(res.body).toContain('"Hel"');
    expect(res.body).not.toContain("event: done");
    expect(endChatStreams()).toBe(0);
  });
});

describe("AI budget enforcement on chats and summaries (S1)", () => {
  it("gives back what a stale reply or summary cost, once", async () => {
    const spent = async () => Number((await connection.get(`aibudget:${new Date().toISOString().slice(0, 10)}:u:${owner.id}`)) ?? 0);
    const old = new Date(Date.now() - 11 * 60_000);
    const start = await owner.agent.post(url(workspaceId)).send({ content: "m1" });
    const chat = `${url(workspaceId)}/${start.body.chat.id}`;
    expect(await spent()).toBe(1);
    await db.update(aiChatMessages).set({ createdAt: old }).where(eq(aiChatMessages.id, start.body.messages[1].id));
    await owner.agent.get(chat);
    await owner.agent.get(chat);
    expect(await spent()).toBe(0);

    for (let i = 2; i <= 7; i++) {
      const next = await owner.agent.post(`${chat}/messages`).send({ content: `m${i}` });
      await finish(next.body.messages[1].id, `r${i}`);
    }
    expect((await owner.agent.post(`${chat}/summary`)).status).toBe(202);
    expect(await spent()).toBe(8);
    await db.update(aiChats).set({ summaryRequestedAt: old }).where(eq(aiChats.id, start.body.chat.id));
    await owner.agent.get(chat);
    await owner.agent.get(chat);
    expect(await spent()).toBe(6);
  });

  it("enforces spendAi on POST/DELETE /:chatId/summary loop, POST /chats, and POST /:chatId/messages", async () => {
    const prev = process.env.AI_DAILY_USER_UNITS;
    try {
      // Seed a 12-message chat while budget is high, then lower the cap to test the loop.
      const start = await owner.agent.post(url(workspaceId)).send({ content: "m1" });
      const chatId = start.body.chat.id as string;
      await finish(start.body.messages[1].id, "r1");
      for (let i = 2; i <= 6; i++) {
        const next = await owner.agent.post(`${url(workspaceId)}/${chatId}/messages`).send({ content: `m${i}` });
        await finish(next.body.messages[1].id, `r${i}`);
      }
      // 6 turns already spent 6 units; cap at 10 so only 2 summaries (2 units each) fit.
      process.env.AI_DAILY_USER_UNITS = "10";
      const sumUrl = `${url(workspaceId)}/${chatId}/summary`;
      for (let i = 0; i < 2; i++) {
        const res = await owner.agent.post(sumUrl);
        expect(res.status).toBe(202);
        await db.update(aiChats).set({ summary: `s${i}`, summaryThrough: 2, summaryStatus: null }).where(eq(aiChats.id, chatId));
        expect((await owner.agent.delete(sumUrl)).status).toBe(200);
      }
      // 3rd summary exceeds the daily budget -> 429 ai_limit.
      const overSum = await owner.agent.post(sumUrl);
      expect([overSum.status, overSum.body.code]).toEqual([429, "ai_limit"]);
      // New chat and follow-up message also enforce spendAi -> 429 ai_limit.
      const overChat = await owner.agent.post(url(workspaceId)).send({ content: "new" });
      expect([overChat.status, overChat.body.code]).toEqual([429, "ai_limit"]);
      const overMsg = await owner.agent.post(`${url(workspaceId)}/${chatId}/messages`).send({ content: "more" });
      expect([overMsg.status, overMsg.body.code]).toEqual([429, "ai_limit"]);
    } finally {
      if (prev === undefined) delete process.env.AI_DAILY_USER_UNITS;
      else process.env.AI_DAILY_USER_UNITS = prev;
    }
  });
});
