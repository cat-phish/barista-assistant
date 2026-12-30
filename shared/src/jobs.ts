import type { AiFeature } from "./aiConfig.js";
import type { OwnFinding } from "./researchSettings.js";
import type { Dial, PublishedSetting } from "./grindDial.js";
import type { BackupSettings, BlendType, BurrType, CoffeeSpecies, DetailedRoastLevel, GrinderTypicalSetting, LabelWebContext, ParameterSuggestion, RoastLevel, RoastType } from "./schema.js";

// BullMQ contract between the backend (producer) and the worker (consumer).
// See docs/api/llm-contract.md §9.

export const BREW_ANALYSIS_QUEUE = "brew-analysis";
export const BREW_ANALYSIS_JOB = "analyze";

export interface BrewAnalysisJobData {
  brewLogId: string;
  // Queued by auto-analyze, not asked for (docs/api/analysis.md §8): skipped
  // if auto-analyze was turned off or the daily cap is reached, and the
  // analysis is marked auto. Absent on older jobs (= asked for).
  auto?: boolean;
  // A one-off note from whoever asked (docs/api/auth.md §1c), added to the
  // prompt; absent on automatic ones.
  note?: string;
}

// One job per brew log while it's waiting or running, so repeated clicks
// don't queue duplicate LLM calls. BullMQ custom IDs must not contain ":".
export function brewAnalysisJobId(brewLogId: string): string {
  return `analyze-${brewLogId}`;
}

// "Suggest parameters" (docs/api/analysis.md §8b): one job per request; the
// row in parameter_suggestions says what to suggest for and holds the result.
export const PARAMETER_SUGGESTION_QUEUE = "parameter-suggestion";
export const PARAMETER_SUGGESTION_JOB = "suggest";

export interface ParameterSuggestionJobData {
  suggestionId: string;
}

// Previews (docs/api/analysis.md §8d): what an analysis or a suggestion
// would send, built by the worker without calling the AI. The backend waits
// for the answer (the job's return value, an AiRequest, or null when the
// brew or bean is gone). The suggestion is as POST would save it.
export const AI_PREVIEW_QUEUE = "ai-preview";
export const AI_PREVIEW_JOB = "preview";

export type SuggestionPreview = Pick<
  ParameterSuggestion,
  | "beanId"
  | "recipeId"
  | "brewerId"
  | "grinderId"
  | "source"
  | "maxBrews"
  | "batchDoseGrams"
  | "batchWaterGrams"
  | "batchIceGrams"
  | "batchYieldGrams"
  | "requestedBy"
  | "note"
  | "alternativesAsked"
  | "onlyMine"
>;
// note: a one-off note (docs/api/auth.md §1c), as asking would send it.
export type AiPreviewJobData = { kind: "analysis"; brewLogId: string; note?: string } | { kind: "suggest"; suggestion: SuggestionPreview } | { kind: "beanReview"; review: BeanReviewJobData };

// Settings' model list and Test (docs/api/workspaces.md §2d), on the saved
// key: the job carries no key, since it would sit in Redis. workspaceId null:
// the server's own, even while it's switched off.
export const AI_CHECK_QUEUE = "ai-check";
export const AI_CHECK_JOB = "check";
export interface AiCheckJobData {
  workspaceId: string | null;
  action: "models" | "test";
  feature?: AiFeature; // that feature's key and model; absent: the main
}
export interface AiCheckResult {
  ok: boolean;
  models: string[];
  error: string | null; // the provider's reason, without the key
}

// Reading a bean's label from its photos, or looking a bean up on the web
// (docs/api/bean-label.md §4d, llm-contract.md §9c). The backend waits for the
// answer (the job's return value); nothing is stored. images: base64 WebP,
// already resized by the backend; processes: the workspace's visible process
// names to pick from.
export const LABEL_READ_QUEUE = "label-read";
export const LABEL_READ_JOB = "read";
// Photos in one read: the bean's (up to 6) and a couple taken just for it.
export const LABEL_MAX_IMAGES = 8;
export interface LabelReadJobData {
  images: string[];
  processes: string[];
  requestedBy: string; // whose AI prompt is used (docs/api/auth.md §1c)
  workspaceId?: string; // whose AI answers; unset (queued by an older backend) = the server's
  // Set (and images []) for a web lookup instead (llm-contract.md §9c, step
  // 2): what's known of the bean, from a label read or the form; only its
  // website's site is searched when it has one.
  lookUp?: LabelFields;
  webContext?: LabelWebContext; // the workspace's labelWebContext; unset = "high"
}
// What the label says, each null when it isn't printed (or can't be read).
export interface LabelFields {
  roasterName: string | null;
  beanName: string | null;
  processName: string | null; // one of the job's processes
  processText: string | null; // the process as printed, when none of them fits
  country: string | null;
  region: string | null;
  producer: string | null;
  altitudeMasl: number | null; // a range gives its middle
  varieties: string[] | null; // as printed, each once; null = none
  species: CoffeeSpecies[] | null;
  flavorProfile: string | null;
  roastDate: string | null; // YYYY-MM-DD; never a best-before date
  detailedRoastLevel: DetailedRoastLevel | null;
  roastLevel: RoastLevel | null; // when only light … dark is printed
  roastType: RoastType | null;
  blendType: BlendType | null;
  decaf: true | null;
  bagWeightGrams: number | null;
  batchNumber: string | null;
  website: string | null;
}

