// Queues the worker adds jobs to (learning preferences, recap summaries):
// one Redis connection for all of them, made on first use and closed with
// them at shutdown. BullMQ leaves a connection it was handed open on
// close(), so closeProducer() disconnects it too.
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

export function producerQueue<D>(name: string): Queue<D> {
  let queue = queues.get(name);
  if (!queue) {
    if (!connection) {
      connection = new Redis(config.redis.url, { maxRetriesPerRequest: null, ...(config.redis.password ? { password: config.redis.password } : {}) });
      logErrors(connection, "Producer Redis");
    }
    queue = new Queue(name, { connection });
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
