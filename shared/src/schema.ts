import type { AiOverrides, AiProvider, OwnChatLimits } from "./aiConfig.js";
import { CHAT_PERIOD_BREWS_DEFAULT, type ChatPeriodSpec } from "./chatPeriod.js";
import {
  mysqlTable,
  varchar,
  int,
  timestamp,
  decimal,
  boolean,
  primaryKey,
  customType,
  text,
  mediumtext,
  index,
  unique,
  date,
  type AnyMySqlColumn,
} from "drizzle-orm/mysql-core";
import type { AiDetail } from "./aiDetails.js";
import { DEFAULT_BEAN_CARRY, type BeanCarryKey } from "./beanCarry.js";
import type { AiPrompt } from "./aiPrompt.js";
import type { AiPreferences } from "./aiPreferences.js";
import type { ResearchSettings, UserResearch } from "./researchSettings.js";
import type { LexiconFlavor } from "./flavors.js";
import type { RecipeCopy } from "./recipeCopy.js";
import type { FrozenYear } from "./yearInCoffee.js";
import type { ExperimentMode, ExperimentOption, ExperimentStatus, ExperimentVariable } from "./experiments.js";

// A JSON column read back as a value: MariaDB stores JSON as text, so the
// driver returns a string that drizzle's json() would leave unparsed.
const jsonValue = <T>(name: string) =>
  customType<{ data: T; driverData: string }>({
    dataType: () => "json",
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (value) => (typeof value === "string" ? (JSON.parse(value) as T) : (value as T)),
  })(name);

// Settings (docs/schema.md "Settings"): stored as JSON, null or missing keys =
// the defaults. Validated by the backend; read through withDefaults().
export const VOLUME_UNITS = ["fl_oz", "ml"] as const;
export const ALTITUDE_UNITS = ["m", "ft"] as const;
export const TEMPERATURE_UNITS = ["c", "f"] as const;
export const THEMES = ["system", "light", "dark"] as const; // system = follow the device
// What "Brew again" / a repeat copies from the earlier brew, besides the bean
// and what → brewer → recipe, which a repeat always takes (docs/api/auth.md §1).
export const REPEAT_KEEPS = ["bean", "recipe", "size", "doseWater", "temp", "grinder", "grind", "waterProfile", "dilution", "window", "grinderWeights", "vessel", "notes", "forWho"] as const;
export type RepeatKeep = (typeof REPEAT_KEEPS)[number];
// What makes two brews different for the brew page's quick repeat buttons
// (docs/api/auth.md §1 repeatButtonsBy, docs/api/brew-logs.md "repeats").
export const REPEAT_BUTTON_GROUPS = ["made", "brewer", "recipe", "coffee"] as const;
export type RepeatButtonGroup = (typeof REPEAT_BUTTON_GROUPS)[number];
// What the brew page fills in from last time on this device (Settings → Brew
// setup, docs/api/auth.md §1 rememberSetup).
export const REMEMBER_KEYS = ["what", "brewer", "recipe", "bean", "grinder", "grind", "waterProfile", "vessel", "prepTools", "size"] as const;
export type RememberKey = (typeof REMEMBER_KEYS)[number];
// Brew-log fields that get -/+ nudge buttons (Settings → Brew setup,
// docs/api/auth.md §1 nudgeButtons).
export const NUDGE_KEYS = ["dose", "water", "yield", "brix", "tds", "time", "temp", "grind"] as const;
export type NudgeKey = (typeof NUDGE_KEYS)[number];
// Quick entry (docs/api/auth.md §1 quickEntry): the fields the pop-up after
// the timer's Finish asks for, one at a time.
export const QUICK_KEYS = ["water", "yield", "brix", "tds", "time", "temp", "grind", "grinderWeights", "firstDrop", "rating", "notes", "drinkRating"] as const;
export type QuickKey = (typeof QUICK_KEYS)[number];
export const MAX_QUICK_OVERRIDES = 50;
export interface QuickEntry {
  fields: QuickKey[]; // the person's own list, in order; [] = off
  nudges: NudgeKey[]; // the steps with -/+ buttons
  brewers: Record<string, QuickKey[]>; // a brewer's own list (by id)
  recipes: Record<string, QuickKey[]>; // a recipe's, which beats its brewer's
}

// Recaps (docs/api/recaps.md §11c): which periods, and how the AI summary is written.
// The kinds with their own Settings → Recaps switches (docs/api/recaps.md
// §11c "Settings"): the three recaps and Your Year in Coffee.
export const RECAP_SWITCH_KINDS = ["weekly", "monthly", "yearly", "yearInCoffee"] as const;
export type RecapSwitchKind = (typeof RECAP_SWITCH_KINDS)[number];
export type RecapSwitches = Record<RecapSwitchKind, boolean>;

// Per person (docs/api/auth.md §1 preferences).
export interface UserPreferences {
  volumeUnit: (typeof VOLUME_UNITS)[number]; // yield estimates, new drinks' size
  showBothVolumes: boolean; // also show the other volume unit
  altitudeUnit: (typeof ALTITUDE_UNITS)[number]; // stored in metres regardless
  temperatureUnit: (typeof TEMPERATURE_UNITS)[number]; // stored in °C regardless
  theme: (typeof THEMES)[number];
  // Rate later (docs/api/notifications.md §1b): remind to rate a brew saved
  // without a rating, after this many minutes, through the person's enabled
  // notification channels.
  rateReminders: boolean;
  rateReminderMinutes: number; // 5–240
  rateLaterDefault: boolean; // the log form's Rate later box starts ticked
  repeatKeeps: RepeatKeep[]; // what a repeat copies (notes: shown as a reminder, not copied)
  repeatButtonsBy: RepeatButtonGroup; // what the quick repeat buttons tell apart
  rememberSetup: RememberKey[]; // what the brew page remembers from last time
  startDelays: Partial<Record<MethodKind, 0 | 3 | 5>>; // countdown before a timed brew, per method; missing = none (docs/api/auth.md §1)
  nudgeButtons: NudgeKey[]; // brew-log fields with -/+ buttons (docs/api/auth.md §1)
  quickEntry: QuickEntry; // the pop-up after the timer's Finish (docs/api/auth.md §1)
  steepReminders: boolean; // remind when a cold brew's steep window opens (docs/api/notifications.md §1b)
  // Resting beans (docs/api/notifications.md §1b): remind the morning a bean
  // you set resting is ready, then again every restReminderRepeatDays days
  // (null = once) until it's made active.
  restReminders: boolean;
  restReminderRepeatDays: number | null; // 1–60
  restingInBrewPickerDefault: boolean; // a new resting bean's restInBrewPicker
  greenStockAlerts: boolean; // tell when a roast takes a green coffee below its low-stock threshold
  showGreenStock: boolean; // with home roasting on, the Beans page stock also shows green coffee left
  // Recaps (docs/api/recaps.md §11c). Recaps always exist; these say, per
  // kind, what announces one and whether its AI summary is written for you.
  weekStartsOn: number; // 0 = Sunday … 6 = Saturday; also Insights' weekly buckets
  recapBanners: RecapSwitches; // the brew page's "recap is ready" banner
  recapBannerDays: number; // 1–14: how long after a period ends it shows
  recapPushes: RecapSwitches; // a notification when a period ends
  recapNotifyTime: string; // "HH:MM", 15-minute steps, in timeZone
  timeZone: string | null; // IANA name, from the person's device; null = the server's BREW_TIMEZONE
  recapAutoSummaries: RecapSwitches; // off: a Write summary button only
  recapSeen: Partial<Record<"weekly" | "monthly" | "yearly" | "yearInCoffee", string>>; // the period start last opened or dismissed (yearInCoffee: 1 January)
  yearMusic: boolean; // Your Year in Coffee starts with its music on (recaps.md §11c "Motion and sound")
  // Learn about me (docs/api/auth.md §1d): off, nothing is learned, the
  // feedback buttons are hidden and their learned list and votes aren't sent.
  learnAboutMe: boolean;
  // What the AI chat calls itself, in the chat and its prompt (docs/api/auth.md §1); null = "AI".
  chatName: string | null;
  // What's new (docs/specs/features/F-WHATS-NEW.md): the version of the newest
  // release-notes entry seen, '' for none; missing until the app first saves it.
  whatsNewSeen?: string;
}
export const MAX_CHAT_NAME = 40;
export const DEFAULT_PREFERENCES: UserPreferences = {
  volumeUnit: "fl_oz",
  showBothVolumes: false,
  altitudeUnit: "m",
  temperatureUnit: "c",
  theme: "system",
  rateReminders: true,
  rateReminderMinutes: 15,
  rateLaterDefault: false,
  repeatKeeps: ["bean", "recipe", "size", "doseWater", "temp", "grinder", "grind", "waterProfile", "dilution", "window", "forWho"],
  repeatButtonsBy: "made",
  rememberSetup: ["what", "brewer", "recipe", "bean", "grinder", "grind"],
  startDelays: {},
  nudgeButtons: ["dose", "water"],
  quickEntry: { fields: [], nudges: ["water", "yield"], brewers: {}, recipes: {} },
  steepReminders: true,
  restReminders: true,
  restReminderRepeatDays: null,
  restingInBrewPickerDefault: true,
  greenStockAlerts: true,
  showGreenStock: false,
  weekStartsOn: 1,
  recapBanners: { weekly: true, monthly: true, yearly: true, yearInCoffee: true },
  recapBannerDays: 3,
  recapPushes: { weekly: true, monthly: true, yearly: true, yearInCoffee: true },
  recapNotifyTime: "08:00",
  timeZone: null,
  recapAutoSummaries: { weekly: false, monthly: false, yearly: false, yearInCoffee: false },
  recapSeen: {},
  yearMusic: false,
  learnAboutMe: true,
  chatName: null,
};

// Per workspace, owners edit (docs/api/workspaces.md §2 settings).
export const ROAST_SCALES = ["names", "levels"] as const;
export type RoastScale = (typeof ROAST_SCALES)[number];
export const RATING_STEPS = ["whole", "half"] as const;
export type RatingStep = (typeof RATING_STEPS)[number];
export const DEFAULT_CONTAINER_STATES = ["new", "resting", "homeRoastResting", "frozen", "thawed", "madeActive"] as const;
export type DefaultContainers = Partial<Record<(typeof DEFAULT_CONTAINER_STATES)[number], string | null>>;

export interface WorkspaceSettings {
  // The roast recipes are written for: the recipe form's yield estimate, the
  // baseline when a bean's roast adjusts it, and beans with no roast level.
  recipeRoastLevel: RoastLevel;
  // How beans record their roast: "names" (Cinnamon … French, which imply
  // the 5-step level) or "levels" (light … dark only; roast names already
  // recorded are kept but not shown).
  roastScale: RoastScale;
  // How ratings are entered: "whole" (1-5 stars) or "half" (0.5-5 in half
  // stars). Input only: ratings are stored in 0.5 steps either way, and half
  // ratings already recorded still show (docs/api/workspaces.md §2).
  ratingStep: RatingStep;
  // Optional form fields the workspace hides (docs/api/workspaces.md §2,
  // "Field visibility"): keys like "brew.tds" from the frontend's registry
  // (frontend/src/lib/fields.ts). Values stay stored, and the AI still gets them.
  hiddenFields: string[];
  // Details kept from the AI (docs/api/llm-contract.md §9, "What the AI
  // sees"): AI_DETAILS keys (aiDetails.ts). The worker leaves them out of the
  // analysis input and its prompt; "analyzeUnrated" refuses unrated brews.
  aiHidden: AiDetail[];
  // The workspace's own preferences for the AI (docs/api/auth.md §1d),
  // owners' lines sent with every analysis and suggestion; a person's
  // learned ones win where they conflict.
  aiPreferences: string[];
  // Auto-analyze (docs/api/analysis.md §8): analyze each rated brew this many
  // minutes after it's saved (an unrated one once it's first rated), at most
  // autoAnalyzeDailyCap a day (null: no cap). Manual requests aren't capped.
  autoAnalyze: boolean;
  autoAnalyzeDelayMinutes: AutoAnalyzeDelay;
  autoAnalyzeDailyCap: number | null;
  // "Suggest parameters" (docs/api/analysis.md §8b): which earlier brews it
  // sends by default, and at most how many. Changeable each time.
  suggestSource: SuggestSource;
  suggestMaxBrews: number;
  // What else it suggests by default (another recipe, brewer or bean).
  suggestAlternatives: AlternativeKind[];
  // "Suggest with AI" on a bean's Review (docs/api/analysis.md §8e): off hides
  // it. The rest are what its dialog starts with, changeable each time:
  // at most how many brews, rated ones only, and which brewers' ("all", or
  // ids; ones the bean never used are ignored).
  beanReviews: boolean;
  beanReviewMaxBrews: number;
  beanReviewRatedOnly: boolean;
  beanReviewBrewers: "all" | string[];
  // "Fill in from the photos" on the bean form (docs/api/bean-label.md §4d):
  // the bean's photos go to the AI to read the label. Off hides it.
  aiChat: boolean; // docs/api/chat.md §12
  // At most how many brews, beans and recipes a chat message attaches, and a
  // reply is sent across the chat (docs/api/chat.md §12): more costs more.
  chatMaxAttachments: number;
  // At most how many brews a live Period attachment sends in detail (the rest
  // are counted in its figures); a person can set a lower one of their own.
  chatPeriodMaxBrews: number;
  readLabels: boolean;
  // With it, "Also look it up on the web" on that card (bean-label.md §4d):
  // the label's text goes to a web search. Off by default.
  labelWebLookup: boolean;
  // How much of each page the web search reads (its search_context_size):
  // more finds the details, but costs more and takes longer.
  labelWebContext: LabelWebContext;
  // Home roasting (docs/api/workspaces.md §2): shows the Brew | Roast switch
  // and roast mode (green stock, roasting machines, roasts). Off hides it;
  // nothing is deleted.
  homeRoasting: boolean;
  // The roaster name on the beans roasts create.
  homeRoasterName: string;
  // Days a roast rests before it's ready, by roast type; each roast starts
  // from these and can change its own.
  restDays: Record<RoastType, number>;
  defaultContainers: DefaultContainers;
  // Below this many grams of home-roasted coffee in stock (every home roast
  // not archived, frozen ones too), a brew that crosses it sends whoever
  // logged it a notice (docs/api/notifications.md §1b). null = off.
  roastedLowStockGrams: number | null;
  // Batch add (docs/api/workspaces.md §2): the Add bean page offers "Add
  // several batches", one bean after another (docs/api/beans.md §4). Off by
  // default. beanCarryOver: the "Carry over" boxes that start ticked.
  batchAddBeans: boolean;
  // Viewers (who don't brew) open Your Year in Coffee as the bar's year;
  // off keeps the bar's year from them (docs/api/recaps.md §11c).
  yearInCoffeeForViewers: boolean;
  beanCarryOver: BeanCarryKey[];
  // The workspace's time zone (an IANA name), for brews logged without a
  // UTC offset (roast age, reminder times) and the recap notification of
  // anyone without their own; null = the server's BREW_TIMEZONE, else UTC.
  timeZone: string | null;
}
export const MAX_REST_DAYS = 60;
export const LABEL_WEB_CONTEXTS = ["low", "medium", "high"] as const;
export type LabelWebContext = (typeof LABEL_WEB_CONTEXTS)[number];
export const AUTO_ANALYZE_DELAYS = [0, 5, 10, 15, 30] as const;
export type AutoAnalyzeDelay = (typeof AUTO_ANALYZE_DELAYS)[number];
export const MAX_AUTO_ANALYZE_DAILY_CAP = 500;
// The brews "Suggest parameters" sends (docs/api/analysis.md §8b): this
// bag's (the exact bean) or this bean's (every bag of the same coffee: roaster
// and name), each with any recipe, this recipe or this brewer; or this
// brewer's or this recipe's (any bean). Migration 0074 renamed the old
// bean-id sources to bag*. auto (best match, the default): tier by tier
// (SUGGEST_MATCHES), falling back to other recipes, brewers and similar beans.
export const SUGGEST_SOURCES = ["auto", "bag", "bagRecipe", "bagBrewer", "bean", "beanRecipe", "beanBrewer", "brewer", "recipe"] as const;
export type SuggestSource = (typeof SUGGEST_SOURCES)[number];
// Best match's tiers, nearest first (docs/api/analysis.md §8b).
export const SUGGEST_MATCHES = ["bagRecipe", "beanRecipe", "beanBrewer", "bean", "similarBean", "method"] as const;
export type SuggestMatch = (typeof SUGGEST_MATCHES)[number];
export const MAX_SUGGEST_BREWS = 20;
export const MAX_REVIEW_BREWS = 30; // a bean review draft (docs/api/analysis.md §8e)
export const MAX_CHAT_ATTACHMENTS = 100; // chatMaxAttachments' ceiling
// What else "Suggest parameters" can suggest (docs/api/analysis.md §8b):
// another recipe or brewer for this bean, another bean in stock for this
// recipe. An alternative names the row it means, by id and name (the name
// as it was, so a restored backup can still show it).
export const SUGGEST_ALTERNATIVES = ["recipe", "brewer", "bean"] as const;
export type AlternativeKind = (typeof SUGGEST_ALTERNATIVES)[number];
export interface SuggestedAlternative {
  kind: AlternativeKind;
  id: string;
  name: string;
  why: string;
}
// One way to brew it (docs/api/analysis.md §8b): its values for the brew
// being set up, the research findings it follows (@barista/shared/research
// keys) and why. A suggestion has 1-3; the first is the main pick.
export const MAX_SUGGESTED_ROUTES = 3;
export interface SuggestedRoute {
  label: string;
  why: string;
  findings: string[];
  grindSetting: number | null;
  grindRpm: number | null;
  tempC: number | null;
  ratio: number | null;
}
// Whether the person who asked liked the advice (docs/api/analysis.md §8b,
// "Feedback"), on the whole suggestion or one route, with an optional
// reason. Separate from the brew's rating: it can come before any brew.
export const SUGGESTION_VOTES = ["up", "down"] as const;
export type SuggestionVoteKind = (typeof SUGGESTION_VOTES)[number];
export const MAX_FEEDBACK_REASON = 300;
export interface SuggestionVote {
  vote: SuggestionVoteKind;
  reason: string | null;
}
// routes[i] is route i's vote (null: none); shorter than routes when the
// last ones have none.
export interface SuggestionFeedback {
  suggestion: SuggestionVote | null;
  routes: (SuggestionVote | null)[];
}
export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  recipeRoastLevel: "light",
  roastScale: "names",
  ratingStep: "half",
  hiddenFields: [],
  aiHidden: [],
  aiPreferences: [],
  autoAnalyze: false,
  autoAnalyzeDelayMinutes: 10,
  autoAnalyzeDailyCap: null,
  suggestSource: "auto",
  suggestMaxBrews: 5,
  suggestAlternatives: [],
  beanReviews: true,
  beanReviewMaxBrews: 10,
  beanReviewRatedOnly: true,
  beanReviewBrewers: "all",
  aiChat: true,
  chatMaxAttachments: 50,
  chatPeriodMaxBrews: CHAT_PERIOD_BREWS_DEFAULT,
  readLabels: true,
  labelWebLookup: false,
  labelWebContext: "high",
  homeRoasting: false,
  homeRoasterName: "Home roast",
  restDays: { filter: 7, espresso: 14, omni: 10 },
  defaultContainers: {},
  roastedLowStockGrams: null,
  batchAddBeans: false,
  yearInCoffeeForViewers: true,
  beanCarryOver: DEFAULT_BEAN_CARRY,
  timeZone: null,
};