// What a web lookup can add, each with the page it came from. Not the roast
// date or batch number: they belong to one bag.
export const LABEL_WEB_FIELDS = [
  "roasterName",
  "beanName",
  "processName",
  "processText",
  "country",
  "region",
  "producer",
  "altitudeMasl",
  "varieties",
  "species",
  "flavorProfile",
  "detailedRoastLevel",
  "roastLevel",
  "roastType",
  "blendType",
  "decaf",
  "bagWeightGrams",
  "website",
] as const satisfies ReadonlyArray<keyof LabelFields>;
export type LabelWebField = (typeof LABEL_WEB_FIELDS)[number];
export type LabelWebFinds = { [K in LabelWebField]?: { value: NonNullable<LabelFields[K]>; url: string } };
// The job's answer. A label read: what the label says (web null). A web
// lookup: the fields it was given, what the web adds (null when it failed,
// with webError) and the pages it looked at (webSources, [] when it failed).
export interface LabelReadResult {
  fields: LabelFields;
  web: LabelWebFinds | null;
  webSources: string[];
  webError: string | null;
}
// What POST …/bean-label/web answers.
export type LabelWebResult = Pick<LabelReadResult, "web" | "webSources" | "webError">;
// Nothing known: a field each, null.
export const EMPTY_LABEL_FIELDS: LabelFields = {
  roasterName: null,
  beanName: null,
  processName: null,
  processText: null,
  country: null,
  region: null,
  producer: null,
  altitudeMasl: null,
  varieties: null,
  species: null,
  flavorProfile: null,
  roastDate: null,
  detailedRoastLevel: null,
  roastLevel: null,
  roastType: null,
  blendType: null,
  decaf: null,
  bagWeightGrams: null,
  batchNumber: null,
  website: null,
};

// Looking a grinder up on the web (docs/api/grinders.md §3b, "lookup";
// llm-contract.md §9c): the backend waits for the answer; nothing is stored.
export const GRINDER_LOOKUP_QUEUE = "grinder-lookup";
export const GRINDER_LOOKUP_JOB = "look-up";
export interface GrinderLookupJobData {
  workspaceId: string; // whose AI answers
  // All that the AI and its search are told.
  name: string;
  burrType: BurrType | null;
  burrSizeMm: number | null;
  dial: Dial; // the saved one, for the worker's conversion only
  webContext: LabelWebContext;
}
type Found<T> = { value: T; url: string };
// from and to as the job's dial stores them; both null when it can't.
export interface GrinderWebRange {
  from: number | null;
  to: number | null;
  published: { from: PublishedSetting; to: PublishedSetting };
  url: string;
}
export type GrinderWebTypical = GrinderWebRange & Pick<GrinderTypicalSetting, "method" | "style">;
// Only what was found. dial is never a plain one.
export interface GrinderWebSpecs {
  dial?: Found<Dial>;
  range?: GrinderWebRange;
  stepSize?: Found<number>;
  burrType?: Found<BurrType>;
  burrSizeMm?: Found<number>;
}
// The job's answer, and the route's. error: the search failed, and the rest is empty.
export interface GrinderLookupResult {
  specs: GrinderWebSpecs;
  typical: GrinderWebTypical[];
  sources: string[]; // the pages it looked at
  error: string | null;
}

// A draft of a bean's Review (docs/api/analysis.md §8e, llm-contract.md §9d):
// the backend waits for the answer; nothing is stored. brewerIds null: every
// brew, with or without a brewer. ratedOnly: as resolved by the backend (the
// workspace may keep unrated brews from the AI). The answer is null when the
// bean is gone or no brews match.
export const BEAN_REVIEW_QUEUE = "bean-review";
export const BEAN_REVIEW_JOB = "draft";
export interface BeanReviewJobData {
  beanId: string;
  brewerIds: string[] | null;
  maxBrews: number;
  ratedOnly: boolean;
  requestedBy: string; // whose AI prompt is used (docs/api/auth.md §1c)
  note: string | null;
}
export interface BeanReviewResult {
  review: string;
  suggestedRating: number; // 0.5-5 in half steps
  brewCount: number; // how many brews were sent
}

