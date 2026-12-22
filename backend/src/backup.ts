// Workspace backup and restore (docs/api/backup.md §2b). IDs in the backup
// are only references inside the file. Restore makes a new workspace and gives
// every row a new ID, rewriting the references. Which column points where
// comes from the schema's foreign keys, so the list below only says which
// tables are backed up, in insert order, and how their rows are found.
import { randomUUID } from "node:crypto";
import { and, eq, getTableColumns, inArray, isNull, type Column } from "drizzle-orm";
import { getTableConfig, type MySqlTable } from "drizzle-orm/mysql-core";
import { z } from "zod";
import { savedAiRequestSchema } from "./aiRequest.js";
import { startingPointsSchema, unavailableMethodsSchema } from "./grinderStart.js";
import { scalesByDefault } from "@barista/shared/brew";
import type { RecipeCopy } from "@barista/shared/recipeCopy";
import { FLAVORS, parseLexicon, type FlavorLexicon } from "@barista/shared/flavors";
import type { ResearchSettings, UserResearch } from "@barista/shared/researchSettings";
import { BUILT_IN_TEMPLATES, EXPERIMENT_MODES, EXPERIMENT_STATUSES, EXPERIMENT_VARIABLES, OPTION_KEYS } from "@barista/shared/experiments";
import { workspaceLexicon } from "./flavorLexicon.js";
import {
  ANALYSIS_CONFIDENCE,
  SUGGEST_ALTERNATIVES,
  SUGGEST_MATCHES,
  MAX_FEEDBACK_REASON,
  MAX_SUGGESTED_ROUTES,
  SUGGEST_SOURCES,
  SUGGESTION_STATUSES,
  SUGGESTION_VOTES,
  BEAN_MENU_FIELDS,
  BEAN_PROCESSES,
  BLEND_TYPES,
  BURR_TYPES,
  COFFEE_SPECIES,
  DEFAULT_CONTAINER_STATES,
  DETAILED_ROAST_LEVELS,
  DILUTION_WITH,
  FLOW_UNITS,
  GRINDER_ADJUSTMENTS,
  GRINDER_POWER,
  INGREDIENT_TYPES,
  MARK_KINDS,
  MENU_ITEM_TYPES,
  MAX_MENU_LOGOS,
  MAX_MENU_SIZES,
  BEAN_BATCH_MODES,
  METHOD_KINDS,
  ORIGIN_AREAS,
  PREINFUSION_MODES,
  PROFILE_CONTROLS,
  RECIPE_STEP_TYPES,
  RECAP_ROW_KINDS,
  RECAP_SCOPES,
  RECAP_SUMMARY_STATUSES,
  RECIPE_STYLES,
  ROAST_LEVELS,
  ROAST_TYPES,
  SERVING_UNITS,
  STEEP_TEMPS,
  STEP_ADVANCE,
  POUR_STYLES,
  beanFreezes,
  beanPhotos,
  beanProcesses,
  beans,
  brewerMethods,
  brewers,
  brewLogMarks,
  brewServings,
  brewServingFlavors,
  brewLogProblems,
  brewLogGuests,
  brewLogFlavors,
  flavorLexicons,
  workspaceAiConfigs,
  aiChats,
  aiChatMessages,
  aiChatPhotos,
  recaps,
  experimentTemplates,
  experiments,
  experimentOptions,
  brewLogs,
  brewLogTools,
  brewProblemBrewers,
  brewProblems,
  notes,
  drinkCategories,
  drinkIngredients,
  drinks,
  greenCoffees,
  grinders,
  ingredients,
  llmAnalyses,
  parameterSuggestions,
  menuItems,
  menuOtherItems,
  menuSections,
  notificationChannels,
  pushSubscriptions,
  prepToolBrewers,
  prepTools,
  recipeGrindSettings,
  recipePrepTools,
  recipes,
  recipeStyles,
  recipeSteps,
  roastingMachines,
  roasts,
  serverSettings,
  analysisRequests,
  users,
  waterProfiles,
  vessels,
  containers,
  guests,
  workspaceMembers,
  workspaceInvites,
  emailTokens,
  workspaces,
  type InsightChart,
  type InsightLayout,
  type WorkspaceSettings,
} from "@barista/shared/schema";
import { db } from "./db.js";
import { containerInputSchema, noteBlocksSchema, workspaceSettingsObject } from "./validation.js";
import { checkStoredResearch, storedPersonResearchSchema } from "./research.js";
import { insightChartsSchema, insightLayoutSchema } from "./routes/stats.js";
import { checkStoredPhoto, removeWorkspacePhotos, writePhotoFile } from "./photos.js";