export function withDefaults<T extends object>(defaults: T, stored: Partial<T> | null): T {
  return { ...defaults, ...(stored ?? {}) };
}

// Recap settings stored before the per-kind switches (docs/api/auth.md §1).
interface LegacyRecapPreferences {
  recaps?: boolean; // false: no banner, notification or automatic summary
  recapPeriods?: "weekly" | "monthly" | "both";
  recapBanner?: boolean;
  recapNotify?: boolean;
  recapAi?: "off" | "manual" | "auto";
}
const SWITCH_KEYS = ["recapBanners", "recapPushes", "recapAutoSummaries"] as const;

// Stored preferences with the old recap keys turned into the per-kind
// switches they meant, and dropped. A switch object already stored wins.
export function migratePreferences(stored: Partial<UserPreferences> | null): Partial<UserPreferences> {
  const { recaps, recapPeriods, recapBanner, recapNotify, recapAi, ...rest } = (stored ?? {}) as Partial<UserPreferences> & LegacyRecapPreferences;
  if ([recaps, recapPeriods, recapBanner, recapNotify, recapAi].every((v) => v === undefined)) return rest;
  const announced = (kind: RecapSwitchKind) =>
    recaps !== false && !(kind === "weekly" && recapPeriods === "monthly") && !(kind === "monthly" && recapPeriods === "weekly");
  const each = (on: (kind: RecapSwitchKind) => boolean) => Object.fromEntries(RECAP_SWITCH_KINDS.map((k) => [k, on(k)])) as RecapSwitches;
  return {
    recapBanners: each((k) => recapBanner !== false && announced(k)),
    recapPushes: each((k) => recapNotify !== false && announced(k)),
    recapAutoSummaries: each(() => recaps !== false && recapAi === "auto"),
    ...rest,
  };
}

// A person's preferences with defaults filled in, old recap keys migrated,
// and each switch object complete (a kind added later starts at its default).
export function userPreferences(stored: Partial<UserPreferences> | null): UserPreferences {
  const prefs = withDefaults(DEFAULT_PREFERENCES, migratePreferences(stored));
  for (const key of SWITCH_KEYS) prefs[key] = { ...DEFAULT_PREFERENCES[key], ...prefs[key] };
  return prefs;
}

// Notification channels (docs/api/notifications.md §1b): where a person's
// reminders go. One of each kind per person; each can be switched off.
export const NOTIFICATION_KINDS = ["ntfy", "gotify", "pushover", "discord", "telegram", "slack", "webhook"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];
export interface NotificationConfigs {
  ntfy: { server: string; topic: string; token: string | null }; // server: https://ntfy.sh or self-hosted
  gotify: { server: string; appToken: string };
  pushover: { userKey: string; appToken: string };
  discord: { url: string }; // a channel webhook
  telegram: { botToken: string; chatId: string };
  slack: { url: string }; // an incoming webhook
  webhook: { url: string }; // any URL: POSTed { title, message, url } as JSON
}
export type NotificationConfig = NotificationConfigs[NotificationKind];
// Fields that are credentials: the API sends them back masked.
export const SECRET_FIELDS: { [K in NotificationKind]: ReadonlyArray<keyof NotificationConfigs[K]> } = {
  ntfy: ["token"],
  gotify: ["appToken"],
  pushover: ["userKey", "appToken"],
  discord: ["url"],
  telegram: ["botToken"],
  slack: ["url"],
  webhook: ["url"],
};

// 1. Users
export const users = mysqlTable("users", {
  id: varchar("id", { length: 36 }).primaryKey(),
  email: varchar("email", { length: 255 }).unique().notNull(),
  // What others see (docs/api/auth.md §1, "Name"); null = not set, shown as
  // the email. Logging in still uses the email.
  name: varchar("name", { length: 100 }),
  // Your own Year in Coffee song (docs/api/auth.md §1, "Year song"); the file
  // is PHOTO_DIR/songs/<id>. null = none.
  songMime: varchar("song_mime", { length: 32 }),
  songBytes: int("song_bytes"),
  songName: varchar("song_name", { length: 100 }),
  songUploadedAt: timestamp("song_uploaded_at"),
  // The AI chat's picture (docs/api/auth.md §1, "Chat avatar"); the file is
  // PHOTO_DIR/avatars/<id>.webp. null = none.
  chatAvatarUploadedAt: timestamp("chat_avatar_uploaded_at"),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  // Embedded in session tokens; bumping it (e.g. on password change) makes
  // every older session invalid.
  sessionVersion: int("session_version").default(0).notNull(),
  preferences: jsonValue<Partial<UserPreferences>>("preferences"), // null = all defaults
  // Their own AI prompt (docs/api/auth.md §1c): instructions and section
  // texts, used for their brews' analyses and their suggestions. null = the
  // defaults. Kept apart from preferences, which go with every response.
  aiPrompt: jsonValue<AiPrompt>("ai_prompt"),
  // Learned preferences (docs/api/auth.md §1d); null = none, the defaults.
  aiPreferences: jsonValue<AiPreferences>("ai_preferences"),
  // Research settings and own findings (docs/api/research.md §1f); null =
  // the defaults. Theirs, in every workspace; backups carry it in their
  // members block (docs/api/backup.md §2b).
  research: jsonValue<UserResearch>("research"),
  chatLimits: jsonValue<OwnChatLimits>("chat_limits"), // docs/api/chat.md §12; null = none of their own
  // A server admin (docs/api/server.md §10). Only granted on the server
  // (`npm run admin -- grant <email>`), never through the API, so it can't
  // be claimed by registering an address.
  isAdmin: boolean("is_admin").default(false).notNull(),
  // When they proved they read mail sent to `email` (docs/api/auth.md §1e);
  // null = not verified. Only matters when the server has email verification on.
  emailVerifiedAt: timestamp("email_verified_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// One-time links mailed to a person (docs/api/auth.md §1e). Only the SHA-256
// of the token is kept, with the address it was sent to. Not in backups.
export const emailTokens = mysqlTable(
  "email_tokens",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: varchar("purpose", { length: 20 }).notNull(), // 'verify'
    email: varchar("email", { length: 255 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    byHash: unique("email_tokens_hash").on(table.tokenHash),
    byUser: index("email_tokens_user").on(table.userId),
  })
);

// 1c. Server settings (docs/api/server.md §10): what server admins set for
// the whole server, one row per key. "backups" holds BackupSettings;
// "backups_status" what the worker last did (BackupStatus).
export const BACKUP_FREQUENCIES = ["off", "daily", "weekly"] as const;
export type BackupFrequency = (typeof BACKUP_FREQUENCIES)[number];
export interface BackupSettings {
  frequency: BackupFrequency;
  hour: number; // 0-23, in BACKUP_TIMEZONE
  weekday: number; // 0-6, Sunday first (weekly only)
  keep: number; // 1-90: the newest dumps kept, older ones deleted
}
export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { frequency: "off", hour: 3, weekday: 0, keep: 7 };
export interface BackupStatus {
  lastRunAt: string | null; // ISO
  lastFile: string | null;
  lastBytes: number | null;
  lastError: string | null; // set when the last run failed
}
export const serverSettings = mysqlTable("server_settings", {
  key: varchar("key", { length: 50 }).primaryKey(),
  value: jsonValue<unknown>("value"),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// 1b. Notification channels (per person; see NOTIFICATION_KINDS above)
export const notificationChannels = mysqlTable(
  "notification_channels",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 }).$type<NotificationKind>().notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    config: jsonValue<NotificationConfig>("config").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    userKindUnique: unique("notification_channels_user_kind_unique").on(table.userId, table.kind),
  })
);

// 1c. Web Push devices (docs/api/notifications.md §1b, "Web Push"): one row
// per subscribed device, each switchable. endpoint_hash (SHA-256 hex of the
// endpoint) is the unique key, since the endpoint is too long to index.
export const pushSubscriptions = mysqlTable("push_subscriptions", {
  id: varchar("id", { length: 36 }).primaryKey(),
  userId: varchar("user_id", { length: 36 })
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  endpoint: varchar("endpoint", { length: 1000 }).notNull(),
  endpointHash: varchar("endpoint_hash", { length: 64 }).notNull().unique(),
  p256dh: varchar("p256dh", { length: 200 }).notNull(),
  auth: varchar("auth", { length: 200 }).notNull(),
  label: varchar("label", { length: 60 }).notNull(),
  enabled: boolean("enabled").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 2. Workspaces (Coffee Bars)
export const workspaces = mysqlTable("workspaces", {
  id: varchar("id", { length: 36 }).primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 255 }).unique().notNull(), // Powers /menu/:slug
  isPublicMenuEnabled: boolean("is_public_menu_enabled").default(false).notNull(),
  // Currency of menu prices (ISO 4217, e.g. "USD"); needed once an item has a
  // price (docs/api/menu.md §7b).
  menuCurrency: varchar("menu_currency", { length: 3 }),
  // The public menu's title (docs/api/menu.md §7b); null = the workspace name.
  menuTitle: varchar("menu_title", { length: 255 }),
  // What the public menu shows under each drink or brewer by default; an
  // item can override either (docs/api/menu.md §7b).
  menuShowMethod: boolean("menu_show_method").default(true).notNull(), // "Filter", "Espresso"
  menuShowIngredients: boolean("menu_show_ingredients").default(false).notNull(),
  // The public menu's branding (docs/api/menu.md §7b): an accent colour
  // ("#rrggbb"), a line under the title, and logos, stored like bean photos
  // (PHOTO_DIR/<workspaceId>/<id>.webp). null = none.
  menuAccentColor: varchar("menu_accent_color", { length: 7 }),
  menuTagline: varchar("menu_tagline", { length: 255 }),
  // Up to MAX_MENU_LOGOS, in order: the first is the one the menu shows, the
  // others are kept to swap in. null or [] = none.
  menuLogoIds: jsonValue<string[]>("menu_logo_ids"),
  settings: jsonValue<Partial<WorkspaceSettings>>("settings"), // null = all defaults
  // The workspace's research defaults and shared findings (docs/api/research.md
  // §1f), owners'; null = none. In its backups (the file's "workspace" block).
  research: jsonValue<ResearchSettings>("research"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 3. Workspace Members (Many-to-Many User <-> Workspace)
// A person's own added Insights charts in a workspace (docs/api/stats.md
// §11b): an Explore view kept on a tab, or a built-in chart on the Overview.
export const INSIGHT_TABS = ["overview", "brews", "beans", "methods", "recipes", "tools", "grinders"] as const;
export type InsightTab = (typeof INSIGHT_TABS)[number];
export type InsightChart =
  | { id: string; kind: "explore"; tab: InsightTab; x: string; y: string; color?: string; grinder?: string }
  | { id: string; kind: "chart"; tab: "overview"; chart: string }; // a built-in chart's id, "brews.rating"
export const MAX_INSIGHT_CHARTS = 50;
// Each tab's own order and hidden charts (§11b): ids are a built-in chart's
// ("brews.rating"), an Overview tile's ("tile.brews") or an added Explore
// chart's ("pin:<id>"); only built-in ones hide (an added one is removed
// instead). `tilesBelow`: the Overview's tiles go under its charts.
export type InsightLayout = Partial<Record<InsightTab, { order?: string[]; hidden?: string[]; tilesBelow?: boolean }>>;
export const MAX_LAYOUT_IDS = 100;

export const workspaceMembers = mysqlTable(
  "workspace_members",
  {
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 50 }).notNull(), // 'owner' | 'barista' | 'viewer'
    chatEnabled: boolean("chat_enabled").notNull().default(true), // docs/api/chat.md §12
    insightCharts: jsonValue<InsightChart[]>("insight_charts"), // in the order added; null = none
    insightLayout: jsonValue<InsightLayout>("insight_layout"), // null = every tab as built
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.workspaceId] }),
  })
);

// A pending offer to join a workspace (docs/api/workspaces.md §2, "Invites").
// By email, so it can exist before the person has an account; accepting is
// the person's own act. Not in backups (NOT_BACKED_UP): it's about people.
export const workspaceInvites = mysqlTable(
  "workspace_invites",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 255 }).notNull(), // lower-case
    role: varchar("role", { length: 50 }).notNull(), // 'owner' | 'barista' | 'viewer'
    invitedBy: varchar("invited_by", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    oncePerEmail: unique("workspace_invites_workspace_email").on(table.workspaceId, table.email),
    byEmail: index("workspace_invites_email").on(table.email),
  })
);
export type WorkspaceInvite = typeof workspaceInvites.$inferSelect;

// 3b. Guests (docs/api/guests.md §2d): who a brew is made for besides the
// person logging it (backlog 67). Just a name: linking one to a member waits
// for an invite they accept (backlog 67, "Later"). Archived like vessels.
export const guests = mysqlTable(
  "guests",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // e.g. "Sam"
    notes: varchar("notes", { length: 1000 }), // e.g. "oat milk, no sugar"
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("guests_workspace_name_unique").on(table.workspaceId, table.name),
  })
);
export type Guest = typeof guests.$inferSelect;

