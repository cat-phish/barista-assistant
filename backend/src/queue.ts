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
  type BeanReviewJobData,
  type BeanReviewResult,
  RESEARCH_DRAFT_JOB,
  RESEARCH_DRAFT_QUEUE,
  type ResearchDraftJobData,
  type ResearchDraftResult,
} from "@barista/shared/jobs";
import type { AiRequest, BackupSettings } from "@barista/shared/schema";
import { Queue, QueueEvents } from "bullmq";
import { Redis } from "ioredis";
import { backupTimezone, beanReviewTimeoutMs, config, labelReadTimeoutMs, labelWebTimeoutMs, previewTimeoutMs, researchDraftTimeoutMs } from "./config.js";

// Producer side of the brew-analysis queue (docs/api/llm-contract.md §9).
export const connection = new Redis(config.redis.url, {
  maxRetriesPerRequest: 1,
  ...(config.redis.password ? { password: config.redis.password } : {}),
});

export const brewAnalysisQueue = new Queue<BrewAnalysisJobData>(BREW_ANALYSIS_QUEUE, { connection });

// Without a listener, connection errors (e.g. Redis restarting) are unhandled.
let lastError = "";
brewAnalysisQueue.on("error", (err: Error) => {
  if (err.message !== lastError) console.error("Brew analysis queue error:", err.message);
  lastError = err.message;
});

// Delayed rate-later reminders (docs/api/notifications.md §1b).
// Both kinds of reminder share the queue; the job name says which.
export const reminderQueue = new Queue<ReminderJobData>(REMINDER_QUEUE, { connection });
let lastReminderError = "";
reminderQueue.on("error", (err: Error) => {
  if (err.message !== lastReminderError) console.error("Reminder queue error:", err.message);
  lastReminderError = err.message;
});

export class QueueUnavailableError extends Error {}

// BullMQ waits for Redis to come back rather than failing, which would hang the
// request; give up after a few seconds so the API can answer 503.
const ENQUEUE_TIMEOUT_MS = 3000;

// Runs a queue call, as QueueUnavailableError if Redis doesn't answer in time.
async function withTimeout<T>(work: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new QueueUnavailableError("Timed out reaching Redis")), ENQUEUE_TIMEOUT_MS);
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

// auto: queued by auto-analyze, after delayMs (docs/api/analysis.md §8).
// note: a one-off note from whoever asked (docs/api/auth.md §1c).
export interface AnalysisJobOptions {
  auto?: boolean;
  delayMs?: number;
  note?: string;
}

export function enqueueBrewAnalysis(brewLogId: string, { auto = false, delayMs = 0, note }: AnalysisJobOptions = {}): Promise<string> {
  const data: BrewAnalysisJobData = auto ? { brewLogId, auto: true } : { brewLogId, ...(note ? { note } : {}) };
  const jobId = brewAnalysisJobId(brewLogId);
  return withTimeout(async () => {
    if (!auto) {
      // An automatic analysis still waiting: run it now, as asked for (so
      // the daily cap doesn't apply). It may start meanwhile; then it's
      // simply the job already running.
      const waiting = await brewAnalysisQueue.getJob(jobId);
      if (waiting && (await waiting.isDelayed())) {
        await waiting.updateData(data);
        await waiting.promote().catch(() => undefined);
        return jobId;
      }
    }
    // Same jobId while waiting/active => BullMQ returns the existing job instead of adding one.
    // (One already waiting or running keeps the data it was queued with.)
    const job = await brewAnalysisQueue.add(BREW_ANALYSIS_JOB, data, {
      jobId,
      delay: delayMs,
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: true,
      removeOnFail: true,
    });
    if (!job.id) throw new Error("BullMQ returned a job without an id");
    return job.id;
  });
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
export const parameterSuggestionQueue = new Queue<ParameterSuggestionJobData>(PARAMETER_SUGGESTION_QUEUE, { connection });
let lastSuggestionError = "";
parameterSuggestionQueue.on("error", (err: Error) => {
  if (err.message !== lastSuggestionError) console.error("Parameter suggestion queue error:", err.message);
  lastSuggestionError = err.message;
});

export async function enqueueParameterSuggestion(suggestionId: string): Promise<void> {
  await withTimeout(() =>
    parameterSuggestionQueue.add(PARAMETER_SUGGESTION_JOB, { suggestionId }, {
      jobId: `suggest-${suggestionId}`,
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: true,
      removeOnFail: true,
    })
  );
}

// Learning preferences (docs/api/llm-contract.md §9g): one job per person
// and workspace; while one waits, more signals join it. Not shown, so
// failures are just dropped after the retries.
export const preferencesQueue = new Queue<PreferencesJobData>(PREFERENCES_QUEUE, { connection });
preferencesQueue.on("error", () => undefined);
export async function enqueueLearnPreferences(data: PreferencesJobData, delayMs = LEARN_DELAY_MS): Promise<void> {
  await withTimeout(() =>
    preferencesQueue.add(PREFERENCES_JOB, data, {
      jobId: preferencesJobId(data.userId, data.workspaceId),
      delay: delayMs,
      attempts: 2,
      backoff: { type: "exponential", delay: 10_000 },
      removeOnComplete: true,
      removeOnFail: true,
    })
  );
}

// Previews (docs/api/analysis.md §8d): the worker builds what would be sent
// and the request waits for it. Finished jobs stay a minute, so the answer
// can still be read if it came before the wait began.
export const aiPreviewQueue = new Queue<AiPreviewJobData, AiRequest | null>(AI_PREVIEW_QUEUE, { connection });
let lastPreviewError = "";
aiPreviewQueue.on("error", (err: Error) => {
  if (err.message !== lastPreviewError) console.error("AI preview queue error:", err.message);
  lastPreviewError = err.message;
});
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
    waitConnection ??= new Redis(config.redis.url, { maxRetriesPerRequest: null, ...(config.redis.password ? { password: config.redis.password } : {}) });
    let e = queueEvents.get(queue.name);
    if (!e) {
      e = new QueueEvents(queue.name, { connection: waitConnection });
      queueEvents.set(queue.name, e);
    }
    await e.waitUntilReady();
    return e;
  });
  // bullmq's name type is generic over the data; this queue only has the one job name.
  const job = await withTimeout(() => queue.add(name as never, data as never, { removeOnComplete: { age: 60 }, removeOnFail: { age: 60 } }));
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
export const labelReadQueue = new Queue<LabelReadJobData, LabelReadResult>(LABEL_READ_QUEUE, { connection });
let lastLabelError = "";
labelReadQueue.on("error", (err: Error) => {
  if (err.message !== lastLabelError) console.error("Label queue error:", err.message);
  lastLabelError = err.message;
});
export function readBeanLabel(data: LabelReadJobData): Promise<LabelReadResult> {
  return addAndWait(labelReadQueue, LABEL_READ_JOB, data, data.lookUp ? labelWebTimeoutMs() : labelReadTimeoutMs());
}