// Turning pasted text into research findings (docs/api/research.md §1f,
// "Drafts"; llm-contract.md §9h): an AI call the backend waits for; nothing
// is saved until the person confirms each draft.
export const RESEARCH_DRAFT_QUEUE = "research-draft";
export const RESEARCH_DRAFT_JOB = "draft";
export interface ResearchDraftJobData {
  text: string; // up to MAX_RESEARCH_DRAFT_TEXT characters, data for the AI
  requestedBy: string;
  workspaceId: string; // whose AI answers
}
export type ResearchDraft = Omit<OwnFinding, "id" | "createdAt">;
export interface ResearchDraftResult {
  drafts: ResearchDraft[]; // up to MAX_RESEARCH_DRAFTS
}

export const GRIND_DELTAS = ["much_finer", "finer", "no_change", "coarser", "much_coarser"] as const;
export type GrindDelta = (typeof GRIND_DELTAS)[number];

// Rate-later reminders (docs/api/notifications.md §1b): a delayed job per
// brew saved with "Rate later". The worker skips it if the brew has been
// rated (or deleted) by then, or the person turned reminders off.
export const REMINDER_QUEUE = "reminders";
export const RATE_REMINDER_JOB = "rate-brew";

export interface RateReminderJobData {
  brewLogId: string;
  userId: string;
}

export function rateReminderJobId(brewLogId: string): string {
  return `rate-${brewLogId}`;
}

// Steep reminders (docs/api/notifications.md §1b): when a cold brew started
// with a steep window reaches its shortest time, on the same queue. Skipped if
// it's been finished or deleted by then.
export const STEEP_REMINDER_JOB = "steep-done";

export interface SteepReminderJobData {
  brewLogId: string;
  userId: string;
}

export function steepReminderJobId(brewLogId: string): string {
  return `steep-${brewLogId}`;
}

// Resting beans (docs/api/notifications.md §1b, "Resting beans"): a job
// scheduler on the reminder queue runs the tick every quarter hour; it tells
// whoever set a bean resting, the morning it's ready, and again every
// restReminderRepeatDays until it's made active.
export const BEAN_REST_TICK_JOB = "bean-rest-tick";
export const BEAN_REST_TICK_SCHEDULER = "bean-rest-tick";
export const BEAN_REST_TICK_PATTERN = "*/15 * * * *";
export type BeanRestTickJobData = Record<string, never>;
// What roasts' one-off rest reminders were called before resting moved to
// beans (migration 0121); any still waiting in Redis are skipped.
export const LEGACY_REST_REMINDER_JOB = "rest-done";

// Low green stock (docs/api/notifications.md §1b): sent right away when a
// roast takes a green coffee below its lowStockGrams.
export const GREEN_LOW_JOB = "green-low";

export interface GreenLowJobData {
  greenCoffeeId: string;
  userId: string;
}

// Low roasted stock (docs/api/notifications.md §1b): sent right away when a
// brew takes the workspace's home roasts below roastedLowStockGrams.
export const ROASTED_LOW_JOB = "roasted-low";

export interface RoastedLowJobData {
  workspaceId: string;
  userId: string;
}

// Recap notifications (docs/api/notifications.md §1b, "Recaps"): a job
// scheduler on the reminder queue runs the tick every quarter hour; it
// notifies whoever's recap time has come.
export const RECAP_TICK_JOB = "recap-tick";
export const RECAP_TICK_SCHEDULER = "recap-tick";
export const RECAP_TICK_PATTERN = "*/15 * * * *";
export type RecapTickJobData = Record<string, never>;

// A recap's AI summary (docs/api/llm-contract.md §9f): the recaps row, already
// marked pending; the result goes back into it.
export const RECAP_SUMMARY_QUEUE = "recap-summary";
export const RECAP_SUMMARY_JOB = "summary";
export interface RecapSummaryJobData {
  recapId: string;
}
export const recapSummaryJobId = (recapId: string): string => `recap-${recapId}`;

// Learning a person's preferences (docs/api/llm-contract.md §9g) from what
// they did in one workspace. One job per person and workspace at a time;
// LEARN_DELAY_MS lets several votes in a row make one call.
export const PREFERENCES_QUEUE = "ai-preferences";
export const PREFERENCES_JOB = "learn";
export const LEARN_DELAY_MS = 20_000;
export interface PreferencesJobData {
  userId: string;
  workspaceId: string;
}
export const preferencesJobId = (userId: string, workspaceId: string): string => `prefs-${userId}-${workspaceId}`;