// 4. Beans & Inventory
export const ROAST_LEVELS = ["light", "medium_light", "medium", "medium_dark", "dark"] as const;
export type RoastLevel = (typeof ROAST_LEVELS)[number];
// What the roaster roasted it for (docs/api/beans.md §4).
export const ROAST_TYPES = ["filter", "espresso", "omni"] as const;
export type RoastType = (typeof ROAST_TYPES)[number];
// The traditional roast names, lightest to darkest. Each one implies a 5-step
// ROAST_LEVEL (DETAILED_ROAST_TO_LEVEL); the form fills roastLevel from it,
// but the two are stored apart so roastLevel can still be set by hand.
export const DETAILED_ROAST_LEVELS = [
  "cinnamon", "american", "new_england", "half_city", "modern_light", "city",
  "city_plus", "full_city", "full_city_plus", "italian", "vienna", "french",
] as const;
export type DetailedRoastLevel = (typeof DETAILED_ROAST_LEVELS)[number];
export const DETAILED_ROAST_TO_LEVEL: Record<DetailedRoastLevel, RoastLevel> = {
  cinnamon: "light",
  american: "light",
  new_england: "light",
  half_city: "light",
  modern_light: "medium_light",
  city: "medium_light",
  city_plus: "medium",
  full_city: "medium",
  full_city_plus: "medium_dark",
  italian: "dark",
  vienna: "dark",
  french: "dark",
};
export const BLEND_TYPES = ["single_origin", "blend", "other"] as const;
export type BlendType = (typeof BLEND_TYPES)[number];
// Which coffee species it is (docs/api/beans.md §4); a blend may have several.
export const COFFEE_SPECIES = ["arabica", "robusta", "liberica", "excelsa", "eugenioides"] as const;
export type CoffeeSpecies = (typeof COFFEE_SPECIES)[number];
// Where the coffee was grown, as the coffee trade groups origins
// (docs/api/beans.md §4). central_america includes Mexico and the Caribbean;
// arabia is Yemen; pacific is PNG, Hawaii and Australia.
export const ORIGIN_AREAS = [
  "africa", "arabia", "central_america", "south_america", "asia", "pacific",
] as const;
export type OriginArea = (typeof ORIGIN_AREAS)[number];
// How the coffee was processed (docs/api/bean-processes.md §4b): an editable
// list per workspace, seeded with these built-ins. A built-in keeps its key
// (`builtin`) when renamed, so the AI still knows what it is.
export const BEAN_PROCESSES = [
  "washed", "natural", "wet_hulled", "honey", "mechanically_washed", "anaerobic",
  "carbonic_maceration", "co_fermentation", "thermal_shock", "lactic",
] as const;
export type BeanProcess = (typeof BEAN_PROCESSES)[number];
export const DEFAULT_BEAN_PROCESSES: ReadonlyArray<{ builtin: BeanProcess; name: string }> = [
  { builtin: "washed", name: "Washed" },
  { builtin: "natural", name: "Natural" },
  { builtin: "wet_hulled", name: "Wet-Hulled" },
  { builtin: "honey", name: "Honey" },
  { builtin: "mechanically_washed", name: "Mechanically Washed" },
  { builtin: "anaerobic", name: "Anaerobic Fermentation" },
  { builtin: "carbonic_maceration", name: "Carbonic Maceration" },
  { builtin: "co_fermentation", name: "Co-Fermentation" },
  { builtin: "thermal_shock", name: "Thermal Shock" },
  { builtin: "lactic", name: "Lactic Fermentation" },
];

export const beanProcesses = mysqlTable(
  "bean_processes",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // unique per workspace, case-insensitive
    position: int("position").notNull(),
    hidden: boolean("hidden").default(false).notNull(), // left out of the bean form's choices
    builtin: varchar("builtin", { length: 30 }).$type<BeanProcess>(), // the seeded key, or null for custom ones
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    uniqueName: unique("bean_processes_workspace_name").on(table.workspaceId, table.name),
  })
);
export type BeanProcessRow = typeof beanProcesses.$inferSelect;

export const beans = mysqlTable("beans", {
  id: varchar("id", { length: 36 }).primaryKey(),
  workspaceId: varchar("workspace_id", { length: 36 })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  roasterName: varchar("roaster_name", { length: 255 }).notNull(),
  beanName: varchar("bean_name", { length: 255 }).notNull(),
  processId: varchar("process_id", { length: 36 }).references((): AnyMySqlColumn => beanProcesses.id, { onDelete: "set null" }),
  containerId: varchar("container_id", { length: 36 }).references((): AnyMySqlColumn => containers.id, { onDelete: "set null" }),
  // One of ROAST_LEVELS, or null if unknown. Used to estimate beverage yield
  // when scaling a recipe (unknown is treated as light). Derived by the API
  // from detailedRoastLevel when that is set (docs/api/beans.md §4).
  roastLevel: varchar("roast_level", { length: 20 }),
  roastDate: timestamp("roast_date"),
  inventoryWeightGrams: int("inventory_weight_grams").default(0).notNull(),
  // When stock was last set by weighing or Matches (docs/api/beans.md,
  // "Inventory count"); a hand edit of stock leaves it. null = never.
  lastCountedAt: timestamp("last_counted_at"),
  showOnPublicMenu: boolean("show_on_public_menu").default(true).notNull(),
  // Optional details (docs/api/beans.md §4). null = unknown.
  roastType: varchar("roast_type", { length: 20 }).$type<RoastType>(), // ROAST_TYPES
  detailedRoastLevel: varchar("detailed_roast_level", { length: 20 }).$type<DetailedRoastLevel>(), // DETAILED_ROAST_LEVELS
  // Weight lost in roasting, % of the green weight (docs/api/beans.md §4): how
  // developed the roast is. One bag's roast, so a copy doesn't keep it.
  roastWeightLossPercent: decimal("roast_weight_loss_percent", { precision: 3, scale: 1, mode: "number" }),
  blendType: varchar("blend_type", { length: 20 }).$type<BlendType>(), // BLEND_TYPES
  decaf: boolean("decaf").default(false).notNull(),
  // The varieties (cultivars) as the roaster names them, e.g. ["SL28", "SL34"],
  // and the species, each COFFEE_SPECIES once (docs/api/beans.md §4). null =
  // not stated; the API never stores an empty list.
  varieties: jsonValue<string[]>("varieties"),
  species: jsonValue<CoffeeSpecies[]>("species"),
  website: varchar("website", { length: 500 }), // http(s) URL, to buy it again
  // Price of one bag: amount and ISO 4217 currency, both or neither (the API).
  // With bagWeightGrams, clients work out a price per gram.
  priceAmount: decimal("price_amount", { precision: 8, scale: 2, mode: "number" }),
  priceCurrency: varchar("price_currency", { length: 3 }),
  bagWeightGrams: int("bag_weight_grams"),
  notes: text("notes"),
  flavorProfile: varchar("flavor_profile", { length: 500 }), // the roaster's tasting notes
  originArea: varchar("origin_area", { length: 20 }).$type<OriginArea>(), // ORIGIN_AREAS
  country: varchar("country", { length: 100 }), // free text; a blend may list several
  region: varchar("region", { length: 255 }), // the growing area within the country, e.g. Yirgacheffe
  altitudeMasl: int("altitude_masl"), // metres above sea level
  producer: varchar("producer", { length: 255 }),
  purchaseDate: date("purchase_date", { mode: "string" }), // YYYY-MM-DD
  greenSupplier: varchar("green_supplier", { length: 255 }), // who sold the green coffee
  // Which roast of this bean: home roasters log each small batch as its own
  // bean (docs/api/beans.md §4). Free text: "3", "R-12".
  batchNumber: varchar("batch_number", { length: 50 }),
  rating: decimal("rating", { precision: 2, scale: 1, mode: "number" }), // 0.5-5 in 0.5 steps, the bean overall
  review: text("review"), // what the coffee was like overall; Notes hold the facts
  // Archived beans (docs/api/beans.md §4) leave the brew picker and the public
  // menu; past brews keep them. null = active.
  archivedAt: timestamp("archived_at"),
  // Resting (docs/api/beans.md §4, "Resting"): aging before it's ready, ready
  // on restingUntil (YYYY-MM-DD); null = not resting. A frozen bean is never
  // resting. restingBy (who set it) gets the reminders; restLastRemindedOn is
  // the local day the last one went, cleared when the rest changes.
  restingUntil: date("resting_until", { mode: "string" }),
  restInBrewPicker: boolean("rest_in_brew_picker").default(false).notNull(),
  restingBy: varchar("resting_by", { length: 36 }).references((): AnyMySqlColumn => users.id, { onDelete: "set null" }),
  restLastRemindedOn: date("rest_last_reminded_on", { mode: "string" }),
  createdAt: timestamp("created_at").defaultNow().notNull(), // "date added"
});

// 4b. Bean Freeze Periods (Effective Roast Age)
// A bean's effective age is the days since roasting minus every day spent
// frozen. Each freeze is a period; thawedOn is null while still frozen, and a
// bean has at most one open period (enforced by the API). Dates are calendar
// dates (no time zone). Kept as history, not a flag, so the age at the time
// of any past brew can be recomputed (the LLM worker sends it).
export const beanFreezes = mysqlTable("bean_freezes", {
  id: varchar("id", { length: 36 }).primaryKey(),
  beanId: varchar("bean_id", { length: 36 })
    .notNull()
    .references(() => beans.id, { onDelete: "cascade" }),
  frozenOn: date("frozen_on", { mode: "string" }).notNull(), // YYYY-MM-DD
  thawedOn: date("thawed_on", { mode: "string" }), // null = still frozen
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 4c. Bean photos (docs/api/bean-photos.md §4c): the bag or label, up to
// MAX_BEAN_PHOTOS per bean, position 0 is the cover. The image is a WebP
// file (PHOTO_DIR/<workspaceId>/<id>.webp), resized and stripped of EXIF on
// upload; only its size is stored here.
export const MAX_BEAN_PHOTOS = 6;
export const beanPhotos = mysqlTable("bean_photos", {
  id: varchar("id", { length: 36 }).primaryKey(),
  beanId: varchar("bean_id", { length: 36 })
    .notNull()
    .references(() => beans.id, { onDelete: "cascade" }),
  position: int("position").notNull(), // 0 = the cover
  width: int("width").notNull(),
  height: int("height").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const GRINDER_ADJUSTMENTS = ["stepped", "stepless"] as const;
export const BURR_TYPES = ["conical", "flat"] as const;
export const GRINDER_POWER = ["manual", "electric"] as const;
// Machine capabilities: who controls pre-infusion, flow and pressure.
export const PREINFUSION_MODES = ["none", "automatic", "manual"] as const;
export const PROFILE_CONTROLS = ["none", "manual", "programmable"] as const;
export type GrinderAdjustment = (typeof GRINDER_ADJUSTMENTS)[number];
export type BurrType = (typeof BURR_TYPES)[number];
export type GrinderPower = (typeof GRINDER_POWER)[number];
// A grinder's starting point for a method (style null = all its styles) or
// one of that method's styles (never "other").
export interface GrinderStartingPoint {
  method: MethodKind;
  style: RecipeStyle | null;
  setting: number;
}
export type Preinfusion = (typeof PREINFUSION_MODES)[number];
export type ProfileControl = (typeof PROFILE_CONTROLS)[number];

// 5. Brewers (Per-Workspace Equipment That Makes the Coffee)
// A V60, French press, AeroPress, OXO Rapid Brewer or an espresso machine.
// Owners and baristas can add brewers. Recipes belong to a brewer.
// - `kind`, the brew method (METHOD_KINDS), is how brewers are grouped (they
//   have no category) and decides which recipe fields apply, the steps and
//   the timer (docs/api/README.md §3, §5), and which drinks the brewer can make
//   (a drink needs a method, 7d). Espresso has its own fields; filter,
//   stovetop (moka pot, ibrik) and other all use filter's (dose + water).
// How a cup is brewed (pour over, immersion, soup shot, moka…) is the recipe's
// `style`, not the brewer's: one brewer can do several.
// Espresso brewers also record what the barista controls (pre-infusion, flow,
// pressure); the shot timer and the AI use it. The public menu places brewers
// through the menu builder (7e). Archived like grinders once brews used it.
export const METHOD_KINDS = ["filter", "espresso", "stovetop", "other"] as const;
export type MethodKind = (typeof METHOD_KINDS)[number];
// A recipe's style, by its brewer's method: how the cup is brewed. Descriptive
// (lists, the AI); it changes no fields or timer behaviour.
export const FILTER_STYLES = ["pour_over", "immersion", "hybrid", "cold_brew", "rapid_cold", "kyoto_drip", "other"] as const;
export const ESPRESSO_STYLES = ["standard", "soup", "other"] as const;
export const STOVETOP_STYLES = ["moka", "ibrik", "other"] as const;
export const OTHER_STYLES = ["other"] as const;
export const RECIPE_STYLES = ["pour_over", "immersion", "hybrid", "cold_brew", "rapid_cold", "kyoto_drip", "standard", "soup", "moka", "ibrik", "other"] as const;
export type RecipeStyle = (typeof RECIPE_STYLES)[number];
// Cold styles (docs/api/recipe-styles.md §5e), by what a style brews like:
// long ones steep or drip for hours (Start steep, then Finish later; no
// timer), rapid cold runs the timer in minutes. All three can be served
// diluted. Kyoto drip is percolation; cold brew and rapid cold (an OXO Rapid
// Brewer) are immersion for extraction yield.
export const LONG_STYLES: readonly RecipeStyle[] = ["cold_brew", "kyoto_drip"];
// A long style's finished brew is a batch servings are taken from
// (docs/api/brew-servings.md §6c).
export const isBatchStyle = (brewsLike: RecipeStyle | null | undefined): boolean => !!brewsLike && LONG_STYLES.includes(brewsLike);
export const COLD_STYLES: readonly RecipeStyle[] = ["cold_brew", "kyoto_drip", "rapid_cold"];
export const STEEP_TEMPS = ["fridge", "room"] as const;
export type SteepTemp = (typeof STEEP_TEMPS)[number];
export const DILUTION_WITH = ["water", "milk", "ice", "other"] as const;
export type DilutionWith = (typeof DILUTION_WITH)[number];
export const STYLES_BY_KIND: Record<MethodKind, readonly RecipeStyle[]> = {
  filter: FILTER_STYLES,
  espresso: ESPRESSO_STYLES,
  stovetop: STOVETOP_STYLES,
  other: OTHER_STYLES,
};

// 5f. Brewer methods (docs/api/brewer-methods.md §3e): how the workspace
// groups its brewers, seeded with the built-in methods. A method behaves like
// one of METHOD_KINDS (behaviour): itself for a built-in, the one chosen for a
// custom method ("Siphon" behaves like filter). A brewer's kind is always its
// method's behaviour, so recipe fields, the timer, styles, drinks, tools and
// the AI keep working off the kind; the method only names and groups.
export const METHOD_NAMES: Record<MethodKind, string> = { filter: "Filter", espresso: "Espresso", stovetop: "Stovetop", other: "Other" };
export const brewerMethods = mysqlTable(
  "brewer_methods",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // unique per workspace, case-insensitive
    position: int("position").notNull(),
    hidden: boolean("hidden").default(false).notNull(), // left out of the brewer form's choices
    builtin: varchar("builtin", { length: 20 }).$type<MethodKind>(), // the seeded kind, or null for custom ones
    behaviour: varchar("behaviour", { length: 20 }).$type<MethodKind>().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    uniqueName: unique("brewer_methods_workspace_name").on(table.workspaceId, table.name),
  })
);
export type BrewerMethodRow = typeof brewerMethods.$inferSelect;

export const brewers = mysqlTable(
  "brewers",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // e.g. "V60", "Linea Mini"
    kind: varchar("kind", { length: 20 }).$type<MethodKind>().default("filter").notNull(), // its method's behaviour
    // The workspace's method it's grouped under (§3e). Deleting a custom method
    // moves its brewers to the built-in of the same behaviour first.
    methodId: varchar("method_id", { length: 36 }).references((): AnyMySqlColumn => brewerMethods.id, { onDelete: "set null" }),
    notes: varchar("notes", { length: 255 }),
    // Espresso only (other kinds keep "none").
    preinfusion: varchar("preinfusion", { length: 20 }).$type<Preinfusion>().default("none").notNull(),
    flowControl: varchar("flow_control", { length: 20 }).$type<ProfileControl>().default("none").notNull(),
    pressureControl: varchar("pressure_control", { length: 20 }).$type<ProfileControl>().default("none").notNull(),
    // Seconds taken off the brew time when Finish & Save is tapped, for a
    // brewer whose brew ends while your hands are busy (pressing an OXO until
    // the hiss); negative adds them, for tapping early. Null = none. A recipe
    // can set its own (docs/api/brewers.md §3).
    finishOffsetSec: int("finish_offset_sec"),
    // Water the spent grounds keep, g per g of coffee, for the yield estimate:
    // a pressed brewer (OXO, AeroPress) keeps about 1, a drip cone 2+. Null =
    // learned from measured brews with it (docs/api/brewers.md §3).
    groundsRetention: decimal("grounds_retention", { precision: 3, scale: 2, mode: "number" }),
    // The vessel a new brew with it is weighed in; a recipe's own wins, and a
    // repeat that keeps its vessel wins over both (docs/api/brewers.md §3).
    defaultVesselId: varchar("default_vessel_id", { length: 36 }).references((): AnyMySqlColumn => vessels.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("brewers_workspace_name_unique").on(table.workspaceId, table.name),
  })
);

// 5b. Grinders (Per-Workspace Equipment)
// Brew logs record which grinder was used, since a grind setting ("20") only
// means something for a specific grinder. Recipes stay grinder-neutral.
// A grinder used by brew logs is archived (archivedAt set) rather than deleted:
// it leaves the pickers but history keeps its name. Unused ones can be deleted.
export const grinders = mysqlTable(
  "grinders",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // e.g. "Comandante C40"
    notes: varchar("notes", { length: 255 }), // e.g. "stepped, 0-40 clicks"
    // Optional details (docs/api/grinders.md §3b). The range and step let the AI
    // talk in clicks/steps; the rest is reference.
    adjustment: varchar("adjustment", { length: 20 }).$type<GrinderAdjustment>(), // GRINDER_ADJUSTMENTS
    settingMin: decimal("setting_min", { precision: 6, scale: 2, mode: "number" }), // with settingMax: both or neither
    settingMax: decimal("setting_max", { precision: 6, scale: 2, mode: "number" }),
    stepSize: decimal("step_size", { precision: 5, scale: 2, mode: "number" }), // e.g. 1 click
    // How far the barista usually moves the dial when dialing in, in dial
    // units (e.g. 2 on a C40): a hint for the AI's grind suggestions.
    usualAdjustment: decimal("usual_adjustment", { precision: 6, scale: 2, mode: "number" }),
    burrType: varchar("burr_type", { length: 20 }).$type<BurrType>(), // BURR_TYPES
    burrSizeMm: int("burr_size_mm"),
    power: varchar("power", { length: 20 }).$type<GrinderPower>(), // GRINDER_POWER
    // Variable-speed grinders: brews record the speed (grindRpm). The RPM
    // range is optional, both or neither, and only with variableSpeed.
    variableSpeed: boolean("variable_speed").default(false).notNull(),
    rpmMin: int("rpm_min"),
    rpmMax: int("rpm_max"),
    // Starting points (docs/api/grinders.md §3b, "Starting points"): what a
    // recipe's grind for this grinder is pre-filled with. A style's row wins
    // over its method's, which wins over startingSetting. Recipes keep their
    // own (recipeGrindSettings); these only fill them in.
    startingSetting: decimal("starting_setting", { precision: 6, scale: 2, mode: "number" }),
    startingPoints: jsonValue<GrinderStartingPoint[] | null>("starting_points"),
    // Methods it can't grind for: hidden from those methods' grinder pickers.
    unavailableMethods: jsonValue<MethodKind[] | null>("unavailable_methods"),
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("grinders_workspace_name_unique").on(table.workspaceId, table.name),
  })
);

