import {
  LEARN_DELAY_MS,
  PREFERENCES_JOB,
  PREFERENCES_QUEUE,
  preferencesJobId,
  type PreferencesJobData,
  BREW_ANALYSIS_JOB,
  BREW_ANALYSIS_QUEUE,
  brewAnalysisJobId,
  RATE_REMINDER_JOB,
  rateReminderJobId,
  REMINDER_QUEUE,
  STEEP_REMINDER_JOB,
  steepReminderJobId,
  GREEN_LOW_JOB,
  ROASTED_LOW_JOB,
  RECAP_SUMMARY_JOB,
  RECAP_SUMMARY_QUEUE,
  recapSummaryJobId,
  type RecapSummaryJobData,
  RECAP_TICK_JOB,
  BEAN_REST_TICK_JOB,
  BEAN_REST_TICK_PATTERN,
  BEAN_REST_TICK_SCHEDULER,
  type BeanRestTickJobData,
  RECAP_TICK_PATTERN,
  RECAP_TICK_SCHEDULER,
  type BrewAnalysisJobData,
  type GreenLowJobData,
  type RoastedLowJobData,
  type RecapTickJobData,
  type RateReminderJobData,
  type SteepReminderJobData,
  backupCron,
  DB_BACKUP_JOB,
  DB_BACKUP_SCHEDULER,
  MAINTENANCE_QUEUE,
  type DbBackupJobData,
  PARAMETER_SUGGESTION_JOB,
  PARAMETER_SUGGESTION_QUEUE,
  type ParameterSuggestionJobData,
  AI_PREVIEW_JOB,
  AI_CHECK_JOB,
  AI_CHECK_QUEUE,
  AI_PREVIEW_QUEUE,
  type AiCheckJobData,
  type AiCheckResult,
  type AiPreviewJobData,
  BEAN_REVIEW_JOB,
  BEAN_REVIEW_QUEUE,
  CHAT_JOB,
  CHAT_QUEUE,
  CHAT_SUMMARY_JOB,
  chatJobId,
  chatSummaryJobId,
  type ChatJobData,
  type ChatSummaryJobData,
  type ChatJobPhoto,
  LABEL_READ_JOB,
  LABEL_READ_QUEUE,
  type LabelReadResult,
  type LabelReadJobData,
  GRINDER_LOOKUP_JOB,
  GRINDER_LOOKUP_QUEUE,
  type GrinderLookupJobData,
  type GrinderLookupResult,
  type BeanReviewJobData,
  type BeanReviewResult,
  RESEARCH_DRAFT_JOB,
  RESEARCH_DRAFT_QUEUE,
  type ResearchDraftJobData,
  type ResearchDraftResult,
} from "@barista/shared/jobs";
import type { AiRequest, BackupSettings } from "@barista/shared/schema";
import { randomUUID } from "node:crypto";
import { Queue, QueueEvents } from "bullmq";
import { Redis } from "ioredis";
import { backupTimezone, beanReviewTimeoutMs, config, labelReadTimeoutMs, labelWebTimeoutMs, previewTimeoutMs, researchDraftTimeoutMs } from "./config.js";

// Without a listener, connection errors (e.g. Redis restarting) are
// unhandled; each is logged once until the message changes.
function logErrors(emitter: { on(event: "error", listener: (err: Error) => void): unknown }, label: string | null): void {
  let last = "";
  emitter.on("error", (err: Error) => {
    if (label && err.message !== last) console.error(`${label} error:`, err.message);
    last = err.message;
  });
}

// Producer side of the brew-analysis queue (docs/api/llm-contract.md §9).
export const connection = new Redis(config.redis.url, {
  maxRetriesPerRequest: 1,
  ...(config.redis.password ? { password: config.redis.password } : {}),
});
logErrors(connection, "Queue Redis");

// Failed jobs kept for a look in Redis: the newest 100, for up to a week.
// Only for jobs with a fresh id each time: a job with a fixed id (an
// analysis, a chat reply, a summary) is removed when it fails, because a
// kept one would make Try again's add() a no-op.
const KEEP_FAILED = { count: 100, age: 7 * 24 * 3600 } as const;

// Every queue, so closeQueue() closes them all.
const queues: Queue[] = [];
function track<Q extends Queue>(queue: Q, label: string | null): Q {
  logErrors(queue, label);
  queues.push(queue);
  return queue;
}

export const brewAnalysisQueue = track(new Queue<BrewAnalysisJobData>(BREW_ANALYSIS_QUEUE, { connection }), "Brew analysis queue");

