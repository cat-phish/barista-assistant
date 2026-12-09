// Whether a workspace has AI, and from where (docs/api/workspaces.md §2d).
import { aiSource, type AiSource } from "@barista/shared/aiConfig";
import type { AiCheckJobData } from "@barista/shared/jobs";
import { workspaceAiConfigs } from "@barista/shared/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Response } from "express";
import { db, type Database } from "./db.js";
import { sendError } from "./http.js";
import { checkAi, connection, JobTimeoutError, QueueUnavailableError } from "./queue.js";
import { getAiEnvStatus, getServerAi } from "./serverSettings.js";

export interface AiStatus {
  available: boolean;
  source: AiSource | null;
  model: string | null; // the main model in use
}

export async function aiStatus(workspaceId: string, reader: Pick<Database, "select"> = db): Promise<AiStatus> {
  const [[own], server, env] = await Promise.all([
    reader.select({ model: workspaceAiConfigs.model }).from(workspaceAiConfigs).where(eq(workspaceAiConfigs.workspaceId, workspaceId)),
    getServerAi(reader),
    getAiEnvStatus(reader),
  ]);
  const source = aiSource(Boolean(own), server, env.configured);
  const model = source === "workspace" ? own!.model : source === "server" ? server.model : source === "env" ? env.model : null;
  return { available: source !== null, source, model };
}

// Settings' model list and Test: the worker's answer, or why it didn't come.
export async function sendAiCheck(res: Response, data: AiCheckJobData): Promise<void> {
  try {
    res.json(await checkAi(data));
  } catch (err) {
    if (err instanceof JobTimeoutError) {
      sendError(res, 504, "The AI didn't answer in time. Try again shortly.");
      return;
    }
    if (err instanceof QueueUnavailableError) {
      sendError(res, 503, "This is temporarily unavailable. Try again shortly.");
      return;
    }
    throw err;
  }
}

// What a request costs against the daily budget (SEC-82): web lookups and
// photo reads are the dearest.
export const AI_COST = { analysis: 1, suggestion: 2, review: 2, label: 3, labelWeb: 5, recap: 2, researchDraft: 1, chat: 1, chatSummary: 2, preferences: 1 } as const;
const limit = (name: string, fallback: number): number => (Number(process.env[name]) > 0 ? Number(process.env[name]) : fallback);
const BUDGET_TTL_SECONDS = 36 * 60 * 60;
// A job still pending after this long is longer than any takes: the worker died.
export const STALE_MS = 10 * 60_000;
// What a row was charged, so it can be given back if the row goes stale.
const chargeKey = (rowId: string): string => `aicharge:${rowId}`;

// Atomic check-and-increment across user & workspace daily keys, setting TTL if missing.
const SPEND_AI_LUA = `
local cost = tonumber(ARGV[1])
local uCap = tonumber(ARGV[2])
local wCap = tonumber(ARGV[3])
local ttl = tonumber(ARGV[4])
local uVal = tonumber(redis.call("GET", KEYS[1]) or "0")
local wVal = tonumber(redis.call("GET", KEYS[2]) or "0")
if (uVal + cost) > uCap or (wVal + cost) > wCap then
  return 0
end
redis.call("INCRBY", KEYS[1], cost)
if redis.call("TTL", KEYS[1]) < 0 then redis.call("EXPIRE", KEYS[1], ttl) end
redis.call("INCRBY", KEYS[2], cost)
if redis.call("TTL", KEYS[2]) < 0 then redis.call("EXPIRE", KEYS[2], ttl) end
return 1
`;

// Atomic floor-at-zero decrement on the budget day's keys (avoids going negative).
const REFUND_AI_LUA = `
local cost = tonumber(ARGV[1])
for i = 1, #KEYS do
  local cur = tonumber(redis.call("GET", KEYS[i]) or "0")
  if cur > 0 then
    local next = cur - cost
    if next <= 0 then
      redis.call("SET", KEYS[i], 0, "KEEPTTL")
    else
      redis.call("DECRBY", KEYS[i], cost)
    end
  end
end
return 1
`;

// Atomic compare-and-delete for in-flight lock release.
const RELEASE_SLOT_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

// Before queueing a (paid) AI job: requireAi, then counts `cost` against the
// person's and the workspace's daily budget (UTC day; AI_DAILY_USER_UNITS,
// AI_DAILY_WORKSPACE_UNITS). Sends 429 `ai_limit` and returns null when spent.
// Returns an idempotent refund function bound to the charged UTC day so
// refunds around UTC midnight always credit the right day.
// failClosed (the research draft route, SEC-05): when Redis can't count it,
// refuse with 503 rather than let it through.
// rowId: the row the job fills in; the charge is noted for refundStaleAi.
const utcDay = (): string => new Date().toISOString().slice(0, 10);
const budgetKeys = (workspaceId: string, userId: string, day = utcDay()): [string, string] => [
  `aibudget:${day}:u:${userId}`,
  `aibudget:${day}:w:${workspaceId}`,
];

export type AiRefund = () => Promise<void>;