// 10. Roasting Machines (Per-Workspace, Home Roasting)
// What a home roaster roasts on (docs/api/roasting-machines.md §3f). Roasts
// record which one. Archived like grinders once roasts use it.
export const roastingMachines = mysqlTable(
  "roasting_machines",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // e.g. "Kaffelogic Nano 7"
    notes: varchar("notes", { length: 255 }),
    capacityGrams: int("capacity_grams"), // the largest batch of green coffee
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("roasting_machines_workspace_name_unique").on(table.workspaceId, table.name),
  })
);
export type RoastingMachine = typeof roastingMachines.$inferSelect;

// 11. Vessels (Per-Workspace Equipment)
// A carafe, mug or cup with a known weight (docs/api/vessels.md §3g). A brew
// weighed in one subtracts it to get its yield. Archived like grinders.
export const vessels = mysqlTable(
  "vessels",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // e.g. "Glass carafe"
    weightGrams: decimal("weight_grams", { precision: 6, scale: 2, mode: "number" }).notNull(),
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("vessels_workspace_name_unique").on(table.workspaceId, table.name),
  })
);
export type Vessel = typeof vessels.$inferSelect;

// 11a. Containers (Per-Workspace Bean Storage)
// A jar, tin or bag with a known empty weight (docs/api/containers.md §3i).
export const containers = mysqlTable(
  "containers",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // e.g. "Fellow Atmos 1.2 L"
    weightGrams: decimal("weight_grams", { precision: 6, scale: 2, mode: "number" }).notNull(),
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("containers_workspace_name_unique").on(table.workspaceId, table.name),
  })
);
export type Container = typeof containers.$inferSelect;

// 10b. Green Coffees (Per-Workspace Green Stock, Home Roasting)
// Unroasted coffee bought to roast (docs/api/green-coffees.md §4e). The
// origin columns mirror the bean's, so a roast can copy them onto the bean
// it makes. weightLeftGrams goes down as roasts use it; below lowStockGrams
// it's low. Archived once used up, or deleted.
export const greenCoffees = mysqlTable(
  "green_coffees",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(), // e.g. "Ethiopia Guji Hambela"
    originArea: varchar("origin_area", { length: 20 }).$type<OriginArea>(), // ORIGIN_AREAS
    country: varchar("country", { length: 100 }),
    region: varchar("region", { length: 255 }),
    producer: varchar("producer", { length: 255 }),
    altitudeMasl: int("altitude_masl"),
    varieties: jsonValue<string[]>("varieties"), // as on beans: null = not stated
    species: jsonValue<CoffeeSpecies[]>("species"),
    processId: varchar("process_id", { length: 36 }).references((): AnyMySqlColumn => beanProcesses.id, { onDelete: "set null" }),
    supplier: varchar("supplier", { length: 255 }),
    lot: varchar("lot", { length: 100 }), // the supplier's lot or reference
    // What the whole purchase cost: amount and ISO 4217 currency, both or neither.
    priceAmount: decimal("price_amount", { precision: 8, scale: 2, mode: "number" }),
    priceCurrency: varchar("price_currency", { length: 3 }),
    weightBoughtGrams: int("weight_bought_grams"),
    weightLeftGrams: int("weight_left_grams").default(0).notNull(),
    lowStockGrams: int("low_stock_grams"), // null = never low
    purchaseDate: date("purchase_date", { mode: "string" }), // YYYY-MM-DD
    receivedDate: date("received_date", { mode: "string" }), // YYYY-MM-DD: when the supplier delivered it
    notes: text("notes"),
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("green_coffees_workspace_name_unique").on(table.workspaceId, table.name),
  })
);
export type GreenCoffee = typeof greenCoffees.$inferSelect;

// 10c. Roasts (Home Roasting's Roast Log)
// One batch roasted (docs/api/roasts.md §4f): which green coffee and how much
// went in, what came out, and the roast's temperatures and times. Saving one
// creates its bean (beanId), and editing the roast keeps that bean in step.
// greenStockTakenGrams is what it took off the green coffee's weightLeftGrams
// (no more than was left), given back when the roast is deleted or changed.
// The links are set null when what they point at is deleted: the roast stays.
export const roasts = mysqlTable(
  "roasts",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    greenCoffeeId: varchar("green_coffee_id", { length: 36 }).references(() => greenCoffees.id, { onDelete: "set null" }),
    machineId: varchar("machine_id", { length: 36 }).references(() => roastingMachines.id, { onDelete: "set null" }),
    beanId: varchar("bean_id", { length: 36 }).references(() => beans.id, { onDelete: "set null" }),
    userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }), // who roasted it
    roastedAt: timestamp("roasted_at").notNull(),
    utcOffsetMinutes: int("utc_offset_minutes"), // the logging device's, as on brew logs: the local roast date
    batchNumber: varchar("batch_number", { length: 50 }),
    greenGrams: int("green_grams").notNull(),
    roastedGrams: int("roasted_grams").notNull(),
    greenStockTakenGrams: int("green_stock_taken_grams").default(0).notNull(),
    roastType: varchar("roast_type", { length: 20 }).$type<RoastType>(), // ROAST_TYPES
    detailedRoastLevel: varchar("detailed_roast_level", { length: 20 }).$type<DetailedRoastLevel>(), // sets roastLevel, as on beans
    roastLevel: varchar("roast_level", { length: 20 }).$type<RoastLevel>(),
    chargeTempC: decimal("charge_temp_c", { precision: 4, scale: 1, mode: "number" }),
    dropTempC: decimal("drop_temp_c", { precision: 4, scale: 1, mode: "number" }),
    firstCrackSec: int("first_crack_sec"), // from charge; development time = totalSec - firstCrackSec
    totalSec: int("total_sec"), // charge to drop
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    beanUnique: unique("roasts_bean_unique").on(table.beanId),
  })
);
export type Roast = typeof roasts.$inferSelect;

// 5c. Water Profiles (Per-Workspace Brew Water)
// The water a brew was made with (docs/api/water-profiles.md §3c). Every
// figure is optional, in mg/L (ppm); GH and KH are expressed as CaCO3. At most
// one profile is the default (the API keeps it so), which new brews start on.
// Archived like grinders once brews use them.
export const waterProfiles = mysqlTable(
  "water_profiles",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // e.g. "Third Wave Water"
    notes: varchar("notes", { length: 255 }),
    isDefault: boolean("is_default").default(false).notNull(),
    tdsPpm: decimal("tds_ppm", { precision: 7, scale: 2, mode: "number" }),
    generalHardnessPpm: decimal("general_hardness_ppm", { precision: 7, scale: 2, mode: "number" }), // GH as CaCO3
    alkalinityPpm: decimal("alkalinity_ppm", { precision: 7, scale: 2, mode: "number" }), // KH as CaCO3
    calciumPpm: decimal("calcium_ppm", { precision: 7, scale: 2, mode: "number" }),
    magnesiumPpm: decimal("magnesium_ppm", { precision: 7, scale: 2, mode: "number" }),
    sodiumPpm: decimal("sodium_ppm", { precision: 7, scale: 2, mode: "number" }),
    potassiumPpm: decimal("potassium_ppm", { precision: 7, scale: 2, mode: "number" }),
    bicarbonatePpm: decimal("bicarbonate_ppm", { precision: 7, scale: 2, mode: "number" }),
    chloridePpm: decimal("chloride_ppm", { precision: 7, scale: 2, mode: "number" }),
    sulfatePpm: decimal("sulfate_ppm", { precision: 7, scale: 2, mode: "number" }),
    ph: decimal("ph", { precision: 3, scale: 1, mode: "number" }),
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("water_profiles_workspace_name_unique").on(table.workspaceId, table.name),
  })
);

// 5d. Prep Tools (Per-Workspace, Ordered)
// What a brew's prep used: WDT, a puck screen, a rinsed paper filter…
// (docs/api/prep-tools.md §3d). methodKinds and prep_tool_brewers say which
// brews offer it (both empty = every brew); position is the order of the
// brew checklist.
// Seeded with DEFAULT_PREP_TOOLS when a workspace is created. Archived like
// grinders once brews use them.
export const DEFAULT_PREP_TOOLS = [
  { name: "WDT", methodKinds: ["espresso"] },
  { name: "Puck screen", methodKinds: ["espresso"] },
  { name: "Distributor", methodKinds: ["espresso"] },
  { name: "Shaker", methodKinds: ["espresso"] },
  { name: "Bottom paper filter", methodKinds: ["espresso"] },
  { name: "Top paper filter", methodKinds: ["espresso"] },
  { name: "Rinsed paper filter", methodKinds: ["filter"] },
  { name: "Metal filter", methodKinds: ["filter"] },
  { name: "Cloth filter", methodKinds: ["filter"] },
  { name: "RDT", methodKinds: [] },
  { name: "Sifted fines", methodKinds: [] },
] as const satisfies ReadonlyArray<{ name: string; methodKinds: readonly MethodKind[] }>;

export const prepTools = mysqlTable(
  "prep_tools",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    // Where it's offered (docs/api/prep-tools.md §3d): these methods, plus the
    // brewers in prep_tool_brewers. Both empty = every brew.
    methodKinds: jsonValue<MethodKind[]>("method_kinds").notNull(),
    position: int("position").notNull(), // 1, 2, 3...
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("prep_tools_workspace_name_unique").on(table.workspaceId, table.name),
  })
);

// 5f2. Prep Tool Brewers: the brewers a prep tool is offered for, on top of
// its methodKinds (docs/api/prep-tools.md §3d). Replaced as a whole when the
// tool is edited; deleting either side unlinks it.
export const prepToolBrewers = mysqlTable(
  "prep_tool_brewers",
  {
    prepToolId: varchar("prep_tool_id", { length: 36 })
      .notNull()
      .references(() => prepTools.id, { onDelete: "cascade" }),
    brewerId: varchar("brewer_id", { length: 36 })
      .notNull()
      .references(() => brewers.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.prepToolId, table.brewerId] }),
  })
);

// 5g. Brew problems (docs/api/brew-problems.md §6b): what went wrong while
// brewing, a per-workspace checklist like prep tools. methodKinds and
// brew_problem_brewers say which brews offer it (both empty = every brew);
// position is the checklist order. Seeded with DEFAULT_BREW_PROBLEMS when a
// workspace is created; archived (kept on old brews) or deleted in Bar
// setup → Problems.
export const DEFAULT_BREW_PROBLEMS = [
  { name: "Slow drawdown / stalled bed", methodKinds: ["filter"] },
  { name: "Fast drawdown", methodKinds: ["filter"] },
  { name: "Uneven or cratered bed", methodKinds: ["filter"] },
  { name: "Grounds high on the walls", methodKinds: ["filter"] },
  { name: "Channeling (holes in the bed)", methodKinds: ["filter"] },
  { name: "Filter clogged or collapsed", methodKinds: ["filter"] },
  { name: "Poured too fast or uneven", methodKinds: ["filter"] },
  { name: "Missed a pour target", methodKinds: ["filter"] },
  { name: "Water too hot or cold (kettle off)", methodKinds: ["filter"] },
  { name: "Immersion: grounds didn't sink, crust didn't break", methodKinds: ["filter"] },
  { name: "Channeling / spurting", methodKinds: ["espresso"] },
  { name: "Shot ran fast (gushed)", methodKinds: ["espresso"] },
  { name: "Shot choked or dripped slowly", methodKinds: ["espresso"] },
  { name: "Uneven extraction (one spout first, blonding early)", methodKinds: ["espresso"] },
  { name: "Puck wet or soupy", methodKinds: ["espresso"] },
  { name: "Puck cracked or stuck to the screen", methodKinds: ["espresso"] },
  { name: "Grinder clumping", methodKinds: ["espresso"] },
  { name: "Dose spilled or uneven tamp", methodKinds: ["espresso"] },
  { name: "Machine temperature not settled", methodKinds: ["espresso"] },
  { name: "Stale or old beans", methodKinds: [] },
  { name: "Grind setting changed by mistake", methodKinds: [] },
  { name: "Scale not tared", methodKinds: [] },
  { name: "Distracted / timer missed", methodKinds: [] },
] as const satisfies ReadonlyArray<{ name: string; methodKinds: readonly MethodKind[] }>;

export const brewProblems = mysqlTable(
  "brew_problems",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    // Where it's offered (docs/api/brew-problems.md §6b): these methods, plus
    // the brewers in brew_problem_brewers. Both empty = every brew.
    methodKinds: jsonValue<MethodKind[]>("method_kinds").notNull(),
    position: int("position").notNull(), // 1, 2, 3...
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("brew_problems_workspace_name_unique").on(table.workspaceId, table.name),
  })
);

// 5g2. Brew Problem Brewers: the brewers a brew problem is offered for, on
// top of its methodKinds (docs/api/brew-problems.md §6b). Replaced as a whole
// when the problem is edited; deleting either side unlinks it.
export const brewProblemBrewers = mysqlTable(
  "brew_problem_brewers",
  {
    brewProblemId: varchar("brew_problem_id", { length: 36 })
      .notNull()
      .references(() => brewProblems.id, { onDelete: "cascade" }),
    brewerId: varchar("brewer_id", { length: 36 })
      .notNull()
      .references(() => brewers.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.brewProblemId, table.brewerId] }),
  })
);