// Delayed rate-later reminders (docs/api/notifications.md §1b).
// Both kinds of reminder share the queue; the job name says which.
export const reminderQueue = track(new Queue<ReminderJobData>(REMINDER_QUEUE, { connection }), "Reminder queue");

export class QueueUnavailableError extends Error {
  constructor(message: string, readonly unconfirmed = false) {
    super(message);
  }
}
class RedisDeadline extends QueueUnavailableError {}

// BullMQ waits for Redis to come back rather than failing, which would hang the
// request; give up after a few seconds so the API can answer 503.
const ENQUEUE_TIMEOUT_MS = 3000;

// Runs a queue call, as QueueUnavailableError if Redis doesn't answer in time.
async function withTimeout<T>(work: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RedisDeadline("Timed out reaching Redis")), ENQUEUE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work(), timeout]);
  } catch (err) {
    if (err instanceof QueueUnavailableError) throw err;
    throw new QueueUnavailableError(err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
  }
}

export function acknowledgementLost(err: unknown): boolean {
  return err instanceof RedisDeadline || /connection is closed|socket|ECONN|ETIMEDOUT|max retries per request/i.test(String(err));
}

// An acknowledgement can be lost after Redis accepted the job. Look up the
// same ID and keep the original attempt alive while reconciling.
async function confirmEnqueue<T, U>(queue: Queue, enqueue: () => Promise<T>, find: () => Promise<U | undefined>): Promise<T | U> {
  await withTimeout(() => queue.waitUntilReady());
  if (connection.status !== "ready") throw new QueueUnavailableError("Redis is disconnected");
  const pending = Promise.resolve().then(enqueue);
  try {
    return await withTimeout(() => pending);
  } catch (err) {
    if (!acknowledgementLost(err)) throw err;
    const found = await withTimeout(find).catch(() => undefined);
    if (found !== undefined) return found;
    if (err instanceof RedisDeadline) {
      try {
        return await withTimeout(() => pending);
      } catch (lateError) {
        if (!acknowledgementLost(lateError)) throw lateError;
      }
    }
    throw new QueueUnavailableError("Redis did not confirm that the job was queued", true);
  }
}

// The caller already has a pending row or a fixed job ID to wait on.
async function enqueuePending(queue: Queue, jobId: string, add: () => Promise<unknown>): Promise<void> {
  try {
    await confirmEnqueue(queue, add, () => queue.getJob(jobId));
  } catch (err) {
    if (!(err instanceof QueueUnavailableError) || !err.unconfirmed) throw err;
    console.error(`Could not confirm enqueue on ${queue.name} for ${jobId}`);
  }
}

// auto: queued by auto-analyze, after delayMs (docs/api/analysis.md §8).
// note: a one-off note from whoever asked (docs/api/auth.md §1c).
export interface AnalysisJobOptions {
  auto?: boolean;
  delayMs?: number;
  note?: string;
}

export async function enqueueBrewAnalysis(brewLogId: string, { auto = false, delayMs = 0, note }: AnalysisJobOptions = {}): Promise<string> {
  const data: BrewAnalysisJobData = auto ? { brewLogId, auto: true } : { brewLogId, ...(note ? { note } : {}) };
  const jobId = brewAnalysisJobId(brewLogId);
  if (!auto) {
    const waiting = await withTimeout(async () => {
      const job = await brewAnalysisQueue.getJob(jobId);
      return job && await job.isDelayed() ? job : undefined;
    });
    if (waiting) {
      // An automatic analysis still waiting: run it now, as asked for.
      return confirmEnqueue(brewAnalysisQueue, async () => {
        await waiting.updateData(data);
        await waiting.promote().catch(() => undefined);
        return jobId;
      }, async () => {
        const job = await brewAnalysisQueue.getJob(jobId);
        return job && !job.data.auto && !(await job.isDelayed()) ? jobId : undefined;
      });
    }
  }
  // Same jobId while waiting/active: BullMQ keeps the existing job.
  const job = await confirmEnqueue(brewAnalysisQueue, () => brewAnalysisQueue.add(BREW_ANALYSIS_JOB, data, {
    jobId,
    delay: delayMs,
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: true,
    removeOnFail: true,
  }), () => brewAnalysisQueue.getJob(jobId));
  return job.id ?? jobId;
}

// A deleted brew's automatic analysis that hasn't started (the worker skips
// deleted brews anyway; this keeps the queue tidy).
export function cancelWaitingAnalysis(brewLogId: string): Promise<void> {
  return withTimeout(async () => {
    const job = await brewAnalysisQueue.getJob(brewAnalysisJobId(brewLogId));
    if (job && (await job.isDelayed())) await job.remove();
  });
}