export async function spendAi(res: Response, workspaceId: string, userId: string, cost: number, opts: { failClosed?: boolean; reader?: Pick<Database, "select">; rowId?: string } = {}): Promise<AiRefund | null> {
  if (!(await requireAi(res, workspaceId, opts.reader))) return null;
  const day = utcDay();
  const [userKey, workspaceKey] = budgetKeys(workspaceId, userId, day);
  const userCap = limit("AI_DAILY_USER_UNITS", 100);
  const workspaceCap = limit("AI_DAILY_WORKSPACE_UNITS", 1000);
  let charged = false;
  try {
    const ok = await connection.eval(SPEND_AI_LUA, 2, userKey, workspaceKey, cost, userCap, workspaceCap, BUDGET_TTL_SECONDS);
    if (Number(ok) !== 1) {
      sendError(res, 429, "This is over today's AI limit for you or this workspace. Try again tomorrow.", { code: "ai_limit" });
      return null;
    }
    charged = true;
    if (opts.rowId) await connection.set(chargeKey(opts.rowId), JSON.stringify({ workspaceId, userId, cost, day }), "EX", BUDGET_TTL_SECONDS);
  } catch (err) {
    if (opts.failClosed) {
      console.error("AI budget check failed, refusing the request:", err instanceof Error ? err.message : err);
      sendError(res, 503, "This is temporarily unavailable. Try again shortly.");
      return null;
    }
    console.error("AI budget check failed, letting the request through:", err instanceof Error ? err.message : err);
  }
  let refunded = false;
  return async () => {
    if (!charged || refunded) return;
    refunded = true;
    if (opts.rowId) await connection.del(chargeKey(opts.rowId)).catch((err: Error) => console.error("AI charge note not removed:", err.message));
    await refundAi(workspaceId, userId, cost, day);
  };
}
// Gives back a stale row's charge, once. Rows nobody was charged for
// (automatic summaries, imported rows) have no note, so get nothing.
export async function refundStaleAi(rowId: string): Promise<void> {
  try {
    const note = await connection.getdel(chargeKey(rowId));
    if (!note) return;
    const { workspaceId, userId, cost, day } = JSON.parse(note) as { workspaceId: string; userId: string; cost: number; day: string };
    await refundAi(workspaceId, userId, cost, day);
  } catch (err) {
    console.error("AI stale refund failed:", err instanceof Error ? err.message : err);
  }
}
// Gives `cost` back when no AI call was made for it after all (SEC-05).
export async function refundAi(workspaceId: string, userId: string, cost: number, day = utcDay()): Promise<void> {
  try {
    const [userKey, workspaceKey] = budgetKeys(workspaceId, userId, day);
    await connection.eval(REFUND_AI_LUA, 2, userKey, workspaceKey, cost);
  } catch (err) {
    console.error("AI budget refund failed:", err instanceof Error ? err.message : err);
  }
}

// One call at a time per person for a route the request waits on (SEC-05):
// a Redis key with a TTL past the route's wait, released when it finishes.
// Sends 429 `ai_busy` when one is already running, 503 when Redis can't say.
// Returns the release function, or null when refused.
export async function holdAiSlot(res: Response, name: string, userId: string, ttlSeconds: number): Promise<(() => Promise<void>) | null> {
  const key = `aiinflight:${name}:u:${userId}`;
  const token = randomUUID();
  try {
    if ((await connection.set(key, token, "EX", ttlSeconds, "NX")) !== "OK") {
      sendError(res, 429, "This is already running for you. Wait for it to finish.", { code: "ai_busy" });
      return null;
    }
  } catch (err) {
    console.error("AI in-flight check failed, refusing the request:", err instanceof Error ? err.message : err);
    sendError(res, 503, "This is temporarily unavailable. Try again shortly.");
    return null;
  }
  return async () => {
    try {
      await connection.eval(RELEASE_SLOT_LUA, 1, key, token);
    } catch (err) {
      console.error("AI in-flight release failed (it expires on its own):", err instanceof Error ? err.message : err);
    }
  };
}

// Keep the in-flight slot when Redis may still accept the first job.
export async function runChargedAiJob(
  res: Response,
  workspaceId: string,
  userId: string,
  options: { slot: string; timeoutMs: number; cost: number; failClosed?: boolean },
  run: (refund: AiRefund) => Promise<void>,
): Promise<void> {
  const release = await holdAiSlot(res, options.slot, userId, Math.ceil(options.timeoutMs / 1000) + 15);
  if (!release) return;
  let unconfirmed = false;
  try {
    const refund = await spendAi(res, workspaceId, userId, options.cost, options);
    if (!refund) return;
    try {
      await run(refund);
    } catch (err) {
      unconfirmed = err instanceof QueueUnavailableError && err.unconfirmed;
      if ((err instanceof QueueUnavailableError && !unconfirmed) || (err instanceof JobTimeoutError && err.removedBeforeStart)) await refund();
      throw err;
    }
  } finally {
    if (!unconfirmed) await release();
  }
}

// Before queueing an AI job: sends 409 and returns false when nothing would answer it.
export async function requireAi(res: Response, workspaceId: string, reader?: Pick<Database, "select">): Promise<boolean> {
  if ((await aiStatus(workspaceId, reader)).available) return true;
  sendError(res, 409, "No AI is set up for this workspace (Settings → AI)", { code: "ai_not_configured" });
  return false;
}