// 5g3. Notes (docs/api/notes.md §3h): what the workspace looks up again and
// again (a descaling routine, how much cleaning powder for a tank), made of
// blocks: text formatted like chat replies, and calculators (inputs and the
// results worked out from them by formula). Pinned ones come first; pinning
// is the workspace's, not a person's. The AI never sees them.
export const NOTE_BLOCK_TYPES = ["text", "calculator"] as const;
export interface NoteTextBlock {
  id: string; // stable within the note: the page remembers a calculator's inputs by it
  type: "text";
  text: string;
}
interface NoteCalcField {
  key: string; // what formulas call it: "water", "per_litre"
  label: string;
  unit: string; // shown after the number, "" for none
}
export interface NoteCalcInput extends NoteCalcField {
  value: number; // the default, until someone changes it on the page
}
export interface NoteCalcResult extends NoteCalcField {
  formula: string; // over the inputs and earlier results: "water * per_litre"
  decimals: number;
}
export interface NoteCalculatorBlock {
  id: string;
  type: "calculator";
  title: string; // "" for none
  inputs: NoteCalcInput[];
  results: NoteCalcResult[];
}
export type NoteBlock = NoteTextBlock | NoteCalculatorBlock;

export const notes = mysqlTable(
  "notes",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 100 }).notNull(),
    // In order; [] for an empty note. Checked by the API (noteBlocksSchema).
    blocks: jsonValue<NoteBlock[]>("blocks").notNull(),
    pinnedAt: timestamp("pinned_at"), // null = not pinned
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => ({
    workspaceTitleUnique: unique("notes_workspace_title_unique").on(table.workspaceId, table.title),
  })
);

// 5e. Recipe styles (docs/api/recipe-styles.md §5e): each workspace's list of
// how a recipe brews, per brewer method, seeded with the built-ins below. A
// style "brews like" a built-in (brewsLike): itself for a built-in, the one
// chosen for a custom style ("Inverted" brews like immersion). Extraction yield
// and the AI go by brewsLike, so custom styles are worked out correctly.
export const STYLE_NAMES: Record<RecipeStyle, string> = {
  pour_over: "Pour over",
  immersion: "Immersion",
  hybrid: "Hybrid",
  cold_brew: "Cold brew",
  rapid_cold: "Rapid cold brew",
  kyoto_drip: "Kyoto drip",
  standard: "Standard",
  soup: "Soup",
  moka: "Moka",
  ibrik: "Ibrik",
  other: "Other",
};
export const recipeStyles = mysqlTable(
  "recipe_styles",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 }).$type<MethodKind>().notNull(), // the brewer method it's for
    name: varchar("name", { length: 100 }).notNull(), // unique per workspace and method, case-insensitive
    position: int("position").notNull(), // within its method
    hidden: boolean("hidden").default(false).notNull(), // left out of the recipe form's choices
    builtin: varchar("builtin", { length: 20 }).$type<RecipeStyle>(), // the seeded key, or null for custom ones
    brewsLike: varchar("brews_like", { length: 20 }).$type<RecipeStyle>().notNull(), // one of STYLES_BY_KIND[kind]
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    uniqueName: unique("recipe_styles_workspace_kind_name").on(table.workspaceId, table.kind, table.name),
  })
);
export type RecipeStyleRow = typeof recipeStyles.$inferSelect;

// 6. Recipe Templates (Target Parameters)
export const recipes = mysqlTable("recipes", {
  id: varchar("id", { length: 36 }).primaryKey(),
  workspaceId: varchar("workspace_id", { length: 36 })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  // The API refuses (409) to delete a brewer that recipes still use. The FK
  // cascades rather than restricts so that deleting a workspace (which
  // cascades to both brewers and recipes) isn't blocked by this FK. The API
  // must also reject a brewerId from a different workspace.
  brewerId: varchar("brewer_id", { length: 36 })
    .notNull()
    .references(() => brewers.id, { onDelete: "cascade" }),
  // A variant of another recipe (docs/api/recipes.md §5): an independent copy
  // that remembers its parent, at any depth, on any brewer. Deleting a recipe
  // moves its variants up to its parent (the API; set null is a backstop).
  parentRecipeId: varchar("parent_recipe_id", { length: 36 }).references((): AnyMySqlColumn => recipes.id, {
    onDelete: "set null",
  }),
  targetDoseGrams: decimal("target_dose_grams", { precision: 5, scale: 2, mode: "number" }).notNull(),
  // Water poured in total; the coffee:water ratio is dose:water. Required for
  // filter recipes, null for espresso (enforced by the API).
  targetWaterGrams: decimal("target_water_grams", { precision: 6, scale: 2, mode: "number" }),
  // Flash chilled: ice in the server the hot water is brewed onto (g). The
  // ratio is dose:(water + ice); pour targets count the hot water only.
  // Optional for filter recipes, null for espresso (enforced by the API).
  targetIceGrams: decimal("target_ice_grams", { precision: 6, scale: 2, mode: "number" }),
  // Filter: rough estimate of beverage weight (water minus what
  // the grounds retain). Espresso: the target shot weight (required by the
  // API); the ratio is dose:yield.
  expectedYieldGrams: decimal("expected_yield_grams", { precision: 6, scale: 2, mode: "number" }),
  // Optional target window for the total brew time, in seconds. The API fills
  // a missing end with the other ±15 s, so it's either both or neither.
  expectedFinishMinSec: int("expected_finish_min_sec"),
  expectedFinishMaxSec: int("expected_finish_max_sec"),
  // Espresso only: target window for the first drop, seconds from the start
  // of the shot. Both or neither (the API fills a missing end with ±3 s).
  firstDropMinSec: int("first_drop_min_sec"),
  firstDropMaxSec: int("first_drop_max_sec"),
  // The brewer's finishOffsetSec for this recipe: null = the brewer's, 0 =
  // none. Null for long cold styles, which have no timer (docs/api/recipes.md §5).
  finishOffsetSec: int("finish_offset_sec"),
  // Unit for espresso flow steps: g/s (a scale) or ml/s (a machine's flow meter).
  flowUnit: varchar("flow_unit", { length: 10 }).$type<FlowUnit>().default("g_s").notNull(),
  // Filter only: pour and wait steps take time × (batch factor)^this when the
  // batch is scaled (0.5 = a double batch takes ~1.41× as long, 1 = linear);
  // null = step times stay the same (docs/api/recipes.md §5).
  stepTimeScaling: decimal("step_time_scaling", { precision: 3, scale: 2, mode: "number" }),
  // A brew's water temp moves the step temps by the same degrees
  // (docs/api/recipes.md §5).
  stepTempsFollowBrew: boolean("step_temps_follow_brew").default(false).notNull(),
  targetTempC: decimal("target_temp_c", { precision: 4, scale: 1, mode: "number" }),
  // Cold styles (docs/api/recipes.md §5): the steep window in hours (both or
  // neither, long styles), fridge or room, and how the concentrate is served:
  // 1 : dilutionRatio with dilutionWith (e.g. 1 : 1 water).
  steepMinHours: decimal("steep_min_hours", { precision: 4, scale: 1, mode: "number" }),
  steepMaxHours: decimal("steep_max_hours", { precision: 4, scale: 1, mode: "number" }),
  steepTemp: varchar("steep_temp", { length: 10 }).$type<SteepTemp>(), // STEEP_TEMPS
  dilutionRatio: decimal("dilution_ratio", { precision: 3, scale: 1, mode: "number" }),
  dilutionWith: varchar("dilution_with", { length: 10 }).$type<DilutionWith>(), // DILUTION_WITH
  // How the cup is brewed: one of the workspace's styles for the brewer's
  // method (docs/api/recipe-styles.md §5e); null = not set.
  styleId: varchar("style_id", { length: 36 }).references((): AnyMySqlColumn => recipeStyles.id, { onDelete: "set null" }),
  // Recipes aren't on the public menu; drinks and brewers are (7e).
  // Grind is per grinder: see recipeGrindSettings. The default grinder is
  // preselected when brewing this recipe (else the last one used); deleting
  // the grinder clears it.
  defaultGrinderId: varchar("default_grinder_id", { length: 36 }).references(() => grinders.id, { onDelete: "set null" }),
  // The vessel a new brew of it is weighed in, over the brewer's (docs/api/recipes.md §5).
  defaultVesselId: varchar("default_vessel_id", { length: 36 }).references(() => vessels.id, { onDelete: "set null" }),
  // Archived recipes leave the brew page and drink forms; past brews and drinks
  // that already use them keep them (docs/api/recipes.md §5). null = active.
  archivedAt: timestamp("archived_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(), // "date added" in lists
});

// 6b. Recipe Grind Starting Points (One Per Grinder)
// An approximate starting setting for this recipe on a given grinder. The
// brew flow prefers your last actual setting with that grinder and recipe.
export const recipeGrindSettings = mysqlTable(
  "recipe_grind_settings",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    recipeId: varchar("recipe_id", { length: 36 })
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    grinderId: varchar("grinder_id", { length: 36 })
      .notNull()
      .references(() => grinders.id, { onDelete: "cascade" }),
    setting: decimal("setting", { precision: 6, scale: 2, mode: "number" }).notNull(), // e.g. 20, on the grinder's dial
  },
  (table) => ({
    recipeGrinderUnique: unique("recipe_grind_settings_recipe_grinder_unique").on(table.recipeId, table.grinderId),
  })
);

// 6c. Recipe Prep (the Prep a Recipe Starts With)
// Prep tools ticked when the recipe is chosen on brew setup
// (docs/api/recipes.md §5). Replaced as a whole when the recipe is edited;
// deleting either side unlinks it.
export const recipePrepTools = mysqlTable(
  "recipe_prep_tools",
  {
    recipeId: varchar("recipe_id", { length: 36 })
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    toolId: varchar("tool_id", { length: 36 })
      .notNull()
      .references(() => prepTools.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.recipeId, table.toolId] }),
  })
);

// 7. Recipe Steps (The Brew's Schedule)
// Steps run back to back: each starts when the previous one actually ended
// (docs/api/README.md §5, docs/timer_architecture.md §3). durationSec is the
// plan (or a guide, for steps you end with a tap); `advance` says how the
// timer moves on. Waiting is a "wait" (pour over) or "soak" (espresso) step.
// stepType is one of RECIPE_STEP_TYPES; which types a recipe may use depends
// on its method's kind. The values (water, temperature, pressure, flow) are
// instructions shown on the step's card. "prep" steps (rinse the filter,
// preheat) come before the rest and are done before the timer starts: a
// label and an optional countdown, outside the brew's time.
export const RECIPE_STEP_TYPES = [
  "bloom", "pour", "swirl", "stir", "wait", "press", // filter
  "preinfusion", "soak", "pressure", "flow", // espresso
  "other", "prep", // any
] as const;
export const WATER_STEP_TYPES = ["bloom", "pour"] as const;
export const ESPRESSO_STEP_TYPES = ["preinfusion", "soak", "pressure", "flow", "other", "prep"] as const;
// auto: moves on after durationSec. auto_log: the same, plus a button to log
// when you really did it. tap: waits for a tap (durationSec is a guide).
// first_drop: espresso only; ends when First drop is tapped.
export const STEP_ADVANCE = ["auto", "auto_log", "tap", "first_drop"] as const;
export type StepAdvance = (typeof STEP_ADVANCE)[number];
// How a water step is poured (docs/api/recipes.md §5): where the stream goes
// (center, spiral), in pulses, gently close to the bed (laminar) or fast to
// stir the bed (high_flow).
export const POUR_STYLES = ["center", "spiral", "pulse", "laminar", "high_flow"] as const;
export type PourStyle = (typeof POUR_STYLES)[number];
export const FLOW_UNITS = ["g_s", "ml_s"] as const;
export type FlowUnit = (typeof FLOW_UNITS)[number];

export const recipeSteps = mysqlTable("recipe_steps", {
  id: varchar("id", { length: 36 }).primaryKey(),
  recipeId: varchar("recipe_id", { length: 36 })
    .notNull()
    .references(() => recipes.id, { onDelete: "cascade" }),
  stepOrder: int("step_order").notNull(), // 1, 2, 3...
  stepType: varchar("step_type", { length: 20 }).notNull(), // RECIPE_STEP_TYPES
  label: varchar("label", { length: 255 }), // optional, e.g. 'Second bloom', 'Center pour'
  // Seconds; null only on the last step = "until you finish". 0 = instant.
  durationSec: int("duration_sec"),
  advance: varchar("advance", { length: 20 }).$type<StepAdvance>().default("auto").notNull(),
  // Cumulative scale weight to pour to by the step's end; only for water step
  // types (and optional for 'other' on filter recipes).
  targetWaterGrams: decimal("target_water_grams", { precision: 6, scale: 2, mode: "number" }),
  // The water's temperature as it's poured: bloom at 85, pour at 93.
  targetTempC: decimal("target_temp_c", { precision: 4, scale: 1, mode: "number" }),
  // Filter: what to set the kettle to at this step's start. It can differ from
  // the pour temps (a kettle lags, so you set 92 to pour the next at ~89).
  // Migration 0135.
  kettleSetC: decimal("kettle_set_c", { precision: 4, scale: 1, mode: "number" }),
  // Water steps (bloom, pour): how to pour, and at what rate (g/s).
  pourStyle: varchar("pour_style", { length: 20 }).$type<PourStyle>(),
  pourRateGs: decimal("pour_rate_gs", { precision: 4, scale: 1, mode: "number" }),
  // What to do before and after the step's main line, e.g. "Open switch" /
  // "Pour to 145 g" / "Close switch".
  noteBefore: varchar("note_before", { length: 255 }),
  noteAfter: varchar("note_after", { length: 255 }),
  // Espresso: target pressure (bar) or flow (recipes.flowUnit); an end value
  // makes it a ramp shown as "9 → 6 bar".
  pressureBar: decimal("pressure_bar", { precision: 4, scale: 1, mode: "number" }),
  pressureEndBar: decimal("pressure_end_bar", { precision: 4, scale: 1, mode: "number" }),
  flowRate: decimal("flow_rate", { precision: 4, scale: 1, mode: "number" }),
  flowEndRate: decimal("flow_end_rate", { precision: 4, scale: 1, mode: "number" }),
  // Filter: this step's time follows the batch when the recipe has
  // stepTimeScaling (docs/api/recipes.md §5).
  scalesWithBatch: boolean("scales_with_batch").default(false).notNull(),
});

// 7b. Ingredients (Reusable Preps)
// What goes into a drink besides the coffee: orange-infused cold foam,
// steamed oat milk, vanilla syrup, ice. Instructions are free text for now.
// The API refuses (409) to delete an ingredient that drinks use.
export const INGREDIENT_TYPES = ["milk", "foam", "syrup", "ice", "water", "other"] as const;
export type IngredientType = (typeof INGREDIENT_TYPES)[number];
export const ingredients = mysqlTable(
  "ingredients",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // e.g. "Orange cold foam"
    ingredientType: varchar("ingredient_type", { length: 20 }).$type<IngredientType>().default("other").notNull(),
    instructions: text("instructions"), // how to make it, e.g. infuse overnight
    // Archived ingredients can't be added to drinks; drinks that have them keep
    // them (docs/api/ingredients.md §5b). null = active.
    archivedAt: timestamp("archived_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("ingredients_workspace_name_unique").on(table.workspaceId, table.name),
  })
);

// 7c. Drink Categories (Ordered Groups on the Brew Page)
// Group drinks in the brew picker, after the brew methods: e.g. "Espresso
// milk drinks", "Specialty drinks". For drinks only; brewers are grouped by
// method. The public menu has its own sections (7e). Deleting one leaves its
// drinks uncategorised.
export const drinkCategories = mysqlTable(
  "drink_categories",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    position: int("position").notNull(), // 1, 2, 3...
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("drink_categories_workspace_name_unique").on(table.workspaceId, table.name),
  })
);

// Serving sizes for drinks and brews (fl_oz = US fluid ounces).
export const SERVING_UNITS = ["fl_oz", "ml"] as const;
export type ServingUnit = (typeof SERVING_UNITS)[number];

