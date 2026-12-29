// Turns an older workspace backup file into the current shape, one version at
// a time (docs/api/backup.md §2b, versions). checkBackup (backup.ts) runs
// UPGRADES[v] for each version from the file's up to BACKUP_VERSION, then
// checks the result.
import { movePourTemp, scalesByDefault } from "@barista/shared/brew";
import type { BackupFile } from "./backup.js";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const UPGRADES: Record<number, (file: BackupFile) => BackupFile> = {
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
  // 8: a pour temp only on steps that pour (migration 0154); on the others it
  // moves to an empty kettle setting, and on espresso it goes.
  7: (file) => {
    const rows = (name: string) => (Array.isArray(file.tables?.[name]) ? file.tables[name].filter(isObject) : []);
    const espressoBrewers = new Set(rows("brewers").flatMap((b) => (b.kind === "espresso" ? [b.id] : [])));
    const espressoRecipes = new Set(rows("recipes").flatMap((r) => (espressoBrewers.has(r.brewerId) ? [r.id] : [])));
    return {
      ...file,
      version: 8,
      tables: {
        ...file.tables,
        ...(Array.isArray(file.tables?.recipe_steps)
          ? {
              recipe_steps: file.tables.recipe_steps.map((r) =>
                // The values are checked after the upgrades, by checkBackup.
                isObject(r) && typeof r.stepType === "string" ? movePourTemp(r as { stepType: string }, espressoRecipes.has(r.recipeId)) : r,
              ),
            }
          : {}),
      },
    };
  },
  // 9: each step temp fixed, or an offset from the recipe's target (migration
  // 0155): offsets where the whole recipe followed. Brews' recipe copies stay
  // as they were (RecipeCopy).
  8: (file) => {
    const targets = new Map<unknown, number>();
    const withOffsets = (r: Record<string, unknown>) => {
      const target = targets.get(r.recipeId);
      if (target === undefined) return r;
      const row = { ...r };
      for (const [fixed, offset] of [["targetTempC", "tempOffsetC"], ["kettleSetC", "kettleOffsetC"]] as const) {
        const temp = row[fixed];
        if (typeof temp === "number") Object.assign(row, { [fixed]: null, [offset]: Math.round((temp - target) * 100) / 100 });
      }
      return row;
    };
    return {
      ...file,
      version: 9,
      tables: {
        ...file.tables,
        // Before the steps: withOffsets reads the targets found here.
        ...(Array.isArray(file.tables?.recipes)
          ? {
              recipes: file.tables.recipes.map((r) => {
                if (!isObject(r)) return r;
                const { stepTempsFollowBrew, ...row } = r;
                if (stepTempsFollowBrew === true && typeof r.targetTempC === "number") targets.set(r.id, r.targetTempC);
                return row;
              }),
            }
          : {}),
        ...(Array.isArray(file.tables?.recipe_steps) ? { recipe_steps: file.tables.recipe_steps.map((r) => (isObject(r) ? withOffsets(r) : r)) } : {}),
      },
    };
  },
};
const OLD_BEAN_SOURCES: Record<string, string> = { bean: "bag", beanRecipe: "bagRecipe", beanBrewer: "bagBrewer" };
const bagSource = (source: unknown): unknown => (typeof source === "string" ? (OLD_BEAN_SOURCES[source] ?? source) : source);