// A chat reply (docs/api/llm-contract.md §9e, docs/api/chat.md §12): the
// pending assistant message. The worker publishes it to a Redis stream the
// backend passes on to the browser.
export const CHAT_QUEUE = "ai-chat";
export const CHAT_JOB = "reply";
export interface ChatJobPhoto {
  messageId: string; // the message it came on
  base64: string;
}
export interface ChatJobData {
  messageId: string;
  photos: ChatJobPhoto[];
}
export const chatJobId = (messageId: string) => `chat-${messageId}`;
// Summarize and continue (docs/api/chat.md §12, "Long chats"): the chat's
// older messages summarized, on the same queue.
export const CHAT_SUMMARY_JOB = "summary";
export interface ChatSummaryJobData {
  chatId: string;
}
export const chatSummaryJobId = (chatId: string, through: number) => `chat-summary-${chatId}-${through}`;
export const chatReplyKey = (messageId: string) => `chat-reply:${messageId}`;
// One entry, as JSON in the field "event".
export const CHAT_EVENT_FIELD = "event";
export type ChatStreamEvent = { type: "text"; text: string } | { type: "end" };

// Scheduled server backups (docs/api/server.md §10): a BullMQ job scheduler
// on the maintenance queue runs a whole-database dump on the admins' schedule.
export const MAINTENANCE_QUEUE = "maintenance";
export const DB_BACKUP_JOB = "db-backup";
export const DB_BACKUP_SCHEDULER = "db-backup";

export interface DbBackupJobData {
  reason: "schedule" | "manual";
}

// The cron pattern for the settings ("0 3 * * *" daily at 3, "0 3 * * 0"
// Sundays at 3), or null when backups are off.
export function backupCron(settings: Pick<BackupSettings, "frequency" | "hour" | "weekday">): string | null {
  if (settings.frequency === "off") return null;
  return settings.frequency === "daily" ? `0 ${settings.hour} * * *` : `0 ${settings.hour} * * ${settings.weekday}`;
}

// Dump files: "barista-db-2026-10-24-030000Z.sql.gz" (UTC, to the second, so
// a manual run in the same minute as the schedule's gets its own file). Older
// dumps without seconds ("-0300Z") still match. Only names that match are
// listed, served or pruned.
export const DB_BACKUP_FILE = /^barista-db-\d{4}-\d{2}-\d{2}-\d{4}(\d{2})?Z\.sql\.gz$/;
export function dbBackupFileName(at: Date): string {
  const iso = at.toISOString(); // 2026-10-24T03:00:00.000Z
  return `barista-db-${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z.sql.gz`;
}

// What a row's AI job was charged, in Redis: the backend writes it and gives it
// back if the row goes stale; the worker deletes it once the job finishes.
export const aiChargeKey = (rowId: string): string => `aicharge:${rowId}`;

export const aiBudgetKeys = (workspaceId: string, userId: string, day: string): [string, string] => [
  `aibudget:${day}:u:${userId}`,
  `aibudget:${day}:w:${workspaceId}`,
];

const DECREMENT_AI_BUDGET_LUA = `
local function decrement(key, cost)
  local current = tonumber(redis.call("GET", key) or "0")
  if current > 0 then
    redis.call("SET", key, math.max(0, current - cost), "KEEPTTL")
  end
end
`;

export const REFUND_AI_LUA = DECREMENT_AI_BUDGET_LUA + `
local cost = tonumber(ARGV[1])
for i = 1, #KEYS do decrement(KEYS[i], cost) end
return 1
`;

// Consume the note and credit the original day's counters in one Redis operation.
export const REFUND_AI_CHARGE_LUA = DECREMENT_AI_BUDGET_LUA + `
local note = redis.call("GET", KEYS[1])
if not note then return 0 end
local charge = cjson.decode(note)
if ARGV[1] ~= "unstarted" or not charge.started then
  local prefix = "aibudget:" .. charge.day
  decrement(prefix .. ":u:" .. charge.userId, charge.cost)
  decrement(prefix .. ":w:" .. charge.workspaceId, charge.cost)
end
return redis.call("DEL", KEYS[1])
`;

export const MARK_AI_CHARGE_STARTED_LUA = `
local note = redis.call("GET", KEYS[1])
if not note then return 0 end
local charge = cjson.decode(note)
if not charge.started then
  charge.started = true
  redis.call("SET", KEYS[1], cjson.encode(charge), "KEEPTTL")
end
return 1
`;

// A chat summary has no row of its own, so its charge is noted under the chat's.
export const summaryChargeId = (chatId: string): string => `summary:${chatId}`;