export const BACKUP_FORMAT = "barista-backup";
// Bumped when a backup made before the change can't be restored as is;
// UPGRADES then turns an older file into the current shape.
export const BACKUP_VERSION = 7;
const UPGRADES: Record<number, (file: BackupFile) => BackupFile> = {
  // 2: a prep tool's one methodKind (null = every method) became a list,
  // methodKinds ([] = every method), plus brewers (prep_tool_brewers).
  1: (file) => ({
    ...file,
    version: 2,
    tables: {
      ...file.tables,
      ...(Array.isArray(file.tables?.prep_tools)
        ? {
            // Not-an-object rows are left for checkBackup to report.
            prep_tools: file.tables.prep_tools.map((r) => {
              if (!isObject(r)) return r;
              const { methodKind, ...row } = r;
              return { ...row, methodKinds: methodKind == null ? [] : [methodKind] };
            }),
          }
        : {}),
    },
  }),
  // 3: Suggest parameters' bean sources became bag sources (migration 0074),
  // bean* meaning every bag of the coffee now; a workspace on the default
  // keeps comparing with the bag.
  2: (file) => {
    const settings = isObject(file.workspace?.settings) ? file.workspace.settings : {};
    return {
      ...file,
      version: 3,
      ...(isObject(file.workspace)
        ? { workspace: { ...file.workspace, settings: { ...settings, suggestSource: bagSource(settings.suggestSource ?? "beanRecipe") } } }
        : {}),
      tables: {
        ...file.tables,
        ...(Array.isArray(file.tables?.parameter_suggestions)
          ? { parameter_suggestions: file.tables.parameter_suggestions.map((r) => (isObject(r) ? { ...r, source: bagSource(r.source) } : r)) }
          : {}),
      },
    };
  },
  // 4: which steps follow the batch became each step's scalesWithBatch
  // (migration 0089); a file from before it gets the defaults for its types.
  3: (file) => ({
    ...file,
    version: 4,
    tables: {
      ...file.tables,
      ...(Array.isArray(file.tables?.recipe_steps)
        ? {
            recipe_steps: file.tables.recipe_steps.map((r) =>
              isObject(r) ? { ...r, scalesWithBatch: typeof r.stepType === "string" && scalesByDefault(r.stepType) } : r,
            ),
          }
        : {}),
    },
  }),
  // 5: a brew problem's one methodKind (null = every method) became a list,
  // methodKinds ([] = every method), plus brewers (brew_problem_brewers), as
  // prep tools did in 2.
  4: (file) => ({
    ...file,
    version: 5,
    tables: {
      ...file.tables,
      ...(Array.isArray(file.tables?.brew_problems)
        ? {
            brew_problems: file.tables.brew_problems.map((r) => {
              if (!isObject(r)) return r;
              const { methodKind, ...row } = r;
              return { ...row, methodKinds: methodKind == null ? [] : [methodKind] };
            }),
          }
        : {}),
    },
  }),
  // 6: resting moved from roasts to beans (migration 0121): a roast's
  // restDays is gone; the beans a file has rest or not as they were saved.
  5: (file) => ({
    ...file,
    version: 6,
    tables: {
      ...file.tables,
      ...(Array.isArray(file.tables?.roasts)
        ? {
            roasts: file.tables.roasts.map((r) => {
              if (!isObject(r)) return r;
              const { restDays: _restDays, ...row } = r;
              return row;
            }),
          }
        : {}),
    },
  }),
  // 7: each member's own charts, layout and research (F-SETTINGS-BACKUP); an
  // older file has none, so the restorer's start empty.
  6: (file) => ({ ...file, version: 7, members: [] }),
};
const OLD_BEAN_SOURCES: Record<string, string> = { bean: "bag", beanRecipe: "bagRecipe", beanBrewer: "bagBrewer" };
const bagSource = (source: unknown): unknown => (typeof source === "string" ? (OLD_BEAN_SOURCES[source] ?? source) : source);

// In insert order: a table only points at tables above it (or at itself,
// filled in afterwards, like a drink's parent). "workspace" rows are found by
// workspaceId; the others by a column pointing at a table above.
export const BACKUP_TABLES: ReadonlyArray<{ table: MySqlTable; scope: "workspace" | string }> = [
  { table: brewerMethods, scope: "workspace" },
  { table: beanProcesses, scope: "workspace" },
  { table: recipeStyles, scope: "workspace" },
  { table: grinders, scope: "workspace" },
  { table: waterProfiles, scope: "workspace" },
  { table: vessels, scope: "workspace" },
  { table: containers, scope: "workspace" },
  { table: guests, scope: "workspace" }, // docs/api/guests.md §2d
  { table: prepTools, scope: "workspace" },
  { table: brewProblems, scope: "workspace" },
  { table: notes, scope: "workspace" },
  { table: ingredients, scope: "workspace" },
  { table: drinkCategories, scope: "workspace" },
  { table: brewers, scope: "workspace" },
  { table: roastingMachines, scope: "workspace" },
  { table: greenCoffees, scope: "workspace" },
  { table: prepToolBrewers, scope: "prepToolId" },
  { table: brewProblemBrewers, scope: "brewProblemId" },
  { table: beans, scope: "workspace" },
  { table: beanFreezes, scope: "beanId" },
  { table: beanPhotos, scope: "beanId" },
  { table: roasts, scope: "workspace" },
  { table: recipes, scope: "workspace" },
  { table: recipeSteps, scope: "recipeId" },
  { table: recipeGrindSettings, scope: "recipeId" },
  { table: recipePrepTools, scope: "recipeId" },
  { table: drinks, scope: "workspace" },
  { table: drinkIngredients, scope: "drinkId" },
  { table: menuOtherItems, scope: "workspace" },
  { table: menuSections, scope: "workspace" },
  { table: menuItems, scope: "sectionId" },
  // Before the brews, which name the suggestion they used.
  { table: parameterSuggestions, scope: "beanId" },
  // Before the brews too, which name the experiment they were for (docs/api/experiments.md §6d).
  { table: experimentTemplates, scope: "workspace" },
  { table: experiments, scope: "workspace" },
  { table: experimentOptions, scope: "experimentId" },
  { table: brewLogs, scope: "workspace" },
  { table: brewLogMarks, scope: "brewLogId" },
  { table: brewLogTools, scope: "brewLogId" },
  { table: brewLogProblems, scope: "brewLogId" },
  { table: brewLogGuests, scope: "brewLogId" },
  { table: brewLogFlavors, scope: "brewLogId" },
  { table: brewServings, scope: "brewLogId" },
  { table: brewServingFlavors, scope: "servingId" },
  { table: llmAnalyses, scope: "brewLogId" },
  // Written AI recap summaries and Your Year in Coffee's frozen copies (docs/api/recaps.md §11c).
  { table: recaps, scope: "workspace" },
];
// Not in a backup: people (with their notification channels and Web Push
// devices), their memberships and the server's own settings
// belong to the server, not the workspace, and the workspace row is the
// file's own "workspace" block, as is its flavor lexicon (flavorLexicon).
// analysis_requests is queue state (when an automatic analysis is due, why
// one failed), meaningless without the queue. AI chats are private to the
// person (docs/api/chat.md §12), and whoever has a backup could read them.
export const NOT_BACKED_UP: readonly MySqlTable[] = [users, notificationChannels, pushSubscriptions, workspaces, workspaceMembers, workspaceInvites, emailTokens, serverSettings, analysisRequests, flavorLexicons, workspaceAiConfigs, aiChats, aiChatMessages, aiChatPhotos];