// A draft of a bean's Review (docs/api/analysis.md §8e): the same, an AI call
// the request waits for.
export const beanReviewQueue = new Queue<BeanReviewJobData, BeanReviewResult | null>(BEAN_REVIEW_QUEUE, { connection });
let lastBeanReviewError = "";
beanReviewQueue.on("error", (err: Error) => {
  if (err.message !== lastBeanReviewError) console.error("Bean review queue error:", err.message);
  lastBeanReviewError = err.message;
});
export function requestBeanReview(data: BeanReviewJobData): Promise<BeanReviewResult | null> {
  return addAndWait(beanReviewQueue, BEAN_REVIEW_JOB, data, beanReviewTimeoutMs());
}

// Research drafts from text (docs/api/research.md §1f, "Drafts"): the same,
// an AI call the request waits for; nothing stored.
export const researchDraftQueue = new Queue<ResearchDraftJobData, ResearchDraftResult>(RESEARCH_DRAFT_QUEUE, { connection });
let lastResearchDraftError = "";
researchDraftQueue.on("error", (err: Error) => {
  if (err.message !== lastResearchDraftError) console.error("Research draft queue error:", err.message);
  lastResearchDraftError = err.message;
});
export function requestResearchDrafts(data: ResearchDraftJobData): Promise<ResearchDraftResult> {
  return addAndWait(researchDraftQueue, RESEARCH_DRAFT_JOB, data, researchDraftTimeoutMs());
}

// A chat reply (docs/api/llm-contract.md §9e): one attempt, since a retry
// would repeat text the person has already read.
export const chatQueue = new Queue<ChatJobData | ChatSummaryJobData>(CHAT_QUEUE, { connection });
let lastChatError = "";
chatQueue.on("error", (err: Error) => {
  if (err.message !== lastChatError) console.error("Chat queue error:", err.message);
  lastChatError = err.message;
});
// Summarize and continue (docs/api/chat.md §12, "Long chats").
export async function enqueueChatSummary(chatId: string, through: number): Promise<void> {
  await withTimeout(() => chatQueue.add(CHAT_SUMMARY_JOB, { chatId }, { jobId: chatSummaryJobId(chatId, through), removeOnComplete: true, removeOnFail: true }));
}
export async function enqueueChatReply(messageId: string, photos: ChatJobPhoto[]): Promise<void> {
  await withTimeout(() => chatQueue.add(CHAT_JOB, { messageId, photos }, { jobId: chatJobId(messageId), removeOnComplete: true, removeOnFail: true }));
}

