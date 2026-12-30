// Looking a grinder up on the web (docs/api/grinders.md §3b,
// docs/specs/features/F-GRINDER-DATA.md). The real worker isn't running here:
// a stand-in answers, and keeps the job it got.
import { GRINDER_LOOKUP_QUEUE, type GrinderLookupJobData, type GrinderLookupResult } from "@barista/shared/jobs";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connection as queueConnection, grinderLookupQueue } from "../src/queue.js";
import { addMember, newUser, newWorkspace } from "./helpers.js";

const parts = (clicks: number) => ({ turns: null, numbers: null, clicks, number: null });
const URL = "https://example.com/k6";
const RESULT: GrinderLookupResult = {
  specs: { burrSizeMm: { value: 48, url: URL } },
  typical: [{ method: "filter", style: null, from: 90, to: 120, published: { from: parts(90), to: parts(120) }, url: URL }],
  sources: [URL],
  error: null,
};
let worker: Worker<GrinderLookupJobData, GrinderLookupResult> | null = null;
let connection: Redis | null = null;
let received: GrinderLookupJobData | null = null;
async function startWorker(answer: () => Promise<GrinderLookupResult> = async () => RESULT): Promise<void> {
  connection = new Redis(process.env.REDIS_URL ?? "", { password: process.env.REDIS_PASSWORD, maxRetriesPerRequest: null });
  worker = new Worker<GrinderLookupJobData, GrinderLookupResult>(
    GRINDER_LOOKUP_QUEUE,
    (job) => {
      received = job.data;
      return answer();
    },
    { connection },
  );
  await worker.waitUntilReady();
}
afterEach(async () => {
  await worker?.close();
  connection?.disconnect();
  worker = null;
  received = null;
  delete process.env.LABEL_WEB_TIMEOUT_MS;
  delete process.env.AI_DAILY_USER_UNITS;
});

const DIAL = { dialStyle: "turns", clicksPerTurn: 60, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false };
async function setup(webLookups = true) {
  const owner = await newUser();
  const ws = (await newWorkspace(owner)).id;
  const base = `/api/workspaces/${ws}`;
  if (webLookups) expect((await owner.agent.patch(`${base}/settings`).send({ labelWebLookup: true })).status).toBe(200);
  const made = await owner.agent.post(`${base}/grinders`).send({ name: "Kingrinder K6", notes: "A gift", burrType: "conical", ...DIAL, startingSetting: 100 });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const spent = async () => Number((await queueConnection.get(`aibudget:${new Date().toISOString().slice(0, 10)}:u:${owner.id}`)) ?? 0);
  return { owner, ws, base, url: `${base}/grinders/${made.body.grinder.id}/lookup`, spent };
}

describe("looking a grinder up on the web", () => {
  it("test_GRINDER_DATA_3_4_queues_the_name_and_burrs_and_counts_as_5", async () => {
    await startWorker();
    const { owner, ws, base, url, spent } = await setup();
    const before = (await owner.agent.get(`${base}/grinders`)).body;
    const res = await owner.agent.post(url);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual(RESULT);
    // The dial is for the worker's sum; no notes, brews or settings.
    expect(received).toEqual({ workspaceId: ws, name: "Kingrinder K6", burrType: "conical", burrSizeMm: null, dial: DIAL, webContext: "high" });
    expect(await spent()).toBe(5);
    expect((await owner.agent.get(`${base}/grinders`)).body).toEqual(before); // nothing saved
  });

  it("test_GRINDER_DATA_1_2_is_for_editors_with_Web_lookups_on_whatever_readLabels_is", async () => {
    await startWorker();
    const { owner, ws, base, url, spent } = await setup(false);
    const viewer = await newUser();
    const barista = await newUser();
    await addMember(owner, ws, viewer, "viewer");
    await addMember(owner, ws, barista, "barista");
    const off = await owner.agent.post(url);
    expect(off.status).toBe(403);
    expect(off.body.error).toMatch(/web is turned off/);
    await owner.agent.patch(`${base}/settings`).send({ labelWebLookup: true, labelWebContext: "low", readLabels: false });
    expect((await viewer.agent.post(url)).status).toBe(403);
    expect((await (await newUser()).agent.post(url)).status).toBeGreaterThanOrEqual(403);
    expect(received).toBeNull();
    expect(await spent()).toBe(0);
    expect((await barista.agent.post(url)).status).toBe(200);
    expect(received!.webContext).toBe("low");
  });

  it("404 for a grinder of another workspace", async () => {
    const { owner, base, spent } = await setup();
    const other = await setup();
    expect((await owner.agent.post(`${base}/grinders/${other.url.split("/").at(-2)}/lookup`)).status).toBe(404);
    expect(await spent()).toBe(0);
  });

  it("429 while one is running, and over the daily limit", async () => {
    let finish!: () => void;
    const held = new Promise<GrinderLookupResult>((resolve) => { finish = () => resolve(RESULT); });
    await startWorker(() => held);
    const { owner, url, spent } = await setup();
    const first = owner.agent.post(url).then((r) => r);
    await vi.waitFor(() => expect(received).not.toBeNull());
    const busy = await owner.agent.post(url);
    expect([busy.status, busy.body.code]).toEqual([429, "ai_busy"]);
    finish();
    expect((await first).status).toBe(200);
    process.env.AI_DAILY_USER_UNITS = "9";
    const over = await owner.agent.post(url);
    expect([over.status, over.body.code]).toEqual([429, "ai_limit"]);
    expect(await spent()).toBe(5);
  });

  it("502 when the job fails, 503 when it can't be queued", async () => {
    const { owner, url, spent } = await setup();
    await startWorker(() => Promise.reject(new Error("no key")));
    expect((await owner.agent.post(url)).status).toBe(502);
    expect(await spent()).toBe(5);
    const spy = vi.spyOn(grinderLookupQueue, "add").mockRejectedValueOnce(new Error("definite rejection before dispatch"));
    try {
      expect((await owner.agent.post(url)).status).toBe(503);
      expect(await spent()).toBe(5); // given back
    } finally {
      spy.mockRestore();
    }
  });

  it("test_GRINDER_DATA_12_504_when_nobody_answers_in_time", async () => {
    const { owner, url, spent } = await setup();
    process.env.LABEL_WEB_TIMEOUT_MS = "300";
    const late = await owner.agent.post(url);
    expect(late.status).toBe(504);
    expect(late.body.error).toBe("This took too long. Try again.");
    expect(await spent()).toBe(0); // never started
  });
});