// workspace_members columns (SETTINGS-BACKUP-17): settings-backup-guard.test.ts
// fails until each is in one list. Backed up: the member's own items go in
// the backup's `members` block, keyed by email (userId); workspaceId is the
// backup itself. Left out: membership is about people (docs/api/backup.md
// §2b); a restore as a new workspace makes the restorer its owner.
type MemberColumn = keyof typeof workspaceMembers.$inferSelect;
export const MEMBER_COLUMNS_BACKED_UP = ["userId", "workspaceId", "insightCharts", "insightLayout"] as const satisfies readonly MemberColumn[];
export const MEMBER_COLUMNS_NOT_BACKED_UP = ["role", "chatEnabled"] as const satisfies readonly MemberColumn[];

// Columns that only hold one of a list (varchar in the database).
const ENUMS: Record<string, readonly string[]> = {
  "bean_processes.builtin": BEAN_PROCESSES,
  "brewer_methods.builtin": METHOD_KINDS,
  "brewer_methods.behaviour": METHOD_KINDS,
  "recipe_styles.kind": METHOD_KINDS,
  "recipe_styles.builtin": RECIPE_STYLES,
  "recipe_styles.brewsLike": RECIPE_STYLES,
  "brewers.kind": METHOD_KINDS,
  "brewers.preinfusion": PREINFUSION_MODES,
  "brewers.flowControl": PROFILE_CONTROLS,
  "brewers.pressureControl": PROFILE_CONTROLS,
  "grinders.adjustment": GRINDER_ADJUSTMENTS,
  "grinders.burrType": BURR_TYPES,
  "grinders.power": GRINDER_POWER,
  "beans.roastLevel": ROAST_LEVELS,
  "beans.roastType": ROAST_TYPES,
  "beans.detailedRoastLevel": DETAILED_ROAST_LEVELS,
  "beans.blendType": BLEND_TYPES,
  "beans.originArea": ORIGIN_AREAS,
  "green_coffees.originArea": ORIGIN_AREAS,
  "roasts.roastType": ROAST_TYPES,
  "roasts.detailedRoastLevel": DETAILED_ROAST_LEVELS,
  "roasts.roastLevel": ROAST_LEVELS,
  "recipes.flowUnit": FLOW_UNITS,
  "recipes.steepTemp": STEEP_TEMPS,
  "recipes.dilutionWith": DILUTION_WITH,
  "recipe_steps.stepType": RECIPE_STEP_TYPES,
  "recipe_steps.advance": STEP_ADVANCE,
  "recipe_steps.pourStyle": POUR_STYLES,
  "ingredients.ingredientType": INGREDIENT_TYPES,
  "drinks.kind": METHOD_KINDS,
  "drinks.servingUnit": SERVING_UNITS,
  "menu_items.itemType": MENU_ITEM_TYPES,
  "menu_items.beanBatches": BEAN_BATCH_MODES,
  "brew_logs.servingUnit": SERVING_UNITS,
  "brew_logs.steepTemp": STEEP_TEMPS,
  "brew_logs.dilutedWith": DILUTION_WITH,
  "brew_logs.experimentOption": OPTION_KEYS,
  "experiment_templates.variable": EXPERIMENT_VARIABLES,
  "experiments.variable": EXPERIMENT_VARIABLES,
  "experiments.mode": EXPERIMENT_MODES,
  "experiments.status": EXPERIMENT_STATUSES,
  "experiments.templateKey": BUILT_IN_TEMPLATES.map((t) => t.key),
  "experiments.preferredOption": OPTION_KEYS,
  "experiment_options.key": OPTION_KEYS,
  "brew_log_marks.kind": MARK_KINDS,
  "brew_servings.dilutedWith": DILUTION_WITH,
  "llm_analyses.suggestedGrindDelta": ["much_finer", "finer", "no_change", "coarser", "much_coarser"],
  "llm_analyses.confidence": ANALYSIS_CONFIDENCE,
  "parameter_suggestions.source": SUGGEST_SOURCES,
  "parameter_suggestions.status": SUGGESTION_STATUSES,
  "parameter_suggestions.confidence": ANALYSIS_CONFIDENCE,
  "recaps.kind": RECAP_ROW_KINDS,
  "recaps.scope": RECAP_SCOPES,
  "recaps.status": RECAP_SUMMARY_STATUSES,
};
// JSON columns, checked by what the API accepts.
const suggestionVote = z.object({ vote: z.enum(SUGGESTION_VOTES), reason: z.string().max(MAX_FEEDBACK_REASON).nullable() }).strict();
// A brew's copy of its recipe (docs/api/brew-logs.md §6, "Recipe copy"):
// typed against RecipeCopy so the two can't drift.
const num = z.number();
const recipeCopySchema: z.ZodType<RecipeCopy | null> = z
  .object({
    name: z.string().max(200),
    brewer: z.string().max(200),
    style: z.object({ name: z.string().max(200), brewsLike: z.enum(RECIPE_STYLES) }).strict().nullable(),
    methodKind: z.enum(METHOD_KINDS),
    targetDoseGrams: num,
    targetWaterGrams: num.nullable(),
    targetIceGrams: num.nullable(),
    expectedYieldGrams: num.nullable(),
    expectedFinishMinSec: num.nullable(),
    expectedFinishMaxSec: num.nullable(),
    firstDropMinSec: num.nullable(),
    firstDropMaxSec: num.nullable(),
    targetTempC: num.nullable(),
    stepTempsFollowBrew: z.boolean(),
    steepMinHours: num.nullable(),
    steepMaxHours: num.nullable(),
    steepTemp: z.enum(STEEP_TEMPS).nullable(),
    dilutionRatio: num.nullable(),
    dilutionWith: z.enum(DILUTION_WITH).nullable(),
    flowUnit: z.enum(FLOW_UNITS),
    stepTimeScaling: num.nullable(),
    steps: z
      .array(
        z
          .object({
            stepOrder: z.number().int(),
            stepType: z.enum(RECIPE_STEP_TYPES),
            label: z.string().max(200).nullable(),
            durationSec: num.nullable(),
            advance: z.enum(STEP_ADVANCE),
            targetWaterGrams: num.nullable(),
            targetTempC: num.nullable(),
            pressureBar: num.nullable(),
            pressureEndBar: num.nullable(),
            flowRate: num.nullable(),
            flowEndRate: num.nullable(),
            scalesWithBatch: z.boolean(),
            // Copies made before migration 0135 lack these.
            kettleSetC: num.nullable().optional(),
            pourStyle: z.enum(POUR_STYLES).nullable().optional(),
            pourRateGs: num.nullable().optional(),
            noteBefore: z.string().max(255).nullable().optional(),
            noteAfter: z.string().max(255).nullable().optional(),
          })
          .strict(),
      )
      .max(50),
  })
  .strict()
  .nullable();

