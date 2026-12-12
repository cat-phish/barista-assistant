// Queues the worker adds jobs to (learning preferences, recap summaries):
// one Redis connection for all of them (and for clearing AI charge notes), made on first use and closed with
// them at shutdown. BullMQ leaves a connection it was handed open on
// close(), so closeProducer() disconnects it too.
import { aiChargeKey, MARK_AI_CHARGE_STARTED_LUA, REFUND_AI_CHARGE_LUA } from "@barista/shared/jobs";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { config } from "./config.js";

let connection: Redis | null = null;
const queues = new Map<string, Queue>();

// Logs a connection error once until the message changes, so a Redis restart
// doesn't flood the log; without a listener it would be unhandled.
export function logErrors(emitter: { on(event: "error", listener: (err: Error) => void): unknown }, label: string): void {
  let last = "";
  emitter.on("error", (err: Error) => {
    if (err.message !== last) console.error(`${label} error:`, err.message);
    last = err.message;
  });
}

function producerConnection(): Redis {
  if (!connection) {
    connection = new Redis(config.redis.url, { maxRetriesPerRequest: null, ...(config.redis.password ? { password: config.redis.password } : {}) });
    logErrors(connection, "Producer Redis");
  }
  return connection;
}

// A finished job (saved or failed) settles its charge: without this, a later
// stalled run of the same recap or chat would refund it. Never throws.
export async function clearAiCharge(rowId: string): Promise<void> {
  try {
    await producerConnection().del(aiChargeKey(rowId));
  } catch (err) {
    console.error("AI charge note not removed:", err instanceof Error ? err.message : err);
  }
}

export async function markAiChargeStarted(rowId: string): Promise<boolean> {
  return (await producerConnection().eval(MARK_AI_CHARGE_STARTED_LUA, 1, aiChargeKey(rowId))) === 1;
}

export async function refundDeletedAiCharge(rowId: string): Promise<void> {
  await producerConnection().eval(REFUND_AI_CHARGE_LUA, 1, aiChargeKey(rowId), "unstarted");
}

export function producerQueue<D>(name: string): Queue<D> {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue(name, { connection: producerConnection() });
    logErrors(queue, `Queue "${name}"`);
    queues.set(name, queue);
  }
  return queue as Queue<D>;
}

export async function closeProducer(): Promise<void> {
  await Promise.allSettled([...queues.values()].map((q) => q.close()));
  queues.clear();
  connection?.disconnect();
  connection = null;
}