// 7d. Drinks (What's Served; the Menu Builder Places Them, 7e)
// A drink needs a kind of coffee (METHOD_KINDS), not a particular device: any
// active brewer of that kind can make it, with that brewer's recipes (the
// default, a recipe of the kind, is preselected), finished with ingredients:
// "Oat Latte" (espresso + steamed oat milk), "The Atlas" (pour over + orange
// cold foam).
// A drink can be a variant of another (Vanilla Latte of Latte), like a
// cocktail riff: an independent copy that remembers its parent. Deleting a
// drink moves its variants up to its parent (the API; set null is a backstop).
export const drinks = mysqlTable("drinks", {
  id: varchar("id", { length: 36 }).primaryKey(),
  workspaceId: varchar("workspace_id", { length: 36 })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  description: varchar("description", { length: 500 }),
  kind: varchar("kind", { length: 20 }).$type<MethodKind>().notNull(), // METHOD_KINDS
  categoryId: varchar("category_id", { length: 36 }).references(() => drinkCategories.id, { onDelete: "set null" }),
  parentDrinkId: varchar("parent_drink_id", { length: 36 }).references((): AnyMySqlColumn => drinks.id, {
    onDelete: "set null",
  }),
  // A recipe whose brewer is of this kind (enforced by the API), or null.
  defaultRecipeId: varchar("default_recipe_id", { length: 36 }).references(() => recipes.id, { onDelete: "set null" }),
  // Default size, e.g. 8 fl oz: brewing scales the ingredient amounts (and a
  // filter method's batch) from it. Both or neither (the API); null = no scaling.
  servingSize: decimal("serving_size", { precision: 6, scale: 1, mode: "number" }),
  servingUnit: varchar("serving_unit", { length: 10 }).$type<ServingUnit>(), // SERVING_UNITS
  // How to make it, shown after the brew: "Add the syrup to the cup, pull the
  // shot onto it, steam the milk and pour." Free text.
  instructions: text("instructions"),
  // Archived drinks leave the brew page; past brews and the public menu keep
  // them (docs/api/drinks.md §5c). null = active.
  archivedAt: timestamp("archived_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// A drink's ingredients, in order, with an amount for the drink's default size
// and a note. The unit is free text: "fl oz", "ml" and "g" are built in,
// others ("pump", "tsp") are typed. A value scales with the size; a unit alone
// ("to taste") doesn't.
export const drinkIngredients = mysqlTable("drink_ingredients", {
  id: varchar("id", { length: 36 }).primaryKey(),
  drinkId: varchar("drink_id", { length: 36 })
    .notNull()
    .references(() => drinks.id, { onDelete: "cascade" }),
  // Cascade so workspace deletion works; the API is what refuses deleting a used ingredient.
  ingredientId: varchar("ingredient_id", { length: 36 })
    .notNull()
    .references(() => ingredients.id, { onDelete: "cascade" }),
  position: int("position").notNull(), // 1, 2, 3...
  amountValue: decimal("amount_value", { precision: 8, scale: 2, mode: "number" }), // e.g. 2
  amountUnit: varchar("amount_unit", { length: 20 }), // e.g. "pump"
  note: varchar("note", { length: 255 }), // e.g. "spooned on top"
});

// 7e. Menu Builder (The Public Menu, Arranged by Hand)
// docs/api/menu.md §7b. The menu is its own thing: sections you name and
// order, holding items you place: a drink, a brewer (its plain brew), the
// beans block (the bar's active beans that are switched on for the menu), or
// an other item (menuOtherItems: a pastry, "ask about our decaf").
// Items can rename and describe their source for the menu, carry a price
// and be marked unavailable. Deleting a drink, brewer or other item removes
// its items.
export const MENU_ITEM_TYPES = ["drink", "brewer", "beans", "other"] as const;
export type MenuItemType = (typeof MENU_ITEM_TYPES)[number];
// What the beans block shows guests about each bean, besides the roaster and
// name (docs/api/menu.md §7b). origin = area, country and region; roastLevel =
// the 5-step level and the detailed one; variety = the varieties and species.
export const BEAN_MENU_FIELDS = [
  "flavorProfile", "origin", "producer", "altitude", "variety", "process", "roastLevel", "roastDate", "decaf", "blendType", "roastType",
] as const;
export type BeanMenuField = (typeof BEAN_MENU_FIELDS)[number];
// The beans block, when two beans are the same coffee (same roaster and name,
// e.g. two batches): list each with what differs, or show the freshest once.
export const BEAN_BATCH_MODES = ["each", "once"] as const;
export type BeanBatchMode = (typeof BEAN_BATCH_MODES)[number];

// A drink or brew in several sizes, each with its own price (docs/api/menu.md
// §7b): "12 oz" 4.5. Instead of the item's single price.
export interface MenuSize {
  label: string; // 1-30 chars
  price: number | null; // in workspaces.menuCurrency; null = no price shown
}
export const MAX_MENU_SIZES = 6;
// Logos a menu keeps (workspaces.menuLogoIds, docs/api/menu.md §7b).
export const MAX_MENU_LOGOS = 6;

// Things on the menu that aren't a drink or brewer (docs/api/menu.md §7b
// "Other items"): a pastry, a bag of beans for sale, "ask about our decaf".
// Placed in sections like drinks; each placement has its own price.
export const menuOtherItems = mysqlTable(
  "menu_other_items",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    description: varchar("description", { length: 500 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("menu_other_items_workspace_name_unique").on(table.workspaceId, table.name),
  })
);

export const menuSections = mysqlTable(
  "menu_sections",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    description: varchar("description", { length: 500 }),
    position: int("position").notNull(), // 1, 2, 3...
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("menu_sections_workspace_name_unique").on(table.workspaceId, table.name),
  })
);

export const menuItems = mysqlTable(
  "menu_items",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    sectionId: varchar("section_id", { length: 36 })
      .notNull()
      .references(() => menuSections.id, { onDelete: "cascade" }),
    position: int("position").notNull(), // 1, 2, 3... within the section
    itemType: varchar("item_type", { length: 20 }).$type<MenuItemType>().notNull(), // MENU_ITEM_TYPES
    // Exactly the one matching itemType (the API); none for "beans".
    drinkId: varchar("drink_id", { length: 36 }).references(() => drinks.id, { onDelete: "cascade" }),
    brewerId: varchar("brewer_id", { length: 36 }).references(() => brewers.id, { onDelete: "cascade" }),
    otherItemId: varchar("other_item_id", { length: 36 }).references(() => menuOtherItems.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }), // null = the source's name
    description: varchar("description", { length: 500 }), // null = the source's
    price: decimal("price", { precision: 8, scale: 2, mode: "number" }), // in workspaces.menuCurrency
    available: boolean("available").default(true).notNull(), // false = shown as unavailable
    // The beans block only: which BEAN_MENU_FIELDS guests see; null = all.
    beanFields: jsonValue<BeanMenuField[]>("bean_fields"),
    // The beans block only: BEAN_BATCH_MODES; null = "each".
    beanBatches: varchar("bean_batches", { length: 10 }).$type<BeanBatchMode>(),
    // Drinks and brewers only: show how it's made / the ingredients on the
    // public menu; null = the menu's default (workspaces.menuShow*).
    showMethod: boolean("show_method"),
    showIngredients: boolean("show_ingredients"),
    // Drinks, brewers and other items: sizes with their own prices, in order; null =
    // one size (price). Never both a price and sizes (the API).
    sizes: jsonValue<MenuSize[]>("sizes"),
  },
  (table) => ({
    // A drink, brewer or other item once per section (NULLs don't collide).
    sectionDrinkUnique: unique("menu_items_section_drink_unique").on(table.sectionId, table.drinkId),
    sectionBrewerUnique: unique("menu_items_section_brewer_unique").on(table.sectionId, table.brewerId),
    sectionOtherUnique: unique("menu_items_section_other_unique").on(table.sectionId, table.otherItemId),
  })
);

// 7f. Experiment Templates (A Workspace's Own)
// What to test, one variable at a time (docs/api/experiments.md §6d). The
// built-in ones are code (BUILT_IN_TEMPLATES); these are the workspace's.
// Archived once a run uses it; deleting one leaves its runs (they keep a copy).
export const experimentTemplates = mysqlTable(
  "experiment_templates",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    variable: varchar("variable", { length: 20 }).$type<ExperimentVariable>().notNull(),
    // 2–4 options (optionsError), never naming a recipe or water profile:
    // a run picks those when it starts.
    options: jsonValue<ExperimentOption[]>("options").notNull(),
    notes: varchar("notes", { length: 500 }), // what to keep the same, what to look for
    archivedAt: timestamp("archived_at"), // null = active
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    workspaceNameUnique: unique("experiment_templates_workspace_name_unique").on(table.workspaceId, table.name),
  })
);

// 7g. Experiments (One Run of a Template)
// A person's test on one bean and brewer (docs/api/experiments.md §6d). Its
// brews are brew logs naming it (brewLogs.experimentId). The template's name,
// variable and options are copied (experiment_options), so editing or
// deleting it changes no run.
export const experiments = mysqlTable("experiments", {
  id: varchar("id", { length: 36 }).primaryKey(),
  workspaceId: varchar("workspace_id", { length: 36 })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  // Whose test it is; null once they delete their account (like a brew).
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  templateKey: varchar("template_key", { length: 40 }), // a built-in template's key
  templateId: varchar("template_id", { length: 36 }).references(() => experimentTemplates.id, { onDelete: "set null" }),
  name: varchar("name", { length: 100 }).notNull(),
  variable: varchar("variable", { length: 20 }).$type<ExperimentVariable>().notNull(),
  beanId: varchar("bean_id", { length: 36 }).references(() => beans.id, { onDelete: "set null" }),
  brewerId: varchar("brewer_id", { length: 36 }).references(() => brewers.id, { onDelete: "set null" }),
  recipeId: varchar("recipe_id", { length: 36 }).references(() => recipes.id, { onDelete: "set null" }), // the base recipe
  grinderId: varchar("grinder_id", { length: 36 }).references(() => grinders.id, { onDelete: "set null" }),
  // The baseline: what every cup holds steady; an option overrides only its
  // own field. Recorded so a variation can change one of them later.
  baseTempC: decimal("base_temp_c", { precision: 4, scale: 1, mode: "number" }),
  baseRatio: decimal("base_ratio", { precision: 4, scale: 1, mode: "number" }), // water (espresso: yield) per gram
  baseDoseGrams: decimal("base_dose_grams", { precision: 6, scale: 1, mode: "number" }),
  baseGrindSetting: decimal("base_grind_setting", { precision: 6, scale: 2, mode: "number" }), // on grinderId
  baseWaterProfileId: varchar("base_water_profile_id", { length: 36 }).references(() => waterProfiles.id, { onDelete: "set null" }),
  variationOfId: varchar("variation_of_id", { length: 36 }).references((): AnyMySqlColumn => experiments.id, { onDelete: "set null" }), // the run it varies
  mode: varchar("mode", { length: 20 }).$type<ExperimentMode>().notNull(),
  blind: boolean("blind").default(false).notNull(), // side by side: options hidden until every cup is rated
  status: varchar("status", { length: 20 }).$type<ExperimentStatus>().default("open").notNull(),
  preferredOption: varchar("preferred_option", { length: 1 }), // an option's key; null = no preference (or not concluded)
  note: text("note"), // what was learned, in the person's words
  concludedAt: timestamp("concluded_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 7h. Experiment Options (What Each Arm of a Run Brews)
// Rows, not JSON, so a recipe or water profile named here is a real
// reference (cleared when deleted, rewritten by a restore). Only the
// columns the run's variable uses are set (optionsError).
export const experimentOptions = mysqlTable(
  "experiment_options",
  {
    experimentId: varchar("experiment_id", { length: 36 })
      .notNull()
      .references(() => experiments.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 1 }).notNull(), // OPTION_KEYS
    label: varchar("label", { length: 60 }).notNull(),
    tempC: decimal("temp_c", { precision: 4, scale: 1, mode: "number" }),
    ratio: decimal("ratio", { precision: 4, scale: 1, mode: "number" }),
    grindSteps: int("grind_steps"),
    doseGrams: decimal("dose_grams", { precision: 5, scale: 1, mode: "number" }),
    restDays: int("rest_days"),
    recipeId: varchar("recipe_id", { length: 36 }).references(() => recipes.id, { onDelete: "set null" }),
    waterProfileId: varchar("water_profile_id", { length: 36 }).references(() => waterProfiles.id, { onDelete: "set null" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.experimentId, table.key] }),
  })
);