// "Suggest parameters" (docs/api/analysis.md §8b): one job per request, its
// row already saved as pending. Retried like an analysis.
export const parameterSuggestionQueue = track(new Queue<ParameterSuggestionJobData>(PARAMETER_SUGGESTION_QUEUE, { connection }), "Parameter suggestion queue");

export async function enqueueParameterSuggestion(suggestionId: string): Promise<void> {
  const jobId = `suggest-${suggestionId}`;
  await enqueuePending(
    parameterSuggestionQueue,
    jobId,
    () => parameterSuggestionQueue.add(PARAMETER_SUGGESTION_JOB, { suggestionId }, {
      jobId,
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: true,
      removeOnFail: true,
    }),
  );
}

// Learning preferences (docs/api/llm-contract.md §9g): one job per person
// and workspace; while one waits, more signals join it. Not shown, so
// failures are just dropped after the retries.
export const preferencesQueue = track(new Queue<PreferencesJobData>(PREFERENCES_QUEUE, { connection }), null);
export async function enqueueLearnPreferences(data: PreferencesJobData, delayMs = LEARN_DELAY_MS): Promise<void> {
  const jobId = preferencesJobId(data.userId, data.workspaceId);
  await enqueuePending(
    preferencesQueue,
    jobId,
    () => preferencesQueue.add(PREFERENCES_JOB, data, {
      jobId,
      delay: delayMs,
      attempts: 2,
      backoff: { type: "exponential", delay: 10_000 },
      removeOnComplete: true,
      removeOnFail: true,
    }),
  );
}

// Previews (docs/api/analysis.md §8d): the worker builds what would be sent
// and the request waits for it. Finished jobs stay a minute, so the answer
// can still be read if it came before the wait began.
export const aiPreviewQueue = track(new Queue<AiPreviewJobData, AiRequest | null>(AI_PREVIEW_QUEUE, { connection }), "AI preview queue");
// removedBeforeStart: the job was still waiting and was taken off the queue,
// so no AI call was made for it (SEC-05: only then is the budget given back).
export class JobTimeoutError extends Error {
  constructor(
    message: string,
    readonly removedBeforeStart = false,
  ) {
    super(message);
  }
}
const NOT_STARTED = new Set(["waiting", "wait", "delayed", "prioritized", "waiting-children"]);

// Waiting for a job's answer needs a blocking connection of its own, and a
// QueueEvents per queue; made on first use.
let waitConnection: Redis | null = null;
const queueEvents = new Map<string, QueueEvents>();
// Adds a job and waits for its return value (finished jobs stay a minute,
// so the answer can still be read if it came before the wait began). A
// timeout removes the job and throws JobTimeoutError; a failed job
// rejects with its reason.
async function addAndWait<D, R>(queue: Queue<D, R>, name: string, data: D, timeoutMs: number): Promise<R> {
  const events = await withTimeout(async () => {
    if (!waitConnection) {
      waitConnection = new Redis(config.redis.url, { maxRetriesPerRequest: null, ...(config.redis.password ? { password: config.redis.password } : {}) });
      logErrors(waitConnection, "Queue events Redis");
    }
    let e = queueEvents.get(queue.name);
    if (!e) {
      e = new QueueEvents(queue.name, { connection: waitConnection });
      logErrors(e, `Queue events "${queue.name}"`);
      queueEvents.set(queue.name, e);
    }
    await e.waitUntilReady();
    return e;
  });
  // bullmq's name type is generic over the data; this queue only has the one job name.
  const jobId = randomUUID();
  const job = await confirmEnqueue(queue, () => queue.add(name as never, data as never, {
    jobId,
    removeOnComplete: { age: 60 },
    removeOnFail: { age: 60 },
  }), () => queue.getJob(jobId));
  try {
    return (await job.waitUntilFinished(events, timeoutMs)) as R;
  } catch (err) {
    if (err instanceof Error && /timed out/i.test(err.message)) {
      // Nobody's waiting for it any more. An active job is locked and can't be removed.
      const state = await job.getState().catch(() => "unknown");
      const removed = await job.remove().then(
        () => true,
        () => false,
      );
      throw new JobTimeoutError(err.message, removed && NOT_STARTED.has(state));
    }
    throw err;
  }
}

export function previewAiRequest(data: AiPreviewJobData): Promise<AiRequest | null> {
  return addAndWait(aiPreviewQueue, AI_PREVIEW_JOB, data, previewTimeoutMs());
}