// A template's options (docs/api/experiments.md §6d), as the API takes them
// (never naming a recipe or water profile: a run picks those).
const templateOption = z
  .object({
    key: z.enum(OPTION_KEYS),
    label: z.string().min(1).max(60),
    tempC: num.optional(),
    ratio: num.optional(),
    grindSteps: z.number().int().optional(),
    doseGrams: num.optional(),
    restDays: z.number().int().optional(),
  })
  .strict();
const JSON_SCHEMAS: Record<string, z.ZodType> = {
  "experiment_templates.options": z.array(templateOption).min(2).max(OPTION_KEYS.length),
  "brew_logs.recipeCopy": recipeCopySchema,
  "grinders.startingPoints": startingPointsSchema.nullable(),
  "grinders.unavailableMethods": unavailableMethodsSchema.nullable(),
  "beans.varieties": z.array(z.string().min(1).max(100)).max(20).nullable(),
  "beans.species": z.array(z.enum(COFFEE_SPECIES)).nullable(),
  "green_coffees.varieties": z.array(z.string().min(1).max(100)).max(20).nullable(),
  "green_coffees.species": z.array(z.enum(COFFEE_SPECIES)).nullable(),
  "menu_items.beanFields": z.array(z.enum(BEAN_MENU_FIELDS)).nullable(),
  "menu_items.sizes": z
    .array(z.object({ label: z.string().min(1).max(30), price: z.number().min(0).max(999999.99).nullable() }).strict())
    .min(1)
    .max(MAX_MENU_SIZES)
    .nullable(),
  "prep_tools.methodKinds": z.array(z.enum(METHOD_KINDS)),
  "brew_problems.methodKinds": z.array(z.enum(METHOD_KINDS)),
  "notes.blocks": noteBlocksSchema,
  "llm_analyses.request": savedAiRequestSchema,
  "parameter_suggestions.request": savedAiRequestSchema,
  "parameter_suggestions.alternativesAsked": z.array(z.enum(SUGGEST_ALTERNATIVES)).nullable(),
  "parameter_suggestions.matches": z.partialRecord(z.enum(SUGGEST_MATCHES), z.number().int().min(0)).nullable(),
  "parameter_suggestions.routes": z
    .array(
      z
        .object({
          label: z.string().max(60),
          why: z.string().max(300),
          findings: z.array(z.string()).max(20),
          grindSetting: z.number().nullable(),
          grindRpm: z.number().int().nullable(),
          tempC: z.number().nullable(),
          ratio: z.number().nullable(),
        })
        .strict(),
    )
    .max(MAX_SUGGESTED_ROUTES)
    .nullable(),
  "parameter_suggestions.feedback": z
    .object({
      suggestion: suggestionVote.nullable(),
      routes: z.array(suggestionVote.nullable()).max(MAX_SUGGESTED_ROUTES),
    })
    .strict()
    .nullable(),
  // The ids are the source workspace's, not rewritten: a restored one shows the name.
  "recaps.highlights": z.array(z.string().max(200)).max(4).nullable(),
  // Your Year in Coffee's frozen copy (recaps.md §11c): its shape is the
  // counting code's (@barista/shared/yearInCoffee); the page skips what it lacks.
  "recaps.figures": z
    .object({
      version: z.number().int().min(1),
      period: z.object({ start: z.iso.date(), end: z.iso.date() }).strict(),
      figures: z.looseObject({ year: z.number().int() }),
      history: z.array(z.looseObject({ year: z.number().int() })).max(200),
    })
    .strict()
    .nullable(),
  "parameter_suggestions.alternatives": z
    .array(z.object({ kind: z.enum(SUGGEST_ALTERNATIVES), id: z.string(), name: z.string(), why: z.string() }).strict())
    .nullable(),
};
// A members entry's own items, checked as their routes check them
// (docs/api/stats.md §11b, research.md §1f).
const MEMBER_JSON = {
  insightCharts: insightChartsSchema.nullable(),
  insightLayout: insightLayoutSchema.nullable(),
  research: storedPersonResearchSchema.nullable(),
};
const MEMBER_FIELDS = ["email", ...Object.keys(MEMBER_JSON)];
// Large, and only for looking back at: in a file only when asked for
// (docs/api/backup.md §2b, "What was sent to the AI").
export const AI_REQUEST_COLUMNS: Record<string, string> = { llm_analyses: "request", parameter_suggestions: "request" };
// Columns left out of backups: who gave an analysis feedback, and why, only
// teaches that person's learned preferences (docs/api/auth.md §1d), which
// aren't in backups either.
export const PERSONAL_COLUMNS: Record<string, readonly string[]> = { llm_analyses: ["feedbackBy", "feedbackReason"] };
export interface BackupOptions {
  aiRequests?: boolean;
  // bean_photos rows only go with their files (a .zip, §2b); a JSON file
  // has none, so a restore never points at a missing image.
  photos?: boolean;
}