// 8. Brew Logs (Actual Execution & Tasting Notes)
export const brewLogs = mysqlTable("brew_logs", {
  id: varchar("id", { length: 36 }).primaryKey(),
  workspaceId: varchar("workspace_id", { length: 36 })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  // Null once the brewer deletes their account: the log stays as shared
  // workspace history, shown as a deleted user.
  userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  beanId: varchar("bean_id", { length: 36 })
    .notNull()
    .references(() => beans.id, { onDelete: "cascade" }),
  recipeId: varchar("recipe_id", { length: 36 }).references(() => recipes.id, {
    onDelete: "set null",
  }),
  // The recipe's style when brewed (docs/api/brew-logs.md §6): set from the
  // recipe like brewerId, follows a change of this brew's recipe, and kept
  // when the recipe is later restyled or deleted. Decides a cold brew batch.
  styleId: varchar("style_id", { length: 36 }).references(() => recipeStyles.id, { onDelete: "set null" }),
  // Which grinder actualGrindSetting refers to. Optional. Grinders in use are
  // archived, not deleted, so this normally survives; set null as a backstop.
  grinderId: varchar("grinder_id", { length: 36 }).references(() => grinders.id, {
    onDelete: "set null",
  }),
  // The water used (optional; docs/api/brew-logs.md §6). Profiles in use are
  // archived, not deleted; set null as a backstop.
  waterProfileId: varchar("water_profile_id", { length: 36 }).references(() => waterProfiles.id, {
    onDelete: "set null",
  }),
  // The drink this brew was for (optional; docs/api/brew-logs.md §6). Null for a
  // plain brew of the method.
  drinkId: varchar("drink_id", { length: 36 }).references(() => drinks.id, { onDelete: "set null" }),
  // The size made, if the drink was scaled from its default (docs/api/README.md
  // §6). Both or neither, and only with a drink.
  servingSize: decimal("serving_size", { precision: 6, scale: 1, mode: "number" }),
  servingUnit: varchar("serving_unit", { length: 10 }).$type<ServingUnit>(), // SERVING_UNITS
  // The brewer used: the recipe's, set by the API (docs/api/brew-logs.md §6), and
  // kept if the recipe later changes or is deleted. Brewers in use are
  // archived, not deleted; set null as a backstop.
  brewerId: varchar("brewer_id", { length: 36 }).references(() => brewers.id, {
    onDelete: "set null",
  }),
  timestamp: timestamp("timestamp").defaultNow().notNull(),
  // The logging device's offset from UTC in minutes (-420 = PDT), so the
  // worker knows the brew's local date for roast age (docs/api/brew-logs.md §6).
  // null = unknown (older brews): the worker falls back to BREW_TIMEZONE.
  utcOffsetMinutes: int("utc_offset_minutes"),
  actualDoseGrams: decimal("actual_dose_grams", { precision: 5, scale: 2, mode: "number" }).notNull(),
  // Required unless the log's recipe is an espresso recipe, where it's null.
  actualWaterGrams: decimal("actual_water_grams", { precision: 6, scale: 2, mode: "number" }),
  // Flash chilled: ice in the server (g), as on the recipe. A brew with ice
  // takes no TDS reading (docs/api/brew-logs.md §6); null for espresso.
  actualIceGrams: decimal("actual_ice_grams", { precision: 6, scale: 2, mode: "number" }),
  // What the brew aimed for: the batch the recipe or scale slider set, before
  // any overshoot (docs/api/brew-logs.md §6). A repeat restores these, not the
  // actuals; the AI sees both. No recipe: what a repeat filled in, or the
  // typed amounts. null = older brews.
  // Water and ice are null for espresso.
  targetDoseGrams: decimal("target_dose_grams", { precision: 5, scale: 2, mode: "number" }),
  targetWaterGrams: decimal("target_water_grams", { precision: 6, scale: 2, mode: "number" }),
  targetIceGrams: decimal("target_ice_grams", { precision: 6, scale: 2, mode: "number" }),
  // Measured beverage weight. Optional, except for espresso (the shot
  // weight). Compared against the recipe's expected yield; with tdsPercent it
  // gives extraction yield.
  actualYieldGrams: decimal("actual_yield_grams", { precision: 6, scale: 2, mode: "number" }),
  // What it was weighed in (optional; docs/api/brew-logs.md §6). actualYieldGrams
  // is already net of it. The weight is the one subtracted, kept so re-weighing
  // the vessel doesn't change this brew. Both or neither.
  vesselId: varchar("vessel_id", { length: 36 }).references(() => vessels.id, { onDelete: "set null" }),
  vesselWeightGrams: decimal("vessel_weight_grams", { precision: 6, scale: 2, mode: "number" }),
  // Refractometer reading, %. With the yield (or the water, for immersion) and
  // the dose it gives extraction yield, which is worked out, not stored
  // (docs/api/brew-logs.md §6).
  tdsPercent: decimal("tds_percent", { precision: 4, scale: 2, mode: "number" }),
  actualTempC: decimal("actual_temp_c", { precision: 4, scale: 1, mode: "number" }),
  // How far this brew moved the recipe's step temps; null = as written
  // (docs/api/brew-logs.md §6).
  stepTempShiftC: decimal("step_temp_shift_c", { precision: 4, scale: 1, mode: "number" }),
  // The recipe as it was when the brew was logged (or its recipeId last set),
  // for the AI; null = no recipe, or logged before copies (read the live one).
  // Not returned by the API (docs/api/brew-logs.md §6, "Recipe copy").
  recipeCopy: jsonValue<RecipeCopy>("recipe_copy"),
  actualGrindSetting: decimal("actual_grind_setting", { precision: 6, scale: 2, mode: "number" }), // the dial number, like settingMin
  // Grinder speed, only for a variable-speed grinder (docs/api/brew-logs.md §6).
  grindRpm: int("grind_rpm"),
  // Grinder retention (docs/api/brew-logs.md §6): the beans weighed before
  // grinding and the grounds that came out. actualDoseGrams stays the dose
  // that went into the brew; retention (in − out) is worked out, not stored.
  beanWeightInGrams: decimal("bean_weight_in_grams", { precision: 5, scale: 2, mode: "number" }),
  groundWeightOutGrams: decimal("ground_weight_out_grams", { precision: 5, scale: 2, mode: "number" }),
  actualTimeSec: int("actual_time_sec").notNull(),
  // Cold styles (docs/api/brew-logs.md §6): a long brew (cold brew, Kyoto
  // drip) is saved when it starts, steeping = true, and finished later
  // (steeping false, with its time, yield and rating). steepTemp is where it
  // steeped; the dilution is what it was served with (1 : dilutionRatio).
  steeping: boolean("steeping").default(false).notNull(),
  steepTemp: varchar("steep_temp", { length: 10 }).$type<SteepTemp>(), // STEEP_TEMPS
  dilutionRatio: decimal("dilution_ratio", { precision: 3, scale: 1, mode: "number" }),
  dilutedWith: varchar("diluted_with", { length: 10 }).$type<DilutionWith>(), // DILUTION_WITH
  // A long cold brew batch diluted in the jar (docs/api/brew-servings.md
  // §6c): water added to the whole batch, in grams. Null = kept as
  // concentrate (dilution then happens in each glass).
  jarWaterGrams: decimal("jar_water_grams", { precision: 6, scale: 1, mode: "number" }),
  // The window this brew aimed for, set when it starts (the recipe's, or
  // changed for this brew; docs/api/brew-logs.md §6). Each pair is both or
  // neither: a long style's steep in hours (the ready reminder comes at its
  // min), rapid cold's finish in seconds (the timer's target).
  steepMinHours: decimal("steep_min_hours", { precision: 4, scale: 1, mode: "number" }),
  steepMaxHours: decimal("steep_max_hours", { precision: 4, scale: 1, mode: "number" }),
  expectedFinishMinSec: int("expected_finish_min_sec"),
  expectedFinishMaxSec: int("expected_finish_max_sec"),
  // The coffee tasted on its own (for a milk drink, only if tasted straight).
  rating: decimal("rating", { precision: 2, scale: 1, mode: "number" }), // 0.5-5 in 0.5 steps
  tastingNotes: text("tasting_notes"),
  // The finished drink, for brews of a drink with ingredients (docs/api/README.md
  // §6). Milk and syrup change the taste, so the AI weighs these apart.
  drinkRating: decimal("drink_rating", { precision: 2, scale: 1, mode: "number" }), // 0.5-5 in 0.5 steps
  drinkTastingNotes: text("drink_tasting_notes"),
  // A long cold brew batch marked empty (docs/api/brew-servings.md §6c): no
  // more servings are taken from it. Null = still in stock (or not a batch).
  batchFinishedAt: timestamp("batch_finished_at"),
  // The Suggest parameters result and route whose values this brew used
  // (Use these values; docs/api/brew-logs.md §6), so its rating tells how
  // that route went. Route is the index in the suggestion's routes. Null:
  // none used, or the suggestion is gone.
  suggestionId: varchar("suggestion_id", { length: 36 }).references(() => parameterSuggestions.id, { onDelete: "set null" }),
  suggestionRoute: int("suggestion_route"),
  // Who drank it (backlog 67, docs/api/brew-logs.md §6, "Who it's for"):
  // whoever logged it unless forMe is off, plus the named guests in
  // brew_log_guests and this many unnamed ones. Volume and caffeine split
  // equally among them; a brew is always for someone.
  forMe: boolean("for_me").default(true).notNull(),
  unnamedGuests: int("unnamed_guests").default(0).notNull(), // 0-50
  // The experiment it was brewed for and the option it brewed (both or
  // neither; docs/api/experiments.md §6d). Deleting the experiment clears both.
  experimentId: varchar("experiment_id", { length: 36 }).references(() => experiments.id, { onDelete: "set null" }),
  experimentOption: varchar("experiment_option", { length: 1 }),
  // An experiment's cups are kept apart from normal brews (Insights, recaps'
  // brew counts, the AI's history) unless this is ticked; recaps count them
  // separately either way. Ignored without experimentId (§6d).
  experimentCountsAsBrew: boolean("experiment_counts_as_brew").default(false).notNull(),
  // Taste attributes, 1–5 each, null = not scored (TASTE_ATTRIBUTES).
  sweetness: int("sweetness"),
  acidity: int("acidity"),
  body: int("body"),
  bitterness: int("bitterness"),
  clarity: int("clarity"),
});

// 8b. Brew Log Marks (Tapped Events During a Brew)
// When things actually happened, recorded by the timer (docs/api/brew-logs.md §6):
// the first drop (espresso), the real end of steps that wait for a tap or
// have a "log it" button (step_end, with that step's stepOrder), and a step
// held on the timer (step_hold / step_resume pairs, with its stepOrder).
export const MARK_KINDS = ["first_drop", "step_end", "step_hold", "step_resume"] as const;
export type MarkKind = (typeof MARK_KINDS)[number];
export const brewLogMarks = mysqlTable("brew_log_marks", {
  id: varchar("id", { length: 36 }).primaryKey(),
  brewLogId: varchar("brew_log_id", { length: 36 })
    .notNull()
    .references(() => brewLogs.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 30 }).$type<MarkKind>().notNull(),
  stepOrder: int("step_order"), // all but first_drop
  atSec: decimal("at_sec", { precision: 6, scale: 1, mode: "number" }).notNull(), // seconds from the start, 0.1 s
});

// 8c. Brew Log Tools (The Prep Tools a Brew Used)
// Replaced as a whole when a log is edited (docs/api/brew-logs.md §6). Tools
// in use are archived, not deleted; cascade is a backstop.
export const brewLogTools = mysqlTable(
  "brew_log_tools",
  {
    brewLogId: varchar("brew_log_id", { length: 36 })
      .notNull()
      .references(() => brewLogs.id, { onDelete: "cascade" }),
    toolId: varchar("tool_id", { length: 36 })
      .notNull()
      .references(() => prepTools.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.brewLogId, table.toolId] }),
  })
);

// 8d. Brew Log Problems (What Went Wrong in a Brew)
// Replaced as a whole when a log is edited (docs/api/brew-logs.md §6).
// Deleting a problem unlinks it from brews (cascade); archiving keeps it.
export const brewLogProblems = mysqlTable(
  "brew_log_problems",
  {
    brewLogId: varchar("brew_log_id", { length: 36 })
      .notNull()
      .references(() => brewLogs.id, { onDelete: "cascade" }),
    problemId: varchar("problem_id", { length: 36 })
      .notNull()
      .references(() => brewProblems.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.brewLogId, table.problemId] }),
  })
);

// 8i. Brew Log Guests (The Named Guests a Brew Was For)
// Replaced as a whole when a log is edited (docs/api/brew-logs.md §6).
// Deleting a guest turns it into one of the brew's unnamed guests (the route
// does that before the cascade); archiving keeps it.
export const brewLogGuests = mysqlTable(
  "brew_log_guests",
  {
    brewLogId: varchar("brew_log_id", { length: 36 })
      .notNull()
      .references(() => brewLogs.id, { onDelete: "cascade" }),
    guestId: varchar("guest_id", { length: 36 })
      .notNull()
      .references(() => guests.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.brewLogId, table.guestId] }),
  })
);

// 8e. Brew Log Flavors (Picks on the Flavor Wheel)
// The coffee's flavors, picked on the wheel (docs/api/brew-logs.md §6): keys
// from the workspace's lexicon (flavor_lexicons, else the built-in FLAVORS in
// @barista/shared/flavors), any ring. label is the flavor's label when
// picked, shown once the lexicon no longer has the key; place the rings above
// it then ("Fruity › Berry", flavorPlace), for the AI once the lexicon no
// longer has it (null on the inner ring and for picks from before migration
// 0086). Replaced as a whole when a log is edited; free-text tastingNotes stay
// alongside.
export const brewLogFlavors = mysqlTable(
  "brew_log_flavors",
  {
    brewLogId: varchar("brew_log_id", { length: 36 })
      .notNull()
      .references(() => brewLogs.id, { onDelete: "cascade" }),
    flavorKey: varchar("flavor_key", { length: 64 }).notNull(),
    label: varchar("label", { length: 60 }).notNull(),
    place: varchar("place", { length: 130 }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.brewLogId, table.flavorKey] }),
  })
);

// 8g. Brew Servings (Glasses Taken From a Cold Brew Batch)
// A finished long cold brew (LONG_STYLES) is stock; each glass is logged
// here (docs/api/brew-servings.md §6c): the concentrate taken and what it
// was diluted with (the ratio is worked out), and how it tasted. Insights
// counts a batch's servings instead of the batch once it has any.
export const brewServings = mysqlTable(
  "brew_servings",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    brewLogId: varchar("brew_log_id", { length: 36 })
      .notNull()
      .references(() => brewLogs.id, { onDelete: "cascade" }),
    // Who logged it; null once they delete their account, as on brew logs.
    userId: varchar("user_id", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
    timestamp: timestamp("timestamp").defaultNow().notNull(),
    utcOffsetMinutes: int("utc_offset_minutes"), // the logging device's, as on brew logs
    concentrateGrams: decimal("concentrate_grams", { precision: 6, scale: 1, mode: "number" }).notNull(),
    diluentGrams: decimal("diluent_grams", { precision: 6, scale: 1, mode: "number" }), // null or 0 = neat
    dilutedWith: varchar("diluted_with", { length: 10 }).$type<DilutionWith>(), // DILUTION_WITH
    rating: decimal("rating", { precision: 2, scale: 1, mode: "number" }), // 0.5-5 in 0.5 steps
    tastingNotes: text("tasting_notes"),
    // Who drank it (docs/api/brew-servings.md §6c, backlog 67): the one who
    // logged it, or a guest, named (guestId) or not. A deleted guest leaves
    // an unnamed one. A batch's servings decide how it splits.
    forGuest: boolean("for_guest").default(false).notNull(),
    guestId: varchar("guest_id", { length: 36 }).references(() => guests.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("brew_servings_log_idx").on(t.brewLogId, t.timestamp)]
);

// 8h. Brew Serving Flavors: a serving's picks on the wheel, as brew_log_flavors.
export const brewServingFlavors = mysqlTable(
  "brew_serving_flavors",
  {
    servingId: varchar("serving_id", { length: 36 })
      .notNull()
      .references(() => brewServings.id, { onDelete: "cascade" }),
    flavorKey: varchar("flavor_key", { length: 64 }).notNull(),
    label: varchar("label", { length: 60 }).notNull(),
    place: varchar("place", { length: 130 }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.servingId, table.flavorKey] }),
  })
);