// Settings' model list and Test (docs/api/workspaces.md §2d).
export const aiCheckQueue = new Queue<AiCheckJobData, AiCheckResult>(AI_CHECK_QUEUE, { connection });
let lastAiCheckError = "";
aiCheckQueue.on("error", (err: Error) => {
  if (err.message !== lastAiCheckError) console.error("AI check queue error:", err.message);
  lastAiCheckError = err.message;
});
export function checkAi(data: AiCheckJobData): Promise<AiCheckResult> {
  return addAndWait(aiCheckQueue, AI_CHECK_JOB, data, labelReadTimeoutMs());
}

// Same timeout as the analysis; the caller treats failure as "no reminder".
export function enqueueRateReminder(data: RateReminderJobData, delayMs: number): Promise<void> {
  return enqueueReminder(RATE_REMINDER_JOB, rateReminderJobId(data.brewLogId), data, delayMs);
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
      removeOnFail: true,
    })
  );
}

// A recap's AI summary (docs/api/llm-contract.md §9f): its row already
// pending; retried once.
export const recapSummaryQueue = new Queue<RecapSummaryJobData>(RECAP_SUMMARY_QUEUE, { connection });
let lastRecapSummaryError = "";
recapSummaryQueue.on("error", (err: Error) => {
  if (err.message !== lastRecapSummaryError) console.error("Recap summary queue error:", err.message);
  lastRecapSummaryError = err.message;
});
export async function enqueueRecapSummary(recapId: string): Promise<void> {
  await withTimeout(() =>
    recapSummaryQueue.add(RECAP_SUMMARY_JOB, { recapId }, { jobId: recapSummaryJobId(recapId), attempts: 2, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: true, removeOnFail: true })
  );
}

// The recap tick (docs/api/notifications.md §1b, "Recaps"): every quarter
// hour, for whoever's recap time has come. Set (or reset) at start-up.
export async function syncRecapSchedule(): Promise<void> {
  await withTimeout(() =>
    reminderQueue.upsertJobScheduler(RECAP_TICK_SCHEDULER, { pattern: RECAP_TICK_PATTERN }, { name: RECAP_TICK_JOB, data: {}, opts: { removeOnComplete: true, removeOnFail: 20 } })
  );
}
// Resting beans' reminders (docs/api/notifications.md §1b): the same kind of tick.
export async function syncBeanRestSchedule(): Promise<void> {
  await withTimeout(() =>
    reminderQueue.upsertJobScheduler(BEAN_REST_TICK_SCHEDULER, { pattern: BEAN_REST_TICK_PATTERN }, { name: BEAN_REST_TICK_JOB, data: {}, opts: { removeOnComplete: true, removeOnFail: 20 } })
  );
}

// Scheduled server backups (docs/api/server.md §10): a job scheduler that
// runs the database dump on the admins' schedule, and one-off runs.
export const maintenanceQueue = new Queue<DbBackupJobData>(MAINTENANCE_QUEUE, { connection });
let lastMaintenanceError = "";
maintenanceQueue.on("error", (err: Error) => {
  if (err.message !== lastMaintenanceError) console.error("Maintenance queue error:", err.message);
  lastMaintenanceError = err.message;
});

const BACKUP_JOB_OPTS = { attempts: 2, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: true, removeOnFail: 20 } as const;

// Makes the scheduler match the settings: created or moved, or removed when off.
export async function syncBackupSchedule(settings: BackupSettings): Promise<void> {
  const pattern = backupCron(settings);
  if (!pattern) {
    await maintenanceQueue.removeJobScheduler(DB_BACKUP_SCHEDULER);
    return;
  }
  await maintenanceQueue.upsertJobScheduler(
    DB_BACKUP_SCHEDULER,
    { pattern, tz: backupTimezone() },
    { name: DB_BACKUP_JOB, data: { reason: "schedule" }, opts: BACKUP_JOB_OPTS },
  );
}

// When the next scheduled dump runs, or null when off.
export async function nextBackupAt(): Promise<string | null> {
  const scheduler = await maintenanceQueue.getJobScheduler(DB_BACKUP_SCHEDULER);
  return scheduler?.next ? new Date(scheduler.next).toISOString() : null;
}

export async function enqueueBackupNow(): Promise<void> {
  await maintenanceQueue.add(DB_BACKUP_JOB, { reason: "manual" }, BACKUP_JOB_OPTS);
}

export async function closeQueue(): Promise<void> {
  await Promise.all([brewAnalysisQueue.close(), reminderQueue.close(), recapSummaryQueue.close(), maintenanceQueue.close(), parameterSuggestionQueue.close(), preferencesQueue.close(), aiPreviewQueue.close(), labelReadQueue.close(), chatQueue.close(), ...[...queueEvents.values()].map((e) => e.close())]);
  connection.disconnect();
  waitConnection?.disconnect();
}
