# Database Schema Specification (Drizzle ORM + MariaDB)

All core entities belong to a `workspace` (similar to Bar Assistant's "bars"). Users can belong to multiple workspaces via `workspace_members`. 

Implement the following schema in `/shared/src/schema.ts` (the
`@barista/shared` workspace, imported by both backend and worker as
`@barista/shared/schema`). The fixed lists for brewers, grinders and recipe
styles are in `/shared/src/equipment.ts`, which `schema.ts` re-exports. A
grinder's dial styles are in `/shared/src/grindDial.ts`, and `jsonValue` is in
`/shared/src/jsonColumn.ts`. Migrations are generated and owned by the backend
(`backend/drizzle/`, `npm run db:generate` / `db:migrate` in `/backend`).

```typescript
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
  unique,
  date,
  type AnyMySqlColumn,
} from "drizzle-orm/mysql-core";

// Settings and preferences (stored as JSON; jsonValue is defined here, above
// the tables that use it). Storage units never change: grams, °C, metres.
export const VOLUME_UNITS = ["fl_oz", "ml"] as const;
export const ALTITUDE_UNITS = ["m", "ft"] as const;
export const TEMPERATURE_UNITS = ["c", "f"] as const;
export const THEMES = ["system", "light", "dark"] as const;
export const REPEAT_KEEPS = ["bean", "recipe", "size", "doseWater", "temp", "grinder", "grind", "waterProfile", "dilution", "window", "grinderWeights", "vessel", "notes"] as const; // what a repeat copies
export interface UserPreferences {
  volumeUnit: (typeof VOLUME_UNITS)[number];
  showBothVolumes: boolean;
  altitudeUnit: (typeof ALTITUDE_UNITS)[number];
  temperatureUnit: (typeof TEMPERATURE_UNITS)[number];
  theme: (typeof THEMES)[number]; // system = follow the device
  rateReminders: boolean; // rate-later reminders (docs/api/notifications.md §1b)
  rateReminderMinutes: number; // 5–240
  rateLaterDefault: boolean; // the log form's Rate later box starts ticked
  startDelays: Partial<Record<MethodKind, 0 | 3 | 5>>; // timed brew countdown per method, default {} = none (docs/api/auth.md §1)
  repeatKeeps: (typeof REPEAT_KEEPS)[number][]; // default: bean … window
  repeatButtonsBy: (typeof REPEAT_BUTTON_GROUPS)[number]; // made | brewer | recipe | coffee; default made
}
export const DEFAULT_PREFERENCES: UserPreferences = { volumeUnit: "fl_oz", showBothVolumes: false, altitudeUnit: "m", temperatureUnit: "c", theme: "system", rateReminders: true, rateReminderMinutes: 15, rateLaterDefault: false, startDelays: {}, repeatKeeps: ["bean", "recipe", "size", "doseWater", "temp", "grinder", "grind", "waterProfile", "dilution", "window"], repeatButtonsBy: "made" };
export const ROAST_SCALES = ["names", "levels"] as const; // roast names (Cinnamon … French) or light to dark only
export interface WorkspaceSettings {
  recipeRoastLevel: RoastLevel; // the roast recipes are written for
  roastScale: (typeof ROAST_SCALES)[number]; // how beans record their roast (docs/api/workspaces.md §2)
  hiddenFields: string[]; // optional form fields hidden (docs/api/workspaces.md §2, "Field visibility")
}
export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = { recipeRoastLevel: "light", roastScale: "names", hiddenFields: [] };
export function withDefaults<T extends object>(defaults: T, stored: Partial<T> | null): T;

// 1. Users
export const users = mysqlTable("users", {
  id: varchar("id", { length: 36 }).primaryKey(),
  email: varchar("email", { length: 255 }).unique().notNull(),
  name: varchar("name", { length: 100 }), // shown to others; null = the email (api/auth.md §1, "Name"; migration 0132)
  // Your own Year in Coffee song (api/auth.md §1, "Year song"; migration
  // 0133): the sniffed type, size, display name and when; the file is
  // PHOTO_DIR/songs/<id>. All null = none.
  songMime: varchar("song_mime", { length: 32 }),
  songBytes: int("song_bytes"),
  songName: varchar("song_name", { length: 100 }),
  songUploadedAt: timestamp("song_uploaded_at"),
  // The AI chat's picture (api/auth.md §1, "Chat avatar"; migration 0145):
  // the file is PHOTO_DIR/avatars/<id>.webp. null = none.
  chatAvatarUploadedAt: timestamp("chat_avatar_uploaded_at"),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  // Embedded in session tokens; bumping it (e.g. on password change) makes
  // every older session invalid.
  sessionVersion: int("session_version").default(0).notNull(),
  // Display units (docs/api/auth.md §1): JSON, null or missing keys = the
  // defaults (DEFAULT_PREFERENCES). Validated by the backend.
  preferences: jsonValue<Partial<UserPreferences>>("preferences"),
  // Their own AI prompt (docs/api/auth.md §1c): instructions and section
  // texts, used for their brews' analyses and their suggestions. null = the
  // defaults. Kept apart from preferences, which go with every response.
  aiPrompt: jsonValue<AiPrompt>("ai_prompt"),
  // Learned preferences (docs/api/auth.md §1d, migration 0124): items,
  // proposals, the learn/apply settings and each workspace's "through".
  // null = none and the defaults. Not in workspace backups, like aiPrompt.
  aiPreferences: jsonValue<AiPreferences>("ai_preferences"),
  // Research settings and own findings (docs/api/research.md §1f, migration
  // 0128): UserResearch. null = the defaults. In workspace backups' members
  // block and the account settings file (F-SETTINGS-BACKUP).
  research: jsonValue<UserResearch>("research"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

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

// 1b. Notification channels (docs/api/notifications.md §1b): where a
// person's reminders go, one per kind, each switchable. config is the kind's
// settings (NotificationConfigs); SECRET_FIELDS are masked by the API.
export const NOTIFICATION_KINDS = ["ntfy", "gotify", "pushover", "discord", "telegram", "slack", "webhook"] as const;
export const notificationChannels = mysqlTable(
  "notification_channels",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 }).$type<NotificationKind>().notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    config: jsonValue<NotificationConfig>("config").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({ userKindUnique: unique("notification_channels_user_kind_unique").on(table.userId, table.kind) })
);

// 1c. Web Push devices (docs/api/notifications.md §1b, "Web Push"): one row
// per subscribed device, each switchable. endpoint_hash (SHA-256 hex of the
// endpoint) is the unique key, since the endpoint is too long to index.
export const pushSubscriptions = mysqlTable(
  "push_subscriptions",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
    endpoint: varchar("endpoint", { length: 1000 }).notNull(),
    endpointHash: varchar("endpoint_hash", { length: 64 }).notNull().unique(),
    p256dh: varchar("p256dh", { length: 200 }).notNull(),
    auth: varchar("auth", { length: 200 }).notNull(),
    label: varchar("label", { length: 60 }).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  }
);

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
  // Up to MAX_MENU_LOGOS (6), in order: the first is the one the menu shows,
  // the others are kept to swap in. null or [] = none.
  menuLogoIds: jsonValue<string[]>("menu_logo_ids"),
  // Workspace settings (docs/api/workspaces.md §2): JSON, null or missing
  // keys = the defaults (DEFAULT_WORKSPACE_SETTINGS). Owners change them.
  // defaultContainers stores optional IDs for new, resting, homeRoastResting, frozen, thawed and madeActive.
  settings: jsonValue<Partial<WorkspaceSettings>>("settings"),
  // The workspace's research defaults and shared findings
  // (docs/api/research.md §1f, migration 0128): ResearchSettings, owners'.
  // null = none. In its backups.
  research: jsonValue<ResearchSettings>("research"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// 3. Workspace Members (Many-to-Many User <-> Workspace)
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
    // The person's added Insights charts here (docs/api/stats.md §11b), in the
    // order added; null = none. InsightChart in @barista/shared/schema.
    insightCharts: jsonValue<InsightChart[]>("insight_charts"),
    // Their own order and hidden charts per Insights tab (§11b); null = every
    // tab as built. InsightLayout in @barista/shared/schema.
    insightLayout: jsonValue<InsightLayout>("insight_layout"),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.workspaceId] }),
  })
);

// 1d. users.email_verified_at (null = not confirmed) and email_tokens: one-time
// mailed links, only a SHA-256 of the token kept (docs/api/auth.md §1e). Not backed up.

// 3b. Workspace Invites (docs/api/workspaces.md §2 "Invites"): an owner's offer
// to an email; the person joins by accepting. Not backed up. Expires after 14 days.
export const workspaceInvites = mysqlTable(
  "workspace_invites",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull().references(() => workspaces.id, { onDelete: "cascade" }),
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
export const DEFAULT_BEAN_PROCESSES = [
  { builtin: "washed", name: "Washed" }, { builtin: "natural", name: "Natural" },
  { builtin: "wet_hulled", name: "Wet-Hulled" }, { builtin: "honey", name: "Honey" },
  { builtin: "mechanically_washed", name: "Mechanically Washed" },
  { builtin: "anaerobic", name: "Anaerobic Fermentation" },
  { builtin: "carbonic_maceration", name: "Carbonic Maceration" },
  { builtin: "co_fermentation", name: "Co-Fermentation" },
  { builtin: "thermal_shock", name: "Thermal Shock" }, { builtin: "lactic", name: "Lactic Fermentation" },
];

export const beanProcesses = mysqlTable(
  "bean_processes",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // unique per workspace, case-insensitive
    position: int("position").notNull(),
    hidden: boolean("hidden").default(false).notNull(), // left out of the bean form's choices
    builtin: varchar("builtin", { length: 30 }).$type<BeanProcess>(), // the seeded key, or null for custom ones
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({ uniqueName: unique("bean_processes_workspace_name").on(table.workspaceId, table.name) })
);

export const beans = mysqlTable("beans", {
  id: varchar("id", { length: 36 }).primaryKey(),
  workspaceId: varchar("workspace_id", { length: 36 })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  roasterName: varchar("roaster_name", { length: 255 }).notNull(),
  beanName: varchar("bean_name", { length: 255 }).notNull(),
  // One of the workspace's processes (§4b); null = not sure. Deleting a
  // custom process clears it. Migrations 0044–0046 replaced the old key column.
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
  // Migration 0151. Backed up with the bean.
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
  // not stated; the API never stores an empty list. Migration 0078.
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
// upload; only its size is stored here. Migration 0077.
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
// What starts a filter brew's clock (docs/api/brewers.md §3).
export const START_TRIGGERS = ["button", "pour", "lift", "either"] as const;
export type StartTrigger = (typeof START_TRIGGERS)[number];
export type GrinderAdjustment = (typeof GRINDER_ADJUSTMENTS)[number];
export type BurrType = (typeof BURR_TYPES)[number];
export type GrinderPower = (typeof GRINDER_POWER)[number];
// How a grinder's typical settings are shifted to fit it (docs/api/grinders.md §3b, "Calibration offset").
export const OFFSET_MODES = ["learned", "typed", "off"] as const;
export type OffsetMode = (typeof OFFSET_MODES)[number];
// A grinder's starting point for a method (style null = all its styles) or
// one of that method's styles (never "other").
export interface GrinderStartingPoint {
  method: MethodKind;
  style: RecipeStyle | null;
  setting: number;
}
// The usual range for a method or style on this grinder model, from < to; url
// is the page it came from (docs/api/grinders.md §3b, "Typical settings").
export interface GrinderTypicalSetting {
  method: MethodKind;
  style: RecipeStyle | null;
  from: number;
  to: number;
  url: string | null;
}
export type Preinfusion = (typeof PREINFUSION_MODES)[number];
export type ProfileControl = (typeof PROFILE_CONTROLS)[number];

// 5f. Brewer methods (docs/api/brewer-methods.md §3e): how the workspace groups
// its brewers, seeded with METHOD_NAMES. behaviour is one of METHOD_KINDS
// (itself for a built-in); a brewer's kind is always its method's behaviour.
export const METHOD_NAMES = { filter: "Filter", espresso: "Espresso", stovetop: "Stovetop", other: "Other" };
export const brewerMethods = mysqlTable(
  "brewer_methods",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // unique per workspace
    position: int("position").notNull(),
    hidden: boolean("hidden").default(false).notNull(),
    builtin: varchar("builtin", { length: 20 }).$type<MethodKind>(), // null for custom ones
    behaviour: varchar("behaviour", { length: 20 }).$type<MethodKind>().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({ uniqueName: unique("brewer_methods_workspace_name").on(table.workspaceId, table.name) })
);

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
// A recipe's style, by its brewer's method: how the cup is brewed. Mostly
// descriptive (lists, the AI); cold styles (below) also change the recipe
// and brew flow.
export const FILTER_STYLES = ["pour_over", "immersion", "hybrid", "cold_brew", "rapid_cold", "kyoto_drip", "other"] as const;
export const ESPRESSO_STYLES = ["standard", "soup", "other"] as const;
export const STOVETOP_STYLES = ["moka", "ibrik", "other"] as const;
export const OTHER_STYLES = ["other"] as const;
export const RECIPE_STYLES = ["pour_over", "immersion", "hybrid", "cold_brew", "rapid_cold", "kyoto_drip", "standard", "soup", "moka", "ibrik", "other"] as const;
export type RecipeStyle = (typeof RECIPE_STYLES)[number];
// By brewsLike: long styles steep/drip for hours (Start steep → Finish, no
// timer); rapid cold (OXO Rapid Brewer) runs the timer; all three serve diluted.
export const LONG_STYLES = ["cold_brew", "kyoto_drip"];
export const COLD_STYLES = ["cold_brew", "kyoto_drip", "rapid_cold"];
export const STEEP_TEMPS = ["fridge", "room"] as const;
export const DILUTION_WITH = ["water", "milk", "ice", "other"] as const;
export const STYLES_BY_KIND: Record<MethodKind, readonly RecipeStyle[]> = {
  filter: FILTER_STYLES,
  espresso: ESPRESSO_STYLES,
  stovetop: STOVETOP_STYLES,
  other: OTHER_STYLES,
};
export const brewers = mysqlTable(
  "brewers",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(), // e.g. "V60", "Linea Mini"
    kind: varchar("kind", { length: 20 }).$type<MethodKind>().default("filter").notNull(), // the brew method
    // The workspace method it's grouped under (§3e); kind = its behaviour.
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
    // START_TRIGGERS; null = the device's setting. A recipe can set its own (docs/api/brewers.md §3).
    startTrigger: varchar("start_trigger", { length: 20 }).$type<StartTrigger>(),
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
    // How the dial writes a setting (grindDial.ts). With turns, every setting is total clicks from zero,
    // except an old one that couldn't be read when the dial changed: that one isn't a whole number
    // (docs/api/grinders.md §3b, "Changing the dial").
    dialStyle: varchar("dial_style", { length: 10 }).$type<DialStyle>().default("plain").notNull(), // DIAL_STYLES
    clicksPerTurn: int("clicks_per_turn"), // for numbers: numbersPerTurn × clicksPerNumber
    numbersPerTurn: int("numbers_per_turn"),
    clicksPerNumber: int("clicks_per_number"),
    numbersBackwards: boolean("numbers_backwards").default(false).notNull(),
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
    typicalSettings: jsonValue<GrinderTypicalSetting[] | null>("typical_settings"), // the model's usual ranges, not the person's own
    offsetMode: varchar("offset_mode", { length: 10 }).$type<OffsetMode>().default("learned").notNull(), // OFFSET_MODES: how far this grinder is from them
    offsetValue: decimal("offset_value", { precision: 6, scale: 2, mode: "number" }), // only with typed; positive = coarser
    unavailableMethods: jsonValue<MethodKind[] | null>("unavailable_methods"), // can't grind for: hidden from those methods' grinder pickers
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
export type RoastingMachine = typeof roastingMachines.$inferSelect;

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
// again, made of blocks: text formatted like chat replies, and calculators
// (inputs, and results worked out from them by formula). Pinned ones come
// first; pinning is the workspace's, not a person's. The AI never sees them.
// Migration 0105; 0106–0107 turned the text-only body into blocks.
export const NOTE_BLOCK_TYPES = ["text", "calculator"] as const;
export interface NoteTextBlock { id: string; type: "text"; text: string }
export interface NoteCalcInput { key: string; label: string; unit: string; value: number } // value: the default
export interface NoteCalcResult { key: string; label: string; unit: string; formula: string; decimals: number }
export interface NoteCalculatorBlock { id: string; type: "calculator"; title: string; inputs: NoteCalcInput[]; results: NoteCalcResult[] }
export type NoteBlock = NoteTextBlock | NoteCalculatorBlock;

export const notes = mysqlTable(
  "notes",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 100 }).notNull(),
    blocks: jsonValue<NoteBlock[]>("blocks").notNull(), // in order; [] = empty (noteBlocksSchema)
    pinnedAt: timestamp("pinned_at"), // null = not pinned
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  },
  (table) => ({
    workspaceTitleUnique: unique("notes_workspace_title_unique").on(table.workspaceId, table.title),
  })
);

// 5e. Recipe styles (docs/api/recipe-styles.md §5e): each workspace's list per
// brewer method, seeded from STYLES_BY_KIND with STYLE_NAMES. brewsLike is the
// built-in a style brews like (itself for a built-in); extraction yield and
// the AI go by it.
export const STYLE_NAMES = { pour_over: "Pour over", immersion: "Immersion", hybrid: "Hybrid", cold_brew: "Cold brew",
  rapid_cold: "Rapid cold brew", kyoto_drip: "Kyoto drip", standard: "Standard", soup: "Soup", moka: "Moka", ibrik: "Ibrik", other: "Other" };
export const recipeStyles = mysqlTable(
  "recipe_styles",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 20 }).$type<MethodKind>().notNull(),
    name: varchar("name", { length: 100 }).notNull(), // unique per workspace and method
    position: int("position").notNull(), // within its method
    hidden: boolean("hidden").default(false).notNull(),
    builtin: varchar("builtin", { length: 20 }).$type<RecipeStyle>(), // null for custom ones
    brewsLike: varchar("brews_like", { length: 20 }).$type<RecipeStyle>().notNull(), // one of STYLES_BY_KIND[kind]
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({ uniqueName: unique("recipe_styles_workspace_kind_name").on(table.workspaceId, table.kind, table.name) })
);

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
  // START_TRIGGERS; null = the brewer's (docs/api/recipes.md §5).
  startTrigger: varchar("start_trigger", { length: 20 }).$type<StartTrigger>(),
  // Unit for espresso flow steps: g/s (a scale) or ml/s (a machine's flow meter).
  flowUnit: varchar("flow_unit", { length: 10 }).$type<FlowUnit>().default("g_s").notNull(),
  // Filter only: pour and wait steps take time × (batch factor)^this when the
  // batch is scaled (0.5 = a double batch takes ~1.41× as long, 1 = linear);
  // null = step times stay the same (docs/api/recipes.md §5). Migration 0076.
  stepTimeScaling: decimal("step_time_scaling", { precision: 3, scale: 2, mode: "number" }),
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
  // method (docs/api/recipe-styles.md §5e); null = not set. Migrations
  // 0047–0049 replaced the old key column.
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
// instructions shown on the step's card.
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
// The weight a prep step records on the timer page (docs/api/recipes.md §5).
export const STEP_RECORDS = ["beans_in", "grounds_out"] as const;
export type StepRecords = (typeof STEP_RECORDS)[number];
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
  // The water's temperature as it's poured: bloom at 85, pour at 93. Only on
  // step types that can pour (takesPourTemp; migration 0154).
  targetTempC: decimal("target_temp_c", { precision: 4, scale: 1, mode: "number" }),
  // Filter: what to set the kettle to at this step's start. It can differ from
  // the pour temps (a kettle lags, so you set 92 to pour the next at ~89).
  // Migration 0135.
  kettleSetC: decimal("kettle_set_c", { precision: 4, scale: 1, mode: "number" }),
  // Instead of targetTempC / kettleSetC: degrees from the recipe's target_temp_c,
  // so it follows it (resolveStepTemps; docs/api/recipes.md §5). Two decimals:
  // 6 °F is 3.33 °C. Migration 0155.
  tempOffsetC: decimal("temp_offset_c", { precision: 5, scale: 2, mode: "number" }),
  kettleOffsetC: decimal("kettle_offset_c", { precision: 5, scale: 2, mode: "number" }),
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
  // Prep steps only: STEP_RECORDS; null = nothing. Each once per recipe.
  records: varchar("records", { length: 20 }).$type<StepRecords>(),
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
// order, holding items you place: a drink, a brewer (its plain brew), or the
// beans block (the bar's active beans that are switched on for the menu).
// Items can rename and describe their source for the menu, carry a price
// and be marked unavailable. Deleting a drink or brewer removes its items.
// A JSON column read back as a value: MariaDB stores JSON as text, so the
// driver returns a string that drizzle's json() would leave unparsed.
const jsonValue = <T>(name: string) =>
  customType<{ data: T; driverData: string }>({
    dataType: () => "json",
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (value) => (typeof value === "string" ? (JSON.parse(value) as T) : (value as T)),
  })(name);

export const MENU_ITEM_TYPES = ["drink", "brewer", "beans", "other"] as const;
export type MenuItemType = (typeof MENU_ITEM_TYPES)[number];
// What the beans block shows guests about each bean, besides the roaster and
// name (docs/api/menu.md §7b). origin = area, country and region; roastLevel =
// the 5-step level and the detailed one; variety = the varieties and species.
export const BEAN_MENU_FIELDS = [
  "flavorProfile", "origin", "producer", "altitude", "variety", "process", "roastLevel", "roastDate", "decaf", "blendType", "roastType",
] as const;
export type BeanMenuField = (typeof BEAN_MENU_FIELDS)[number];

// Things on the menu that aren't a drink or brewer (api/menu.md §7b "Other
// items"), placed in sections like drinks; each placement has its own price.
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
    // The beans block only: BEAN_BATCH_MODES ("each" | "once"); null = "each".
    beanBatches: varchar("bean_batches", { length: 10 }).$type<BeanBatchMode>(),
    // Drinks and brewers only: show how it's made / the ingredients on the
    // public menu; null = the menu's default (workspaces.menuShow*).
    showMethod: boolean("show_method"),
    showIngredients: boolean("show_ingredients"),
    // Drinks, brewers and other items: sizes with their own prices, in order
    // ({ label, price }[], at most MAX_MENU_SIZES = 6); null = one size
    // (price). Never both a price and sizes (the API).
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
  // null = unknown (older brews): the worker falls back to the workspace's
  // timeZone setting, else BREW_TIMEZONE.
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
  // Water and ice are null for espresso. (Migration 0138.)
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
  // How far this brew's water temp was from the recipe's target, for the step
  // temps that follow it; null = none follow, or no difference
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
  // Easy mode's one-tap verdicts (docs/api/brew-logs.md §6): null = none
  // picked. A brew with only these still counts as unrated
  // (migration 0159).
  quickTastes: jsonValue<QuickTaste[]>("quick_tastes"),
  // A long cold brew batch marked empty (docs/api/brew-servings.md §6c): no
  // more servings are taken from it. Null = still in stock (or not a batch).
  batchFinishedAt: timestamp("batch_finished_at"),
  // The Suggest parameters result and route whose values this brew used
  // (Use these values; docs/api/brew-logs.md §6), so its rating tells how
  // that route went. Route is the index in the suggestion's routes. Null:
  // none used, or the suggestion is gone (migration 0122).
  suggestionId: varchar("suggestion_id", { length: 36 }).references(() => parameterSuggestions.id, { onDelete: "set null" }),
  suggestionRoute: int("suggestion_route"),
  // Who drank it (backlog 67, docs/api/brew-logs.md §6, "Who it's for"):
  // whoever logged it unless forMe is off, plus the named guests in
  // brew_log_guests and this many unnamed ones. Volume and caffeine split
  // equally among them; a brew is always for someone (migration 0130).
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
// does that before the cascade); archiving keeps it (migration 0130).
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
// @barista/shared/flavors, a three-ring lexicon whose dots give each key's
// place: "fruity.berry.blueberry"), any ring. label is the flavor's label
// when picked, shown once the lexicon no longer has the key (migration 0085
// filled it from the built-in wheel for earlier picks); place the rings above
// it then ("Fruity › Berry", flavorPlace), for the AI once the lexicon no
// longer has it (null on the inner ring and for picks from before migration
// 0086, which use the built-in wheel's if the label agrees). Replaced as a
// whole when a log is edited; free-text tastingNotes stay alongside. Keys are
// stored, so a label can be renamed but a key never.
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
    // Who drank it (brew-servings.md §6c, backlog 67): the one who logged it,
    // or a guest, named (guestId) or not. A deleted guest leaves an unnamed
    // one. A batch's servings decide how it splits.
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
// (@barista/shared/flavors: { key, label, color? }, in wheel order). Backups
// carry it in the file's workspace block, not as a table.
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
  apiKeyEncrypted: text("api_key_encrypted").notNull(), // AES-256-GCM, shared/src/secrets.ts
  apiKeyLast4: varchar("api_key_last4", { length: 4 }).notNull(),
  model: varchar("model", { length: 100 }).notNull(),
  visionModel: varchar("vision_model", { length: 100 }),
  webModel: varchar("web_model", { length: 100 }),
  // Per-feature model, key and provider (docs/api/workspaces.md §2d "Per feature"); null = none.
  overrides: jsonValue<AiOverrides>("overrides"),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

// AI chat (docs/api/chat.md §12): a person's own, in a workspace. Not in
// workspace backups (NOT_BACKED_UP in backend/src/backup.ts).
export const CHAT_ROLES = ["user", "assistant"] as const;
export const CHAT_STATUSES = ["pending", "done", "failed"] as const;
export const CHAT_ATTACHMENT_KINDS = ["brew", "bean", "recipe"] as const;
// A reference, not a copy: each reply reads the item afresh. label: what it
// was called when attached, to show once it's gone.
export interface ChatAttachment {
  kind: ChatAttachmentKind;
  id: string;
  label: string;
}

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
    proposals: jsonValue<ChatProposal[]>("proposals"), // a reply's (docs/api/chat.md §12); null = none. Migration 0096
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

// Recaps (docs/api/recaps.md §11c): one row per person, workspace, period
// and scope, made when a recap is notified (docs/api/notifications.md §1b)
// or summarised; the figures are worked out live, except Your Year in
// Coffee's (kind yearInCoffee, periodStart 1 January), frozen in figures on
// 7 December. Personal: a backup keeps written summaries and frozen years,
// a restore only the restorer's own (backup.md §2b). Deleted with the
// person or the workspace.
export const RECAP_SCOPES = ["mine", "all"] as const;
export const RECAP_SUMMARY_STATUSES = ["none", "pending", "done", "failed"] as const;

export const recaps = mysqlTable(
  "recaps",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    workspaceId: varchar("workspace_id", { length: 36 }).notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 16 }).notNull(), // RECAP_ROW_KINDS: weekly | monthly | yearly | yearInCoffee
    periodStart: date("period_start", { mode: "string" }).notNull(), // YYYY-MM-DD
    scope: varchar("scope", { length: 4 }).notNull(), // RECAP_SCOPES
    status: varchar("status", { length: 10 }).notNull().default("none"), // the AI summary, RECAP_SUMMARY_STATUSES
    summary: text("summary"),
    highlights: json("highlights"), // string[], the summary's short points
    figures: json("figures"), // yearInCoffee only: { version, period, figures, history } (@barista/shared/yearInCoffee FrozenYear)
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
  // Who rated it and why (migration 0125), for learned preferences.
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
  source: varchar("source", { length: 20 }).$type<SuggestSource>().notNull(), // SUGGEST_SOURCES: bag* this exact bean, bean* every bag of its coffee (0074 renamed the old bean* to bag*)
  maxBrews: int("max_brews").notNull(),
  // Who asked: their own AI prompt is used (docs/api/auth.md §1c); null once
  // their account is deleted. note: a one-off note sent with it.
  requestedBy: varchar("requested_by", { length: 36 }).references(() => users.id, { onDelete: "set null" }),
  note: varchar("note", { length: 500 }),
  alternativesAsked: jsonValue<AlternativeKind[]>("alternatives_asked"), // null or [] = none
  onlyMine: boolean("only_mine").notNull().default(false), // only the asker's own earlier brews (Only mine); false before migration 0140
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
  recap: text("recap"), // the look back at the coffee's history; null before prompt 2026-11-…
  reasoning: text("reasoning"),
  nextStep: varchar("next_step", { length: 200 }),
  confidence: varchar("confidence", { length: 10 }).$type<AnalysisConfidence>(), // ANALYSIS_CONFIDENCE
  grindSetting: decimal("grind_setting", { precision: 6, scale: 2, mode: "number" }),
  grindRpm: int("grind_rpm"),
  tempC: decimal("temp_c", { precision: 4, scale: 1, mode: "number" }),
  // Filter: (water + ice) / dose; espresso: shot weight / dose.
  ratio: decimal("ratio", { precision: 5, scale: 2, mode: "number" }),
  // The ways to brew it (1-3, MAX_SUGGESTED_ROUTES), the first matching the
  // values above; null on suggestions from before routes (migration 0122).
  // SuggestedRoute { label, why, findings (research keys), grindSetting,
  // grindRpm, tempC, ratio } (docs/api/analysis.md §8b).
  routes: jsonValue<SuggestedRoute[]>("routes"),
  // What else to try, of the kinds asked: at most one of each; [] = none.
  // SuggestedAlternative { kind, id, name, why } (SUGGEST_ALTERNATIVES).
  alternatives: jsonValue<SuggestedAlternative[]>("alternatives"),
  // Likes and dislikes from the person who asked (migration 0123); null =
  // none. SuggestionFeedback { suggestion: vote | null, routes: (vote |
  // null)[] by route index }, vote { vote: "up" | "down" (SUGGESTION_VOTES),
  // reason (max 300) | null } (docs/api/analysis.md §8b, "Feedback").
  feedback: jsonValue<SuggestionFeedback>("feedback"),
  feedbackAt: timestamp("feedback_at"), // when feedback last changed (migration 0124)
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
```