// 8f. Flavor Lexicons (A Workspace's Own Flavor Wheel)
// Replaces the built-in wheel for one workspace (docs/api/flavor-lexicon.md
// §2c); no row = the built-in one. flavors as checked by parseLexicon
// (@barista/shared/flavors), in wheel order. Backups carry it in the file's
// workspace block, not as a table.
export const flavorLexicons = mysqlTable("flavor_lexicons", {
  workspaceId: varchar("workspace_id", { length: 36 })
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(),
  flavors: jsonValue<LexiconFlavor[]>("flavors").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// A workspace's own AI (docs/api/workspaces.md §2d). No row: the server's.
// Apart from workspaces, whose rows and settings go to members and backups.
export const workspaceAiConfigs = mysqlTable("workspace_ai_configs", {
  workspaceId: varchar("workspace_id", { length: 36 })
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  provider: varchar("provider", { length: 20 }).$type<AiProvider>().notNull(),
  apiKeyEncrypted: text("api_key_encrypted").notNull(),
  apiKeyLast4: varchar("api_key_last4", { length: 4 }).notNull(),
  model: varchar("model", { length: 100 }).notNull(),
  visionModel: varchar("vision_model", { length: 100 }),
  webModel: varchar("web_model", { length: 100 }),
  // Per-feature model, key and provider (§2d "Per feature"); null = none.
  overrides: jsonValue<AiOverrides>("overrides"),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// AI chat (docs/api/chat.md §12): a person's own, in a workspace. Not in
// workspace backups (NOT_BACKED_UP in backend/src/backup.ts).
export const CHAT_ROLES = ["user", "assistant"] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];
export const CHAT_STATUSES = ["pending", "done", "failed"] as const;
export type ChatStatus = (typeof CHAT_STATUSES)[number];
export const CHAT_SUMMARY_STATUSES = ["pending", "failed"] as const;
export type ChatSummaryStatus = (typeof CHAT_SUMMARY_STATUSES)[number];
export const CHAT_ATTACHMENT_KINDS = ["brew", "bean", "recipe", "chart", "period"] as const;
export type ChatAttachmentKind = (typeof CHAT_ATTACHMENT_KINDS)[number];
// An Insights chart as it was when attached (docs/api/chat.md §12): its
// numbers, worked out in the browser, so kept as they are. `cut`: rows left
// out past CHART_ROWS_MAX.
export const CHART_ROWS_MAX = 200;
export const CHART_COLUMNS_MAX = 20;
export interface ChatChartSnapshot {
  tab: string; // the Insights tab it's on
  title: string;
  note: string | null;
  filters: string; // what the numbers cover, e.g. "Last 30 days · Only mine"
  head: string[];
  rows: Array<Array<string | number>>;
  cut: number;
}
// Brews, beans and recipes are references, not copies: each reply reads the
// item afresh. A chart carries its snapshot; a period its filters, run again
// for each reply (chatPeriod.ts). label: what it was called when attached, to
// show once it's gone.
export interface ChatAttachment {
  kind: ChatAttachmentKind;
  id: string;
  chart?: ChatChartSnapshot; // kind "chart" only
  period?: ChatPeriodSpec; // kind "period" only
  label: string;
}

// A change a chat reply proposes (docs/api/chat.md §12, "Proposals"), shown
// as a card. Opening one fills in the brew page or the recipe form; nothing is
// saved until the person saves there. Ids name what was attached when it was
// proposed (it may be gone since); labels are what they were called then.
export const CHAT_PROPOSAL_KINDS = ["brew", "recipeChange", "newRecipe"] as const;
export type ChatProposalKind = (typeof CHAT_PROPOSAL_KINDS)[number];
export const CHAT_PROPOSAL_STATES = ["open", "dismissed"] as const;
export type ChatProposalState = (typeof CHAT_PROPOSAL_STATES)[number];
export const CHAT_PROPOSALS_MAX = 3; // on one reply
export interface ChatProposalStep {
  stepType: RecipeStepType;
  label: string | null;
  durationSec: number | null;
  targetWaterGrams: number | null;
  targetTempC: number | null;
  pressureBar: number | null;
  flowRate: number | null;
  // Absent = the matching old step's, matched in order by type
  // (docs/api/chat.md §12); null clears it. Proposals from before lack them.
  kettleSetC?: number | null;
  pourStyle?: PourStyle | null;
  pourRateGs?: number | null;
  noteBefore?: string | null;
  noteAfter?: string | null;
}
// A recipe's values as proposed: only what the AI set.
export interface ChatProposalRecipe {
  name?: string;
  targetDoseGrams?: number;
  targetWaterGrams?: number | null;
  targetIceGrams?: number | null;
  expectedYieldGrams?: number | null;
  targetTempC?: number | null;
  expectedFinishMinSec?: number | null;
  expectedFinishMaxSec?: number | null;
  steps?: ChatProposalStep[];
}
interface ChatProposalBase {
  title: string;
  why: string;
  state: ChatProposalState;
}
export interface ChatBrewProposal extends ChatProposalBase {
  kind: "brew";
  beanId: string | null;
  beanLabel: string | null;
  recipeId: string | null;
  recipeLabel: string | null;
  grinderId: string | null; // what grindSetting is on; null = no grind
  grinderLabel: string | null;
  grindSetting: number | null;
  tempC: number | null;
  ratio: number | null; // (water + ice) / dose, or shot weight / dose
}
export interface ChatRecipeChangeProposal extends ChatProposalBase {
  kind: "recipeChange";
  recipeId: string;
  recipeLabel: string;
  changes: ChatProposalRecipe;
  warnings?: string[]; // step checks it fails (@barista/shared/recipeChecks); none = absent
  experiment?: true; // a step-level experiment, expert opinion only (chat.md §12); absent = not one
}
export interface ChatNewRecipeProposal extends ChatProposalBase {
  kind: "newRecipe";
  brewerId: string | null; // the brewer of what it's based on; null = the person picks
  brewerLabel: string | null;
  recipe: ChatProposalRecipe & { name: string; targetDoseGrams: number };
  warnings?: string[]; // step checks it fails (@barista/shared/recipeChecks); none = absent
  experiment?: true; // a step-level experiment, expert opinion only (chat.md §12); absent = not one
}
export type ChatProposal = ChatBrewProposal | ChatRecipeChangeProposal | ChatNewRecipeProposal;

export const aiChats = mysqlTable(
  "ai_chats",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 120 }).notNull(),
    // Summarize and continue (docs/api/chat.md §12, "Long chats"): the AI's
    // summary of the messages up to summaryThrough (a position), sent ahead
    // of the ones after it. summaryStatus: pending while one is written,
    // failed if the last try did; null otherwise. summaryRequestedAt: when
    // the pending one was asked for; one pending past 10 minutes (the worker
    // died) is marked failed, as a stuck reply is.
    summary: mediumtext("summary"),
    summaryThrough: int("summary_through"),
    summaryStatus: varchar("summary_status", { length: 10 }).$type<ChatSummaryStatus>(),
    summaryRequestedAt: timestamp("summary_requested_at"),
    // Pinned to the top of the list (docs/api/chat.md §12); safe from the age
    // limit, and deleted for size only after every unpinned chat. null = not.
    pinnedAt: timestamp("pinned_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("ai_chats_owner_idx").on(t.workspaceId, t.userId, t.updatedAt)],
);

export const aiChatMessages = mysqlTable(
  "ai_chat_messages",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    chatId: varchar("chat_id", { length: 36 })
      .notNull()
      .references(() => aiChats.id, { onDelete: "cascade" }),
    position: int("position").notNull(), // 1, 2, … within the chat
    role: varchar("role", { length: 10 }).$type<ChatRole>().notNull(), // CHAT_ROLES
    content: mediumtext("content").notNull(),
    attachments: jsonValue<ChatAttachment[]>("attachments"), // null = none
    proposals: jsonValue<ChatProposal[]>("proposals"), // a reply's; null = none
    status: varchar("status", { length: 10 }).$type<ChatStatus>().notNull(), // CHAT_STATUSES
    error: varchar("error", { length: 200 }), // failed: why
    model: varchar("model", { length: 100 }), // a finished reply's
    promptTokens: int("prompt_tokens"),
    completionTokens: int("completion_tokens"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [unique("ai_chat_messages_position").on(t.chatId, t.position)],
);

// A photo in a chat, as a file under PHOTO_DIR/chats/<workspaceId>/.
// messageId: null until it's sent. Not in workspace backups, like the chat.
export const aiChatPhotos = mysqlTable("ai_chat_photos", {
  id: varchar("id", { length: 36 }).primaryKey(),
  workspaceId: varchar("workspace_id", { length: 36 })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  userId: varchar("user_id", { length: 36 })
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  messageId: varchar("message_id", { length: 36 }).references(() => aiChatMessages.id, { onDelete: "cascade" }),
  width: int("width").notNull(),
  height: int("height").notNull(),
  sizeBytes: int("size_bytes").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 9. LLM Analyses (AI Parameter Suggestions)
// AI request snapshots (docs/api/analysis.md §8c). The worker marks them after redaction.
export interface AiRequest {
  sections: string[];
  system: string;
  input: Record<string, unknown>;
}

export const AI_REQUEST_REDACTION_VERSION = 1;
export type SavedAiRequest = AiRequest & { redactionVersion?: typeof AI_REQUEST_REDACTION_VERSION };

export const llmAnalyses = mysqlTable("llm_analyses", {
  id: varchar("id", { length: 36 }).primaryKey(),
  brewLogId: varchar("brew_log_id", { length: 36 })
    .notNull()
    .references(() => brewLogs.id, { onDelete: "cascade" }),
  reasoning: text("reasoning").notNull(),
  suggestedGrindDelta: varchar("suggested_grind_delta", { length: 50 }).notNull(), // 'much_finer' | 'finer' | 'no_change' | 'coarser' | 'much_coarser'
  suggestedTempDelta: decimal("suggested_temp_delta", { precision: 3, scale: 1, mode: "number" }).notNull(),
  // One concrete instruction for the next brew, how sure the model is, and an
  // RPM change for variable-speed grinders (docs/api/llm-contract.md §9).
  // Null on analyses made before they existed.
  nextStep: varchar("next_step", { length: 200 }),
  confidence: varchar("confidence", { length: 10 }).$type<AnalysisConfidence>(), // ANALYSIS_CONFIDENCE
  suggestedRpmDelta: int("suggested_rpm_delta"),
  // Espresso only (docs/api/llm-contract.md §9): change the dose and the shot
  // weight, in grams; null for other brews and older analyses.
  suggestedDoseDelta: decimal("suggested_dose_delta", { precision: 3, scale: 1, mode: "number" }),
  suggestedYieldDelta: decimal("suggested_yield_delta", { precision: 4, scale: 1, mode: "number" }),
  // What made it: the model and the prompt version (worker/src/prompt.ts).
  model: varchar("model", { length: 100 }),
  promptVersion: varchar("prompt_version", { length: 30 }),
  // Was it useful? Set by the brew's people (docs/api/analysis.md §8).
  helpful: boolean("helpful"),
  ratedAt: timestamp("rated_at"),
  // Who gave the 👍/👎 and why (docs/api/analysis.md §8, migration 0125),
  // for learned preferences (docs/api/llm-contract.md §9g).
  feedbackBy: varchar("feedback_by", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  feedbackReason: varchar("feedback_reason", { length: 300 }),
  // Made by auto-analyze (docs/api/analysis.md §8), not asked for: these
  // count toward the workspace's daily cap.
  auto: boolean("auto").notNull().default(false),
  request: jsonValue<SavedAiRequest>("request"), // null on analyses made before it was saved
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const ANALYSIS_CONFIDENCE = ["low", "medium", "high"] as const;
export type AnalysisConfidence = (typeof ANALYSIS_CONFIDENCE)[number];

// "Suggest parameters" (docs/api/analysis.md §8b): starting values for a brew
// about to be made, asked for on the brew page. The AI gets the bean, recipe,
// grinder and brewer chosen, and up to maxBrews earlier brews from source,
// each with its latest analysis. Pending until the worker fills in the
// result, or failed with why. The bean gives the workspace.
export const parameterSuggestions = mysqlTable("parameter_suggestions", {
  id: varchar("id", { length: 36 }).primaryKey(),
  beanId: varchar("bean_id", { length: 36 })
    .notNull()
    .references(() => beans.id, { onDelete: "cascade" }),
  recipeId: varchar("recipe_id", { length: 36 }).references(() => recipes.id, { onDelete: "set null" }),
  brewerId: varchar("brewer_id", { length: 36 }).references(() => brewers.id, { onDelete: "set null" }),
  grinderId: varchar("grinder_id", { length: 36 }).references(() => grinders.id, { onDelete: "set null" }),
  source: varchar("source", { length: 20 }).$type<SuggestSource>().notNull(), // SUGGEST_SOURCES
  maxBrews: int("max_brews").notNull(),
  // Who asked: their own AI prompt is used (docs/api/auth.md §1c); null once
  // their account is deleted. note: a one-off note sent with it.
  requestedBy: varchar("requested_by", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  note: varchar("note", { length: 500 }),
  alternativesAsked: jsonValue<AlternativeKind[]>("alternatives_asked"), // null or [] = none
  // Only the asker's own earlier brews (Only mine, on by default); false:
  // everyone's in the workspace, as before migration 0140.
  onlyMine: boolean("only_mine").notNull().default(false),
  brewCount: int("brew_count"), // how many earlier brews were sent
  matches: jsonValue<Partial<Record<SuggestMatch, number>>>("matches"), // auto (best match): how many brews from each tier; null otherwise
  // The batch as planned when asked: the barista's to choose, so the AI
  // keeps it and suggests a ratio (filter: hot water and ice; espresso: the
  // shot weight). Null when not set.
  batchDoseGrams: decimal("batch_dose_grams", { precision: 5, scale: 1, mode: "number" }),
  batchWaterGrams: decimal("batch_water_grams", { precision: 6, scale: 1, mode: "number" }),
  batchIceGrams: decimal("batch_ice_grams", { precision: 6, scale: 1, mode: "number" }),
  batchYieldGrams: decimal("batch_yield_grams", { precision: 6, scale: 1, mode: "number" }),
  status: varchar("status", { length: 10 }).$type<SuggestionStatus>().notNull().default("pending"), // SUGGESTION_STATUSES
  error: varchar("error", { length: 200 }), // failed: why
  // The result: values for the brew, on the chosen grinder; null where they
  // don't apply (speed on a fixed-speed grinder) or the AI couldn't say (no
  // brew or starting point on that grinder). ratio null: keep the batch's.
  recap: text("recap"), // the look back at the coffee's history; null before it (prompt 2026-11-…)
  reasoning: text("reasoning"),
  nextStep: varchar("next_step", { length: 200 }),
  confidence: varchar("confidence", { length: 10 }).$type<AnalysisConfidence>(), // ANALYSIS_CONFIDENCE
  grindSetting: decimal("grind_setting", { precision: 6, scale: 2, mode: "number" }),
  grindRpm: int("grind_rpm"),
  tempC: decimal("temp_c", { precision: 4, scale: 1, mode: "number" }),
  // Filter: (water + ice) / dose; espresso: shot weight / dose.
  ratio: decimal("ratio", { precision: 5, scale: 2, mode: "number" }),
  // The ways to brew it, the first matching the values above; null on
  // suggestions from before routes (their values are the only route).
  routes: jsonValue<SuggestedRoute[]>("routes"),
  // What else to try, of the kinds asked: at most one of each; [] = none.
  alternatives: jsonValue<SuggestedAlternative[]>("alternatives"),
  // Likes and dislikes from the person who asked; null = none given.
  feedback: jsonValue<SuggestionFeedback>("feedback"),
  feedbackAt: timestamp("feedback_at"), // when feedback last changed
  model: varchar("model", { length: 100 }),
  promptVersion: varchar("prompt_version", { length: 30 }),
  request: jsonValue<SavedAiRequest>("request"), // what was sent; null until done
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
});
export const SUGGESTION_STATUSES = ["pending", "done", "failed"] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

// Where a brew's analysis stands while it isn't saved yet
// (docs/api/analysis.md §8): when an automatic one is due, or why the last
// one failed or was skipped. Queue state, so not backed up. No row: nothing
// pending, nothing failed.
export const analysisRequests = mysqlTable("analysis_requests", {
  brewLogId: varchar("brew_log_id", { length: 36 })
    .primaryKey()
    .references(() => brewLogs.id, { onDelete: "cascade" }),
  dueAt: timestamp("due_at"), // an automatic analysis waiting until then
  error: varchar("error", { length: 200 }), // shown with "Try again"
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Inferred row types for API payloads
export type User = typeof users.$inferSelect;
export type NotificationChannel = typeof notificationChannels.$inferSelect;
export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Workspace = typeof workspaces.$inferSelect;
export type NewWorkspace = typeof workspaces.$inferInsert;
export type WorkspaceMember = typeof workspaceMembers.$inferSelect;
export type NewWorkspaceMember = typeof workspaceMembers.$inferInsert;
export type Bean = typeof beans.$inferSelect;
export type NewBean = typeof beans.$inferInsert;
export type Brewer = typeof brewers.$inferSelect;
export type NewBrewer = typeof brewers.$inferInsert;
export type BeanFreeze = typeof beanFreezes.$inferSelect;
export type BeanPhoto = typeof beanPhotos.$inferSelect;
export type NewBeanFreeze = typeof beanFreezes.$inferInsert;
export type Grinder = typeof grinders.$inferSelect;
export type NewGrinder = typeof grinders.$inferInsert;
export type WaterProfile = typeof waterProfiles.$inferSelect;
export type PrepTool = typeof prepTools.$inferSelect;
export type BrewProblem = typeof brewProblems.$inferSelect;
export type Note = typeof notes.$inferSelect;
export type RecipeGrindSetting = typeof recipeGrindSettings.$inferSelect;
export type RecipeStepType = (typeof RECIPE_STEP_TYPES)[number];
export type Recipe = typeof recipes.$inferSelect;
export type NewRecipe = typeof recipes.$inferInsert;
export type RecipeStep = typeof recipeSteps.$inferSelect;
export type NewRecipeStep = typeof recipeSteps.$inferInsert;
export type BrewLog = typeof brewLogs.$inferSelect;
export type Ingredient = typeof ingredients.$inferSelect;
export type Drink = typeof drinks.$inferSelect;
export type DrinkCategory = typeof drinkCategories.$inferSelect;
export type MenuSectionRow = typeof menuSections.$inferSelect;
export type MenuItemRow = typeof menuItems.$inferSelect;
export type MenuOtherItemRow = typeof menuOtherItems.$inferSelect;
export type BrewLogMark = typeof brewLogMarks.$inferSelect;
export type BrewServing = typeof brewServings.$inferSelect;
export type NewBrewLog = typeof brewLogs.$inferInsert;
export type LlmAnalysis = typeof llmAnalyses.$inferSelect;
export type NewLlmAnalysis = typeof llmAnalyses.$inferInsert;
export type ParameterSuggestion = typeof parameterSuggestions.$inferSelect;
// Recaps (docs/api/recaps.md §11c): one row per person, workspace, period
// and scope, made when a recap is sent or (phase 4) summarised; the figures
// themselves are worked out live. Personal and rewritable, so not backed
// up, like chats.
export const RECAP_SCOPES = ["mine", "all"] as const;
export type RecapScope = (typeof RECAP_SCOPES)[number];
export const RECAP_SUMMARY_STATUSES = ["none", "pending", "done", "failed"] as const;
export type RecapSummaryStatus = (typeof RECAP_SUMMARY_STATUSES)[number];

export const recaps = mysqlTable(
  "recaps",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 16 }).$type<RecapKindName>().notNull(), // weekly | monthly | yearly | yearInCoffee
    periodStart: date("period_start", { mode: "string" }).notNull(), // YYYY-MM-DD
    scope: varchar("scope", { length: 4 }).$type<RecapScope>().notNull(),
    status: varchar("status", { length: 10 }).$type<RecapSummaryStatus>().notNull().default("none"), // the AI summary
    summary: text("summary"),
    highlights: jsonValue<string[]>("highlights"), // the summary's short points
    // Your Year in Coffee's figures, frozen on 7 December (recaps.md §11c): kind yearInCoffee only.
    figures: jsonValue<FrozenYear>("figures"),
    error: text("error"),
    model: varchar("model", { length: 120 }),
    promptVersion: varchar("prompt_version", { length: 40 }),
    promptTokens: int("prompt_tokens"),
    completionTokens: int("completion_tokens"),
    notifiedAt: timestamp("notified_at"), // the notification went (or is going) out
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [unique("recaps_period_uq").on(t.workspaceId, t.userId, t.kind, t.periodStart, t.scope)],
);
export type RecapRow = typeof recaps.$inferSelect;
// yearInCoffee: Your Year in Coffee's frozen copy (periodStart 1 January), not a recap kind of the routes.
export const RECAP_ROW_KINDS = ["weekly", "monthly", "yearly", "yearInCoffee"] as const;
type RecapKindName = (typeof RECAP_ROW_KINDS)[number];

export type AiChat = typeof aiChats.$inferSelect;
export type AiChatMessage = typeof aiChatMessages.$inferSelect;