// What the schema says about a backed-up table.
export interface TableInfo {
  name: string; // e.g. "brew_logs", the key in the file
  table: MySqlTable;
  scope: "workspace" | string;
  columns: Record<string, Column>; // by TS key
  refs: Record<string, string>; // column key -> table it points at (backed-up tables only)
  userColumns: string[]; // columns pointing at users (brewed by)
  hasId: boolean;
}
export const TABLE_INFO: TableInfo[] = BACKUP_TABLES.map(({ table, scope }) => {
  const config = getTableConfig(table);
  const personal = PERSONAL_COLUMNS[config.name] ?? [];
  const columns = Object.fromEntries(Object.entries(getTableColumns(table) as Record<string, Column>).filter(([key]) => !personal.includes(key)));
  const keyOf = new Map(Object.entries(columns).map(([key, col]) => [col.name, key]));
  const refs: Record<string, string> = {};
  const userColumns: string[] = [];
  for (const fk of config.foreignKeys) {
    const ref = fk.reference();
    const key = keyOf.get(ref.columns[0]!.name);
    if (!key) continue; // a personal column
    const target = getTableConfig(ref.foreignTable).name;
    if (target === "workspaces") continue;
    if (target === "users") userColumns.push(key);
    else refs[key] = target;
  }
  return { name: config.name, table, scope, columns, refs, userColumns, hasId: "id" in columns };
});
const INFO_BY_NAME = new Map(TABLE_INFO.map((t) => [t.name, t]));

export type BackupRow = Record<string, unknown>;
export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  workspace: {
    name: string;
    slug: string;
    settings: unknown;
    menuTitle: string | null;
    menuCurrency: string | null;
    // What the menu shows under drinks by default (docs/api/menu.md §7b);
    // left out (older files) = the defaults.
    menuShowMethod?: boolean;
    menuShowIngredients?: boolean;
    // The menu's branding (docs/api/menu.md §7b). The logos, like bean
    // photos, only go with their files (a .zip, photos/<id>.webp), in order.
    // Older files have one, menuLogoId.
    menuAccentColor?: string | null;
    menuTagline?: string | null;
    menuLogoIds?: string[] | null;
    menuLogoId?: string | null;
    isPublicMenuEnabled: boolean;
    // The workspace's own flavor wheel (docs/api/flavor-lexicon.md §2c);
    // null or left out = the built-in one.
    flavorLexicon?: FlavorLexicon | null;
    // Its research defaults and shared findings (docs/api/research.md §1f);
    // null or left out (older files) = none. People's own stay with them.
    research?: ResearchSettings | null;
  };
  // Each member's own items (F-SETTINGS-BACKUP); a restore applies only the
  // restorer's. Left out (By list files) = none.
  members?: BackupMember[];
  tables: Record<string, BackupRow[]>;
}
// null = none (charts, research) or every tab as built (layout).
export interface BackupMember {
  email: string;
  insightCharts: InsightChart[] | null;
  insightLayout: InsightLayout | null;
  research: UserResearch | null;
}

// Everything the workspace owns. Brews say who made them by email
// (brewedBy), since people aren't part of a backup.
export async function buildBackup(workspaceId: string, options: BackupOptions = {}): Promise<BackupFile> {
  const lexicon = await workspaceLexicon(workspaceId);
  // Read the defaults and their referenced rows in the same snapshot.
  return db.transaction((tx) => readBackup(tx, workspaceId, options, lexicon), { isolationLevel: "repeatable read", accessMode: "read only" });
}

type BackupTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function readBackup(tx: BackupTx, workspaceId: string, options: BackupOptions, lexicon: Awaited<ReturnType<typeof workspaceLexicon>>): Promise<BackupFile> {
  const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!ws) throw new Error(`Workspace ${workspaceId} not found`);

  const ids = new Map<string, string[]>();
  const tables: Record<string, BackupRow[]> = {};
  const emails = new Map<string, string | null>();
  for (const t of TABLE_INFO) {
    let rows: BackupRow[] = [];
    if (t.table === beanPhotos && !options.photos) {
      // left out: see BackupOptions.photos
    } else if (t.scope === "workspace") {
      rows = (await tx.select().from(t.table).where(eq(t.columns.workspaceId!, workspaceId))) as BackupRow[];
    } else {
      const parentIds = ids.get(t.refs[t.scope]!) ?? [];
      if (parentIds.length > 0) rows = (await tx.select().from(t.table).where(inArray(t.columns[t.scope]!, parentIds))) as BackupRow[];
    }
    // Only a written summary or a frozen year is worth keeping: the others are a notification's mark, or a job's state.
    if (t.table === recaps) rows = rows.filter((r) => r.status === "done" || r.figures != null);
    if (t.hasId) ids.set(t.name, rows.map((r) => r.id as string));
    for (const key of t.userColumns) {
      const missing = [...new Set(rows.map((r) => r[key] as string | null).filter((id): id is string => !!id && !emails.has(id)))];
      if (missing.length > 0) {
        for (const u of await tx.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, missing))) emails.set(u.id, u.email);
      }
    }
    const aiColumn = AI_REQUEST_COLUMNS[t.name];
    const personal = PERSONAL_COLUMNS[t.name] ?? [];
    tables[t.name] = rows.map(({ workspaceId: _ws, ...row }) => {
      if (aiColumn && options.aiRequests) row[aiColumn] = savedAiRequestSchema.safeParse(row[aiColumn]).data ?? null;
      else if (aiColumn) delete row[aiColumn];
      for (const key of personal) delete row[key];
      for (const key of t.userColumns) {
        const id = row[key] as string | null;
        delete row[key];
        row.brewedBy = id ? (emails.get(id) ?? null) : null;
      }
      return row;
    });
  }
  const members: BackupMember[] = await tx
    .select({ email: users.email, insightCharts: workspaceMembers.insightCharts, insightLayout: workspaceMembers.insightLayout, research: users.research })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId));
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    workspace: {
      name: ws.name,
      slug: ws.slug,
      settings: ws.settings ?? {},
      menuTitle: ws.menuTitle,
      menuCurrency: ws.menuCurrency,
      menuShowMethod: ws.menuShowMethod,
      menuShowIngredients: ws.menuShowIngredients,
      menuAccentColor: ws.menuAccentColor,
      menuTagline: ws.menuTagline,
      menuLogoIds: options.photos ? (ws.menuLogoIds ?? []) : [],
      isPublicMenuEnabled: ws.isPublicMenuEnabled,
      flavorLexicon: lexicon.custom ? lexicon.lexicon : null,
      research: ws.research,
    },
    members,
    tables,
  };
}

// ---- Checking a file ---------------------------------------------------------

export type Checked = { ok: true; file: BackupFile } | { ok: false; error: string };
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const DATE_STRING = /^\d{4}-\d{2}-\d{2}$/;