// Reading a bean label (docs/api/bean-label.md §4d): an AI call, so a longer
// wait; not retried (the person tries again).
export const labelReadQueue = track(new Queue<LabelReadJobData, LabelReadResult>(LABEL_READ_QUEUE, { connection }), "Label queue");
export function readBeanLabel(data: LabelReadJobData): Promise<LabelReadResult> {
  return addAndWait(labelReadQueue, LABEL_READ_JOB, data, data.lookUp ? labelWebTimeoutMs() : labelReadTimeoutMs());
}

// Looking a grinder up on the web (docs/api/grinders.md §3b, "lookup"): the
// same, and it waits as long as a bean's web lookup.
export const grinderLookupQueue = track(new Queue<GrinderLookupJobData, GrinderLookupResult>(GRINDER_LOOKUP_QUEUE, { connection }), "Grinder lookup queue");
export function requestGrinderLookup(data: GrinderLookupJobData): Promise<GrinderLookupResult> {
  return addAndWait(grinderLookupQueue, GRINDER_LOOKUP_JOB, data, labelWebTimeoutMs());
}

// A draft of a bean's Review (docs/api/analysis.md §8e): the same, an AI call
// the request waits for.
export const beanReviewQueue = track(new Queue<BeanReviewJobData, BeanReviewResult | null>(BEAN_REVIEW_QUEUE, { connection }), "Bean review queue");
export function requestBeanReview(data: BeanReviewJobData): Promise<BeanReviewResult | null> {
  return addAndWait(beanReviewQueue, BEAN_REVIEW_JOB, data, beanReviewTimeoutMs());
}

// Research drafts from text (docs/api/research.md §1f, "Drafts"): the same,
// an AI call the request waits for; nothing stored.
export const researchDraftQueue = track(new Queue<ResearchDraftJobData, ResearchDraftResult>(RESEARCH_DRAFT_QUEUE, { connection }), "Research draft queue");
export function requestResearchDrafts(data: ResearchDraftJobData): Promise<ResearchDraftResult> {
  return addAndWait(researchDraftQueue, RESEARCH_DRAFT_JOB, data, researchDraftTimeoutMs());
}

// A chat reply (docs/api/llm-contract.md §9e): one attempt, since a retry
// would repeat text the person has already read.
export const chatQueue = track(new Queue<ChatJobData | ChatSummaryJobData>(CHAT_QUEUE, { connection }), "Chat queue");
// Summarize and continue (docs/api/chat.md §12, "Long chats").
export async function enqueueChatSummary(chatId: string, through: number): Promise<void> {
  const jobId = chatSummaryJobId(chatId, through);
  await enqueuePending(chatQueue, jobId, () => chatQueue.add(CHAT_SUMMARY_JOB, { chatId }, { jobId, removeOnComplete: true, removeOnFail: true }));
}
export async function enqueueChatReply(messageId: string, photos: ChatJobPhoto[]): Promise<void> {
  const jobId = chatJobId(messageId);
  await enqueuePending(chatQueue, jobId, () => chatQueue.add(CHAT_JOB, { messageId, photos }, { jobId, removeOnComplete: true, removeOnFail: true }));
}

// Settings' model list and Test (docs/api/workspaces.md §2d).
export const aiCheckQueue = track(new Queue<AiCheckJobData, AiCheckResult>(AI_CHECK_QUEUE, { connection }), "AI check queue");
export function checkAi(data: AiCheckJobData): Promise<AiCheckResult> {
  return addAndWait(aiCheckQueue, AI_CHECK_JOB, data, labelReadTimeoutMs());
}

// Same timeout as the analysis; the caller treats failure as "no reminder".
export function enqueueRateReminder(data: RateReminderJobData, delayMs: number): Promise<void> {
  return enqueueReminder(RATE_REMINDER_JOB, rateReminderJobId(data.brewLogId), data, delayMs);
}
// Only while it waits: one being sent can't be taken back.
export function cancelRateReminder(brewLogId: string): Promise<void> {
  return withTimeout(async () => {
    const job = await reminderQueue.getJob(rateReminderJobId(brewLogId));
    if (job && (await job.isDelayed())) await job.remove();
  });
}
export function enqueueSteepReminder(data: SteepReminderJobData, delayMs: number): Promise<void> {
  return enqueueReminder(STEEP_REMINDER_JOB, steepReminderJobId(data.brewLogId), data, delayMs);
}