// The column types columnValue knows; a test checks every backed-up column
// has one of them.
export const COLUMN_TYPES = ["MySqlVarChar", "MySqlText", "MySqlInt", "MySqlDecimalNumber", "MySqlBoolean", "MySqlTimestamp", "MySqlDateString", "MySqlCustomColumn"];

// A value for a column, as the database would take it (dates as Date), or an error.
function columnValue(t: TableInfo, key: string, col: Column, value: unknown): { value: unknown } | { error: string } {
  if (value === null) return col.notNull ? { error: "is required" } : { value: null };
  const json = JSON_SCHEMAS[`${t.name}.${key}`];
  switch (col.columnType) {
    case "MySqlVarChar":
    case "MySqlText": {
      if (typeof value !== "string") return { error: "must be text" };
      const length = (col as Column & { length?: number }).length;
      if (length !== undefined && value.length > length) return { error: `must be at most ${length} characters` };
      const allowed = ENUMS[`${t.name}.${key}`];
      if (allowed && !allowed.includes(value)) return { error: `must be one of ${allowed.join(", ")}` };
      return { value };
    }
    case "MySqlInt":
      return typeof value === "number" && Number.isInteger(value) ? { value } : { error: "must be a whole number" };
    case "MySqlDecimalNumber":
      return typeof value === "number" && Number.isFinite(value) ? { value } : { error: "must be a number" };
    case "MySqlBoolean":
      return typeof value === "boolean" ? { value } : { error: "must be true or false" };
    case "MySqlTimestamp": {
      const date = typeof value === "string" ? new Date(value) : null;
      return date && !Number.isNaN(date.getTime()) ? { value: date } : { error: "must be a date and time" };
    }
    case "MySqlDateString":
      return typeof value === "string" && DATE_STRING.test(value) ? { value } : { error: "must be a date (YYYY-MM-DD)" };
    case "MySqlCustomColumn": {
      if (!json) return { value };
      const parsed = json.safeParse(value);
      return parsed.success ? { value: parsed.data } : { error: parsed.error.issues[0]?.message ?? "is not valid" };
    }
    default:
      return { error: `has an unsupported type (${col.columnType})` };
  }
}