// Sent right away; each crossing below the threshold is its own job.
export function enqueueGreenLow(data: GreenLowJobData): Promise<void> {
  return enqueueReminder(GREEN_LOW_JOB, undefined, data, 0);
}
export function enqueueRoastedLow(data: RoastedLowJobData): Promise<void> {
  return enqueueReminder(ROASTED_LOW_JOB, undefined, data, 0);
}

type ReminderJobData = RateReminderJobData | SteepReminderJobData | GreenLowJobData | RoastedLowJobData | RecapTickJobData | BeanRestTickJobData;
async function enqueueReminder(name: string, jobId: string | undefined, data: ReminderJobData, delayMs: number): Promise<void> {
  await withTimeout(() =>
    reminderQueue.add(name, data, {
      ...(jobId ? { jobId } : {}),
      delay: delayMs,
      attempts: 3,
      backoff: { type: "exponential", delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: jobId ? true : KEEP_FAILED,
    })
  );
}

// A recap's AI summary (docs/api/llm-contract.md §9f): its row already
// pending; retried once.
export const recapSummaryQueue = track(new Queue<RecapSummaryJobData>(RECAP_SUMMARY_QUEUE, { connection }), "Recap summary queue");
export async function enqueueRecapSummary(recapId: string): Promise<void> {
  const jobId = recapSummaryJobId(recapId);
  await enqueuePending(
    recapSummaryQueue,
    jobId,
    () => recapSummaryQueue.add(RECAP_SUMMARY_JOB, { recapId }, { jobId, attempts: 2, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: true, removeOnFail: true }),
  );
}

// The recap tick (docs/api/notifications.md §1b, "Recaps"): every quarter
// hour, for whoever's recap time has come. Set (or reset) at start-up.
export async function syncRecapSchedule(): Promise<void> {
  await withTimeout(() =>
    reminderQueue.upsertJobScheduler(RECAP_TICK_SCHEDULER, { pattern: RECAP_TICK_PATTERN }, { name: RECAP_TICK_JOB, data: {}, opts: { removeOnComplete: true, removeOnFail: KEEP_FAILED } })
  );
}
// Resting beans' reminders (docs/api/notifications.md §1b): the same kind of tick.
export async function syncBeanRestSchedule(): Promise<void> {
  await withTimeout(() =>
    reminderQueue.upsertJobScheduler(BEAN_REST_TICK_SCHEDULER, { pattern: BEAN_REST_TICK_PATTERN }, { name: BEAN_REST_TICK_JOB, data: {}, opts: { removeOnComplete: true, removeOnFail: KEEP_FAILED } })
  );
}

// Scheduled server backups (docs/api/server.md §10): a job scheduler that
// runs the database dump on the admins' schedule, and one-off runs.
export const maintenanceQueue = track(new Queue<DbBackupJobData>(MAINTENANCE_QUEUE, { connection }), "Maintenance queue");

const BACKUP_JOB_OPTS = { attempts: 2, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: true, removeOnFail: KEEP_FAILED } as const;

// Makes the scheduler match the settings: created or moved, or removed when off.
export async function syncBackupSchedule(settings: BackupSettings): Promise<void> {
  const pattern = backupCron(settings);
  if (!pattern) {
    await withTimeout(() => maintenanceQueue.removeJobScheduler(DB_BACKUP_SCHEDULER));
    return;
  }
  await withTimeout(() =>
    maintenanceQueue.upsertJobScheduler(DB_BACKUP_SCHEDULER, { pattern, tz: backupTimezone() }, { name: DB_BACKUP_JOB, data: { reason: "schedule" }, opts: BACKUP_JOB_OPTS })
  );
}

// When the next scheduled dump runs, or null when off.
export async function nextBackupAt(): Promise<string | null> {
  const scheduler = await withTimeout(() => maintenanceQueue.getJobScheduler(DB_BACKUP_SCHEDULER));
  return scheduler?.next ? new Date(scheduler.next).toISOString() : null;
}

export async function enqueueBackupNow(): Promise<void> {
  await withTimeout(() => maintenanceQueue.add(DB_BACKUP_JOB, { reason: "manual" }, BACKUP_JOB_OPTS));
}

// GET /health: whether Redis answers, within the enqueue timeout.
export async function pingRedis(): Promise<boolean> {
  return withTimeout(() => connection.ping()).then(
    (reply) => reply === "PONG",
    () => false,
  );
}

export async function closeQueue(): Promise<void> {
  await Promise.all([...queues.map((q) => q.close()), ...[...queueEvents.values()].map((e) => e.close())]);
  connection.disconnect();
  waitConnection?.disconnect();
}