// The whole file, before anything is written: shape, version, every table
// and column known, values of the right type, and every reference pointing
// at a row in the file. The first problem is reported.
export function checkBackup(input: unknown): Checked {
  if (!isObject(input) || input.format !== BACKUP_FORMAT) return { ok: false, error: "backup: not a Barista backup file" };
  if (typeof input.version !== "number" || !Number.isInteger(input.version) || input.version < 1) return { ok: false, error: "backup.version: missing" };
  if (input.version > BACKUP_VERSION) return { ok: false, error: "backup.version: made by a newer version of the app; update this server first" };
  let file = input as unknown as BackupFile;
  for (let v = file.version; v < BACKUP_VERSION; v++) file = UPGRADES[v]!(file);

  const ws = file.workspace;
  if (!isObject(ws)) return { ok: false, error: "backup.workspace: missing" };
  const settings = workspaceSettingsObject.safeParse(ws.settings ?? {});
  if (!settings.success) return { ok: false, error: `backup.workspace.settings: ${settings.error.issues[0]?.message ?? "not valid"}` };
  if (ws.menuTitle != null && (typeof ws.menuTitle !== "string" || ws.menuTitle.length > 255)) return { ok: false, error: "backup.workspace.menuTitle: not valid" };
  if (ws.menuCurrency != null && (typeof ws.menuCurrency !== "string" || !/^[A-Z]{3}$/.test(ws.menuCurrency))) return { ok: false, error: "backup.workspace.menuCurrency: not valid" };
  if (ws.menuAccentColor != null && (typeof ws.menuAccentColor !== "string" || !/^#[0-9a-f]{6}$/.test(ws.menuAccentColor))) return { ok: false, error: "backup.workspace.menuAccentColor: not valid" };
  if (ws.menuTagline != null && (typeof ws.menuTagline !== "string" || ws.menuTagline.length > 255)) return { ok: false, error: "backup.workspace.menuTagline: not valid" };
  const isPhotoId = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);
  if (ws.menuLogoId != null && !isPhotoId(ws.menuLogoId)) return { ok: false, error: "backup.workspace.menuLogoId: not valid" };
  if (
    ws.menuLogoIds != null &&
    (!Array.isArray(ws.menuLogoIds) || ws.menuLogoIds.length > MAX_MENU_LOGOS || !ws.menuLogoIds.every(isPhotoId) || new Set(ws.menuLogoIds).size !== ws.menuLogoIds.length)
  )
    return { ok: false, error: "backup.workspace.menuLogoIds: not valid" };
  for (const key of ["menuShowMethod", "menuShowIngredients"] as const) {
    if (ws[key] != null && typeof ws[key] !== "boolean") return { ok: false, error: `backup.workspace.${key}: not valid` };
  }
  let flavorLexicon: FlavorLexicon | null = null;
  if (ws.flavorLexicon != null) {
    const parsed = parseLexicon(ws.flavorLexicon);
    if (!parsed.ok) return { ok: false, error: `backup.workspace.flavorLexicon.${parsed.error}` };
    flavorLexicon = parsed.lexicon;
  }
  if (!isObject(file.tables)) return { ok: false, error: "backup.tables: missing" };
  for (const name of Object.keys(file.tables)) if (!INFO_BY_NAME.has(name)) return { ok: false, error: `tables.${name}: not a table a backup has` };

  const ids = new Map<string, Set<string>>();
  const tables: Record<string, BackupRow[]> = {};
  const fileRecipes: unknown = file.tables.recipes;
  const recipeStyleOf = new Map<string, string | null>();
  if (Array.isArray(fileRecipes))
    for (const r of fileRecipes) if (isObject(r) && typeof r.id === "string") recipeStyleOf.set(r.id, typeof r.styleId === "string" ? r.styleId : null);
  for (const t of TABLE_INFO) {
    const rows = file.tables[t.name] ?? [];
    if (!Array.isArray(rows)) return { ok: false, error: `tables.${t.name}: must be a list` };
    const seen = new Set<string>();
    const checked: BackupRow[] = [];
    for (const [i, raw] of rows.entries()) {
      const at = `tables.${t.name}[${i}]`;
      if (!isObject(raw)) return { ok: false, error: `${at}: must be an object` };
      // Brews from before they kept their style (migration 0118) take their
      // recipe's, as the migration did (docs/api/brew-logs.md §6).
      if (t.name === "brew_logs" && !("styleId" in raw)) raw.styleId = typeof raw.recipeId === "string" ? (recipeStyleOf.get(raw.recipeId) ?? null) : null;
      // Picks saved before labels were (migration 0085) take the built-in wheel's.
      if (t.name === "brew_log_flavors" && raw.label === undefined && typeof raw.flavorKey === "string") {
        raw.label = (FLAVORS as Record<string, string>)[raw.flavorKey] ?? raw.flavorKey;
      }
      const row: BackupRow = {};
      for (const [key, value] of Object.entries(raw)) {
        if (key === "brewedBy" && t.userColumns.length > 0) {
          if (value !== null && typeof value !== "string") return { ok: false, error: `${at}.brewedBy: must be an email or null` };
          // A recap is personal: restore keeps only the restorer's own (insertBackup).
          if (t.table === recaps) row.brewedBy = value;
          continue; // kept in the file only; restored brews are the restorer's
        }
        const col = t.columns[key];
        if (!col || key === "workspaceId" || t.userColumns.includes(key)) return { ok: false, error: `${at}.${key}: not a column a backup has` };
        const v = columnValue(t, key, col, value);
        if ("error" in v) return { ok: false, error: `${at}.${key}: ${v.error}` };
        row[key] = v.value;
      }
      for (const [key, col] of Object.entries(t.columns)) {
        if (key === "workspaceId" || t.userColumns.includes(key) || key in row) continue;
        if (col.notNull && !col.hasDefault) return { ok: false, error: `${at}.${key}: is required` };
      }
      if (t.table === containers) {
        const parsed = containerInputSchema.safeParse(row);
        if (!parsed.success) {
          const issue = parsed.error.issues[0]!;
          return { ok: false, error: `${at}.${issue.path.join(".")}: ${issue.message}` };
        }
        Object.assign(row, parsed.data);
      }
      // SEC-62: a bean's website is a link people click. SEC-63: a brew in the future would always count as "recent".
      if (t.name === "beans" && typeof row.website === "string" && !/^https?:\/\//i.test(row.website)) return { ok: false, error: `${at}.website: must start with http:// or https://` };
      if (t.name === "brew_logs" && row.timestamp instanceof Date && row.timestamp.getTime() > Date.now() + 86_400_000) return { ok: false, error: `${at}.timestamp: is in the future` };
      if (t.hasId) {
        const id = row.id as string;
        if (seen.has(id)) return { ok: false, error: `${at}.id: appears twice` };
        seen.add(id);
      }
      // References point at rows above (or, for a parent drink, this table).
      for (const [key, target] of Object.entries(t.refs)) {
        const ref = row[key];
        if (ref == null || target === t.name) continue;
        if (!ids.get(target)?.has(ref as string)) return { ok: false, error: `${at}.${key}: not in the file` };
      }
      checked.push(row);
    }
    for (const [key, target] of Object.entries(t.refs)) {
      if (target !== t.name) continue;
      for (const [i, row] of checked.entries()) {
        if (row[key] != null && !seen.has(row[key] as string)) return { ok: false, error: `tables.${t.name}[${i}].${key}: not in the file` };
      }
    }
    if (t.hasId) ids.set(t.name, seen);
    tables[t.name] = checked;
  }
  for (const state of DEFAULT_CONTAINER_STATES) {
    const id = settings.data.defaultContainers?.[state];
    if (id != null && !ids.get("containers")?.has(id)) {
      return { ok: false, error: `backup.workspace.settings.defaultContainers.${state}: not in the file` };
    }
  }
  let research: ResearchSettings | null = null;
  if (ws.research != null) {
    research = checkStoredResearch(ws.research);
    if (!research) return { ok: false, error: "backup.workspace.research: not valid" };
  }
  const fileMembers: unknown = file.members ?? [];
  if (!Array.isArray(fileMembers)) return { ok: false, error: "backup.members: must be a list" };
  const members: BackupMember[] = [];
  for (const [i, raw] of fileMembers.entries()) {
    const at = `backup.members[${i}]`;
    if (!isObject(raw)) return { ok: false, error: `${at}: must be an object` };
    const unknownKey = Object.keys(raw).find((k) => !MEMBER_FIELDS.includes(k));
    if (unknownKey) return { ok: false, error: `${at}.${unknownKey}: not a field a backup has` };
    if (typeof raw.email !== "string" || raw.email.length > 255) return { ok: false, error: `${at}.email: not valid` };
    const entry: Record<string, unknown> = { email: raw.email };
    for (const [key, schema] of Object.entries(MEMBER_JSON)) {
      const parsed = schema.safeParse(raw[key] ?? null);
      if (!parsed.success) return { ok: false, error: `${at}.${key}: not valid` };
      entry[key] = parsed.data;
    }
    members.push(entry as unknown as BackupMember);
  }
  return { ok: true, file: { ...file, workspace: { ...ws, settings: settings.data, flavorLexicon, research }, members, tables } };
}

// ---- Restoring -------------------------------------------------------------

const CHUNK = 500;

// Into a new workspace, owned by ownerId: no default lists (the file has the
// workspace's own), the public menu off, and every brew the owner's.
// photos: a zip's files by their id in the file (backupZip.ts). A
// bean_photos row without a valid file is left out, so a JSON file restores
// with no photos; the files are written before the commit, and removed if
// the restore fails. researchSkipped: the restorer's entry had research but
// theirs was kept (SETTINGS-BACKUP-2a).
export async function restoreBackup(
  input: BackupFile,
  target: { name: string; slug: string; ownerId: string },
  photos: ReadonlyMap<string, Buffer> = new Map(),
): Promise<{ workspaceId: string; researchSkipped: boolean }> {
  const workspaceId = randomUUID();
  const photoRows: BackupRow[] = [];
  const clean = new Map<string, Buffer>(); // what is stored: the checked bytes, not the entry as given
  for (const row of input.tables.bean_photos ?? []) {
    const data = photos.get(row.id as string);
    const checked = data && (await checkStoredPhoto(data));
    if (checked) {
      clean.set(row.id as string, checked.data);
      photoRows.push({ ...row, width: checked.width, height: checked.height });
    }
  }
  // The menu logos, likewise only with a valid file, in order.
  const logoIds: string[] = [];
  for (const id of input.workspace.menuLogoIds ?? (input.workspace.menuLogoId ? [input.workspace.menuLogoId] : [])) {
    const data = photos.get(id);
    const checked = data && (await checkStoredPhoto(data));
    if (checked) {
      clean.set(id, checked.data);
      logoIds.push(id);
    }
  }
  const file: BackupFile = {
    ...input,
    workspace: { ...input.workspace, menuLogoIds: logoIds, menuLogoId: null },
    tables: { ...input.tables, bean_photos: photoRows },
  };
  try {
    return { workspaceId, researchSkipped: await insertBackup(file, target, workspaceId, clean) };
  } catch (err) {
    await removeWorkspacePhotos(workspaceId);
    throw err;
  }
}

async function insertBackup(
  file: BackupFile,
  target: { name: string; slug: string; ownerId: string },
  workspaceId: string,
  photos: ReadonlyMap<string, Buffer>,
): Promise<boolean> {
  // New ids, like every restored photo.
  const logos = (file.workspace.menuLogoIds ?? []).map((old) => ({ old, id: randomUUID() }));
  const settings = file.workspace.settings as Partial<WorkspaceSettings>;
  return db.transaction(async (tx) => {
    await tx.insert(workspaces).values({
      id: workspaceId,
      name: target.name,
      slug: target.slug,
      settings,
      menuTitle: file.workspace.menuTitle,
      menuCurrency: file.workspace.menuCurrency,
      ...(file.workspace.menuShowMethod != null ? { menuShowMethod: file.workspace.menuShowMethod } : {}),
      ...(file.workspace.menuShowIngredients != null ? { menuShowIngredients: file.workspace.menuShowIngredients } : {}),
      menuAccentColor: file.workspace.menuAccentColor ?? null,
      menuTagline: file.workspace.menuTagline ?? null,
      menuLogoIds: logos.length ? logos.map((l) => l.id) : null,
      isPublicMenuEnabled: false,
      research: file.workspace.research ?? null,
    });
    // A recap summary and a members entry are the restorer's own
    // (docs/api/recaps.md §11c, backup.md §2b): other people's are left out,
    // as everything restored becomes the owner's.
    const [owner] = await tx.select({ email: users.email }).from(users).where(eq(users.id, target.ownerId));
    const ownEmail = owner?.email.toLowerCase();
    const mine = file.members?.find((m) => m.email.toLowerCase() === ownEmail);
    await tx.insert(workspaceMembers).values({ userId: target.ownerId, workspaceId, role: "owner", insightCharts: mine?.insightCharts ?? null, insightLayout: mine?.insightLayout ?? null });
    // Research is account-wide: only filled in when they have none (SETTINGS-BACKUP-2a).
    let researchSkipped = false;
    if (mine?.research) {
      const [result] = await tx.update(users).set({ research: mine.research }).where(and(eq(users.id, target.ownerId), isNull(users.research)));
      researchSkipped = result.affectedRows === 0;
    }
    const lexicon = file.workspace.flavorLexicon;
    if (lexicon) await tx.insert(flavorLexicons).values({ workspaceId, name: lexicon.name, flavors: lexicon.flavors });

    const newIds = new Map<string, Map<string, string>>();
    for (const t of TABLE_INFO) {
      let rows = file.tables[t.name] ?? [];
      if (t.table === recaps) {
        rows = rows
          .filter((r) => typeof r.brewedBy === "string" && r.brewedBy.toLowerCase() === ownEmail)
          .map(({ brewedBy: _by, ...r }) => r);
      }
      const map = new Map<string, string>();
      if (t.hasId) for (const row of rows) map.set(row.id as string, randomUUID());
      newIds.set(t.name, map);
      const later: Array<{ id: string; key: string; ref: string }> = []; // references to this table itself
      const values = rows.map((row) => {
        const out: BackupRow = { ...row };
        if (t.hasId) out.id = map.get(row.id as string);
        if ("workspaceId" in t.columns) out.workspaceId = workspaceId;
        for (const key of t.userColumns) out[key] = target.ownerId;
        // Only a resting bean has someone to remind (docs/api/beans.md §4, "Resting").
        if (t.table === beans && out.restingUntil == null) out.restingBy = null;
        for (const [key, refTable] of Object.entries(t.refs)) {
          const old = row[key] as string | null | undefined;
          if (old == null) continue;
          if (refTable === t.name) {
            later.push({ id: out.id as string, key, ref: map.get(old)! });
            out[key] = null;
          } else out[key] = newIds.get(refTable)!.get(old)!;
        }
        return out;
      });
      for (let i = 0; i < values.length; i += CHUNK) await tx.insert(t.table).values(values.slice(i, i + CHUNK));
      for (const { id, key, ref } of later) await tx.update(t.table).set({ [key]: ref }).where(eq(t.columns.id!, id));
    }
    if (settings.defaultContainers) {
      const defaults = { ...settings.defaultContainers };
      const containerIds = newIds.get("containers")!;
      for (const state of DEFAULT_CONTAINER_STATES) {
        const old = defaults[state];
        if (old != null) defaults[state] = containerIds.get(old)!;
      }
      await tx.update(workspaces).set({ settings: { ...settings, defaultContainers: defaults } }).where(eq(workspaces.id, workspaceId));
    }
    for (const row of file.tables.bean_photos ?? []) {
      await writePhotoFile(workspaceId, newIds.get("bean_photos")!.get(row.id as string)!, photos.get(row.id as string)!);
    }
    for (const l of logos) await writePhotoFile(workspaceId, l.id, photos.get(l.old)!);
    return researchSkipped;
  });
}
