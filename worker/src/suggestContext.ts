// What "Suggest parameters" sends (docs/api/analysis.md §8b,
// docs/api/llm-contract.md §9b): the brew about to be made (bean, recipe,
// brewer, grinder) and up to maxBrews earlier brews from the chosen source,
// newest first, each with its latest analysis.
import {
  beans,
  brewers,
  brewLogs,
  grinders,
  llmAnalyses,
  recipes,
  recipeStyles,
  type AlternativeKind,
  type Brewer,
  type MethodKind,
  type ParameterSuggestion,
  type SuggestMatch,
  type SuggestSource,
  workspaces,
} from "@barista/shared/schema";
import { summarizeHistory, type BrewHistory } from "@barista/shared/brewHistory";
import { and, asc, desc, eq, getTableColumns, gt, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { settingsZone } from "./zone.js";
import {
  drinksServed,
  loadBean,
  loadRecipe,
  marksFor,
  sameCoffeeIds,
  problemsFor,
  flavorsFor,
  servingsFor,
  scaledToBrew,
  selectBrews,
  summarize,
  toolsFor,
  withJoins,
  type BrewContext,
  type BrewSummary,
  type GrinderInfo,
  type LoadedBean,
  type StyleInfo,
} from "./context.js";
import { db } from "./db.js";
import { dialColumns, grinderColumns, unitOf, usableSetting } from "./equipment.js";
import { localBrewDate } from "./localDate.js";
import { effectiveRoastAge } from "@barista/shared/roastAge";
import type { AiDetail } from "@barista/shared/aiDetails";
import type { BrewProfile } from "@barista/shared/brewProfile";
import { loadPreferences, type PreferencesInput } from "./preferences.js";
import { experimentResultLines } from "./experiments.js";
import { loadBrewProfile } from "./brewProfile.js";
import { withLearnedMove } from "./usualMove.js";
import { grindUnknown } from "./prompt.js";
import { typicalGrindFor, type TypicalGrind } from "./typicalGrind.js";
import { countsAsBrew } from "@barista/shared/statsRows";
import { hasTurns } from "@barista/shared/grindDial";

// The brewer chosen; the controls only matter for an espresso machine.
export type BrewerInfo = Pick<Brewer, "name" | "kind" | "preinfusion" | "flowControl" | "pressureControl">;

// The advice given after an earlier brew: a later brew shows whether it helped.
export interface PastAnalysis {
  reasoning: string;
  nextStep: string | null;
  confidence: string | null;
  suggestedGrindDelta: string;
  suggestedTempDelta: number;
  suggestedRpmDelta: number | null;
  suggestedDoseDelta: number | null;
  suggestedYieldDelta: number | null;
  helpful: boolean | null; // the barista's 👍 / 👎
}

export interface SuggestBrew extends BrewSummary {
  sameBag: boolean; // this exact bean
  sameBean: boolean; // this coffee (roaster and name), any bag
  sameRecipe: boolean;
  sameGrinder: boolean;
  bean: BrewContext["bean"] | null; // another bag's or bean's brew: which one; null for this bag
  analysis: PastAnalysis | null;
  match: SuggestMatch | null; // best match's tier; null for an explicit source
}

// The batch about to be brewed: the barista's choice, which the AI keeps
// (it suggests a ratio). Filter: dose, hot water and ice; espresso: dose and
// shot weight. ratio is (water + ice) / dose, or shot weight / dose.
export interface SuggestBatch {
  doseGrams: number | null;
  waterGrams: number | null;
  iceGrams: number | null;
  yieldGrams: number | null;
  ratio: number | null;
}

// What else it may suggest (the kinds asked): the workspace's active
// recipes and brewers other than this one, and its other beans with weight
// left. ref is what the AI answers with ("r1"); id is matched back from it
// and not sent.
export interface RecipeOption {
  ref: string;
  id: string;
  name: string;
  brewer: string;
  methodKind: MethodKind;
  style: StyleInfo | null;
  targetDoseGrams: number;
  targetWaterGrams: number | null;
  targetIceGrams: number | null;
  expectedYieldGrams: number | null;
  targetTempC: number | null;
}
export interface BrewerOption {
  ref: string;
  id: string;
  name: string;
  kind: MethodKind;
}
export interface BeanOption {
  ref: string;
  id: string;
  bean: BrewContext["bean"];
  roastAgeDays: number | null; // today, as for this bean
  gramsLeft: number;
}
export interface SuggestOptions {
  recipes?: RecipeOption[];
  brewers?: BrewerOption[];
  beans?: BeanOption[];
}
// At most this many of each kind, so a big workspace stays affordable.
export const MAX_OPTIONS = 30;

export interface SuggestContext {
  source: SuggestSource;
  batch: SuggestBatch;
  bean: BrewContext["bean"];
  // The bean's effective age today (days since roasting minus days frozen).
  roastAgeDays: number | null;
  daysFrozen: number | null;
  recipe: BrewContext["recipe"];
  brewer: BrewerInfo | null;
  grinder: GrinderInfo | null;
  typicalGrind: TypicalGrind | null; // only for a recipe with no setting for the grinder (grindUnknown)
  history: BrewHistory; // the coffee's brews, counted (@barista/shared/brewHistory)
  brews: SuggestBrew[];
  options: SuggestOptions; // empty when no alternatives were asked for
  profile: BrewProfile | null; // the asker's running figures (worker/src/brewProfile.ts)
  preferences: PreferencesInput | null; // the asker's learned ones and latest votes (worker/src/preferences.ts)
  experiments: string[] | null; // the asker's finished experiments as lines (worker/src/experiments.ts)
  ratingScale: "0.5-5";
}

export type SuggestRequest = Pick<
  ParameterSuggestion,
  "beanId" | "recipeId" | "brewerId" | "grinderId" | "requestedBy" | "source" | "maxBrews" | "batchDoseGrams" | "batchWaterGrams" | "batchIceGrams" | "batchYieldGrams" | "alternativesAsked" | "onlyMine"
>;

// The batch asked with, else (none sent) the recipe's targets.
function batchFor(r: SuggestRequest, recipe: BrewContext["recipe"], espresso: boolean): SuggestBatch {
  const asked = [r.batchDoseGrams, r.batchWaterGrams, r.batchIceGrams, r.batchYieldGrams].some((x) => x !== null);
  const dose = asked ? r.batchDoseGrams : (recipe?.targetDoseGrams ?? null);
  const water = espresso ? null : asked ? r.batchWaterGrams : (recipe?.targetWaterGrams ?? null);
  const ice = espresso ? null : asked ? r.batchIceGrams : (recipe?.targetIceGrams ?? null);
  const shot = !espresso ? null : asked ? r.batchYieldGrams : (recipe?.expectedYieldGrams ?? null);
  const out = espresso ? shot : water === null ? null : water + (ice ?? 0);
  return {
    doseGrams: dose,
    waterGrams: water,
    iceGrams: ice,
    yieldGrams: shot,
    ratio: dose && out ? Math.round((out / dose) * 100) / 100 : null,
  };
}

// Which earlier brews each source picks, or null when it can't (its recipe
// or brewer was deleted since): then no brews are sent. coffee: the bags of
// this bean's coffee (sameCoffeeIds).
function sourceFilter(r: SuggestRequest, coffee: readonly string[]): SQL | null {
  const bag = eq(brewLogs.beanId, r.beanId);
  const bean = inArray(brewLogs.beanId, [...coffee]);
  const recipe = r.recipeId ? eq(brewLogs.recipeId, r.recipeId) : null;
  const brewer = r.brewerId ? eq(brewLogs.brewerId, r.brewerId) : null;
  switch (r.source) {
    case "bag":
      return bag;
    case "bagRecipe":
      return recipe && and(bag, recipe)!;
    case "bagBrewer":
      return brewer && and(bag, brewer)!;
    case "bean":
      return bean;
    case "beanRecipe":
      return recipe && and(bean, recipe)!;
    case "beanBrewer":
      return brewer && and(bean, brewer)!;
    case "brewer":
      return brewer;
    case "recipe":
      return recipe;
    case "auto":
      return null; // tier by tier: bestMatchTiers
  }
}

// Other coffees like this one: the same roast level and process (each when
// known; neither known, none), the same country first. Ids by rank.
async function similarBeanIds(workspaceId: string, beanId: string, coffee: readonly string[]): Promise<string[][]> {
  const [t] = await db.select({ roastLevel: beans.roastLevel, processId: beans.processId, country: beans.country }).from(beans).where(eq(beans.id, beanId));
  if (!t || (!t.roastLevel && !t.processId)) return [];
  const rows = await db
    .select({ id: beans.id, country: beans.country })
    .from(beans)
    .where(
      and(
        eq(beans.workspaceId, workspaceId),
        t.roastLevel ? eq(beans.roastLevel, t.roastLevel) : undefined,
        t.processId ? eq(beans.processId, t.processId) : undefined,
        coffee.length ? sql`${beans.id} NOT IN (${sql.join([...coffee].map((id) => sql`${id}`), sql`, `)})` : undefined,
      ),
    );
  const country = t.country?.trim().toLowerCase() || null;
  const same = rows.filter((x) => country && x.country?.trim().toLowerCase() === country).map((x) => x.id);
  const other = rows.filter((x) => !same.includes(x.id)).map((x) => x.id);
  return [same, other].filter((ids) => ids.length > 0);
}

// Best match's tiers (docs/api/analysis.md §8b), nearest first, each a
// filter; similar beans may be two (the same country first).
async function bestMatchTiers(r: SuggestRequest, workspaceId: string, coffee: readonly string[]): Promise<Array<{ match: SuggestMatch; filter: SQL }>> {
  const bag = eq(brewLogs.beanId, r.beanId);
  const bean = inArray(brewLogs.beanId, [...coffee]);
  const recipe = r.recipeId ? eq(brewLogs.recipeId, r.recipeId) : null;
  const brewer = r.brewerId ? eq(brewLogs.brewerId, r.brewerId) : null;
  const method = recipe && brewer ? or(recipe, brewer)! : (recipe ?? brewer);
  const tiers: Array<{ match: SuggestMatch; filter: SQL }> = [];
  if (recipe) tiers.push({ match: "bagRecipe", filter: and(bag, recipe)! }, { match: "beanRecipe", filter: and(bean, recipe)! });
  if (brewer) tiers.push({ match: "beanBrewer", filter: and(bean, brewer)! });
  tiers.push({ match: "bean", filter: bean });
  for (const ids of await similarBeanIds(workspaceId, r.beanId, coffee)) {
    const similar = inArray(brewLogs.beanId, ids);
    tiers.push({ match: "similarBean", filter: method ? and(similar, method)! : similar });
  }
  if (method) tiers.push({ match: "method", filter: method });
  return tiers;
}

// Each brew's latest analysis.
async function latestAnalyses(brewLogIds: string[]): Promise<Map<string, PastAnalysis>> {
  if (brewLogIds.length === 0) return new Map();
  const { request: _sent, ...columns } = getTableColumns(llmAnalyses); // what was sent isn't needed
  const rows = await db.select(columns).from(llmAnalyses).where(inArray(llmAnalyses.brewLogId, brewLogIds)).orderBy(desc(llmAnalyses.createdAt), desc(llmAnalyses.id));
  const byLog = new Map<string, PastAnalysis>();
  for (const a of rows) {
    if (byLog.has(a.brewLogId)) continue;
    byLog.set(a.brewLogId, {
      reasoning: a.reasoning,
      nextStep: a.nextStep,
      confidence: a.confidence,
      suggestedGrindDelta: a.suggestedGrindDelta,
      suggestedTempDelta: a.suggestedTempDelta,
      suggestedRpmDelta: a.suggestedRpmDelta,
      suggestedDoseDelta: a.suggestedDoseDelta,
      suggestedYieldDelta: a.suggestedYieldDelta,
      helpful: a.helpful,
    });
  }
  return byLog;
}

// The other recipes, brewers and beans the AI may suggest, for the kinds asked.
async function loadOptions(r: SuggestRequest, workspaceId: string, kinds: readonly AlternativeKind[], today: string): Promise<SuggestOptions> {
  const options: SuggestOptions = {};
  if (kinds.includes("recipe")) {
    const rows = await db
      .select({
        id: recipes.id,
        name: recipes.name,
        brewer: brewers.name,
        methodKind: brewers.kind,
        style: { name: recipeStyles.name, brewsLike: recipeStyles.brewsLike },
        targetDoseGrams: recipes.targetDoseGrams,
        targetWaterGrams: recipes.targetWaterGrams,
        targetIceGrams: recipes.targetIceGrams,
        expectedYieldGrams: recipes.expectedYieldGrams,
        targetTempC: recipes.targetTempC,
      })
      .from(recipes)
      .innerJoin(brewers, eq(recipes.brewerId, brewers.id))
      .leftJoin(recipeStyles, eq(recipes.styleId, recipeStyles.id))
      .where(and(eq(recipes.workspaceId, workspaceId), isNull(recipes.archivedAt), isNull(brewers.archivedAt), r.recipeId ? ne(recipes.id, r.recipeId) : undefined))
      .orderBy(asc(brewers.name), asc(recipes.name))
      .limit(MAX_OPTIONS);
    options.recipes = rows.map((x, i) => ({ ref: `r${i + 1}`, ...x, style: x.style?.name ? x.style : null }));
  }
  if (kinds.includes("brewer")) {
    // Only brewers with a recipe to brew with.
    const rows = await db
      .selectDistinct({ id: brewers.id, name: brewers.name, kind: brewers.kind })
      .from(brewers)
      .innerJoin(recipes, and(eq(recipes.brewerId, brewers.id), isNull(recipes.archivedAt)))
      .where(and(eq(brewers.workspaceId, workspaceId), isNull(brewers.archivedAt), r.brewerId ? ne(brewers.id, r.brewerId) : undefined))
      .orderBy(asc(brewers.name))
      .limit(MAX_OPTIONS);
    options.brewers = rows.map((x, i) => ({ ref: `b${i + 1}`, ...x }));
  }
  if (kinds.includes("bean")) {
    const rows = await db
      .select({ id: beans.id, gramsLeft: beans.inventoryWeightGrams })
      .from(beans)
      .where(and(eq(beans.workspaceId, workspaceId), isNull(beans.archivedAt), gt(beans.inventoryWeightGrams, 0), ne(beans.id, r.beanId)))
      .orderBy(desc(beans.roastDate), asc(beans.id))
      .limit(MAX_OPTIONS);
    const loaded = await Promise.all(rows.map((x) => loadBean(x.id)));
    options.beans = rows.flatMap((x, i) => {
      const b = loaded[i];
      if (!b) return [];
      const age = b.roastDate ? effectiveRoastAge(b.roastDate.toISOString(), b.freezes, today) : null;
      return [{ ref: `n${i + 1}`, id: x.id, bean: b.info, roastAgeDays: age?.ageDays ?? null, gramsLeft: x.gramsLeft }];
    });
  }
  return options;
}

// Only mine: the asker's own brews (none once their account is gone).
const mineOnly = (r: SuggestRequest): SQL | undefined => (r.onlyMine ? (r.requestedBy ? eq(brewLogs.userId, r.requestedBy) : sql`FALSE`) : undefined);

type BrewRow = Awaited<ReturnType<ReturnType<typeof selectBrews>["where"]>>[number];

// The earlier brews to send, newest first: an explicit source's, or best
// match's tier by tier, each only filling what's left of maxBrews (a brew
// once, in its nearest tier). null filter: the source can't pick (its
// recipe or brewer was deleted), so none.
async function pickBrews(
  r: SuggestRequest,
  coffee: readonly string[],
  filter: SQL | null,
  options: { ratedOnly?: boolean; before?: Date },
): Promise<Array<{ row: BrewRow; match: SuggestMatch | null }>> {
  const query = (where: SQL, limit: number, except: readonly string[]) =>
    selectBrews()
      .where(
        and(
          where,
          eq(brewLogs.steeping, false), // a cold brew still steeping has no result yet
          countsAsBrew, // experiment cups aren't history to build on (docs/api/experiments.md §6d)
          options.ratedOnly ? or(isNotNull(brewLogs.rating), isNotNull(brewLogs.drinkRating)) : undefined,
          options.before ? lt(brewLogs.timestamp, options.before) : undefined,
          mineOnly(r),
          except.length ? sql`${brewLogs.id} NOT IN (${sql.join(except.map((id) => sql`${id}`), sql`, `)})` : undefined,
        ),
      )
      .orderBy(desc(brewLogs.timestamp), desc(brewLogs.id))
      .limit(limit);
  if (r.source !== "auto") return filter ? (await query(filter, r.maxBrews, [])).map((row) => ({ row, match: null })) : [];

  const [b] = await db.select({ workspaceId: beans.workspaceId }).from(beans).where(eq(beans.id, r.beanId));
  if (!b) return [];
  const picked: Array<{ row: BrewRow; match: SuggestMatch | null }> = [];
  for (const tier of await bestMatchTiers(r, b.workspaceId, coffee)) {
    const left = r.maxBrews - picked.length;
    if (left <= 0) break;
    const rows = await query(tier.filter, left, picked.map((p) => p.row.brew.id));
    picked.push(...rows.map((row) => ({ row, match: tier.match })));
  }
  // Newest first overall, as an explicit source sends them; match says the tier.
  return picked.sort((x, y) => y.row.brew.timestamp.getTime() - x.row.brew.timestamp.getTime() || (x.row.brew.id < y.row.brew.id ? 1 : -1));
}

// The coffee's brews counted, as the history panel shows them
// (docs/api/analysis.md §8b, "suggest-history").
async function loadHistory(r: SuggestRequest, coffee: readonly string[], before: Date | undefined): Promise<BrewHistory> {
  const rows = await db
    .select({
      at: brewLogs.timestamp,
      rating: brewLogs.rating,
      recipeId: brewLogs.recipeId,
      recipe: recipes.name,
      brewerId: brewLogs.brewerId,
      brewer: brewers.name,
      grindSetting: brewLogs.actualGrindSetting,
      grinder: grinders.name,
      grinderDial: dialColumns,
      tempC: brewLogs.actualTempC,
    })
    .from(brewLogs)
    .leftJoin(recipes, eq(recipes.id, brewLogs.recipeId))
    .leftJoin(brewers, eq(brewers.id, brewLogs.brewerId))
    .leftJoin(grinders, eq(grinders.id, brewLogs.grinderId))
    .where(and(inArray(brewLogs.beanId, [...coffee]), eq(brewLogs.steeping, false), countsAsBrew, before ? lt(brewLogs.timestamp, before) : undefined, mineOnly(r)));
  return summarizeHistory(
    rows.map((x) => ({ ...x, at: x.at.toISOString(), grindSetting: usableSetting(x.grinderDial, x.grindSetting) })),
    { recipeId: r.recipeId, brewerId: r.brewerId },
  );
}

// A recipe with no saved starting grind for this grinder gets the grind of its
// best brew on it (newest among equals), any coffee: with none to go on, the AI
// borrows another recipe's.
async function withBrewedGrind(r: SuggestRequest, recipe: BrewContext["recipe"], grinder: GrinderInfo | null, before: Date | undefined): Promise<BrewContext["recipe"]> {
  if (!recipe || !r.recipeId || !r.grinderId || !grinder || recipe.grindStartingPoints.some((p) => p.grinderName === grinder.name)) return recipe;
  const [best] = await db
    .select({ setting: brewLogs.actualGrindSetting })
    .from(brewLogs)
    .where(
      and(
        eq(brewLogs.recipeId, r.recipeId),
        eq(brewLogs.grinderId, r.grinderId),
        isNotNull(brewLogs.actualGrindSetting),
        hasTurns(grinder) ? sql`MOD(${brewLogs.actualGrindSetting}, 1) = 0` : undefined, // no old settings (isOldSetting)
        eq(brewLogs.steeping, false),
        countsAsBrew,
        before ? lt(brewLogs.timestamp, before) : undefined,
        mineOnly(r),
      ),
    )
    .orderBy(desc(brewLogs.rating), desc(brewLogs.timestamp))
    .limit(1);
  if (best?.setting == null) return recipe;
  return { ...recipe, grindStartingPoints: [...recipe.grindStartingPoints, { grinderName: grinder.name, setting: best.setting, ...unitOf(grinder) }] };
}

// options.ratedOnly: leave out brews without a rating (aiHidden
// "unratedHistory"). options.before: only brews before then (npm run eval
// rebuilds a past brew's suggestion).
// profile: what the workspace keeps from the AI, to add the asker's brew
// profile, learned preferences and usual grind move; without it there are none.
export async function loadSuggestContext(
  r: SuggestRequest,
  options: { ratedOnly?: boolean; before?: Date; profile?: ReadonlySet<AiDetail> } = {},
): Promise<SuggestContext | null> {
  const target = await loadBean(r.beanId);
  if (!target) return null; // the bean was deleted: so is the suggestion

  const coffee = await sameCoffeeIds(r.beanId);
  const filter = sourceFilter(r, coffee);
  const [recipe, brewer, grinder, rows, history] = await Promise.all([
    r.recipeId ? loadRecipe(r.recipeId) : Promise.resolve(null),
    r.brewerId
      ? db
          .select({ name: brewers.name, kind: brewers.kind, preinfusion: brewers.preinfusion, flowControl: brewers.flowControl, pressureControl: brewers.pressureControl })
          .from(brewers)
          .where(eq(brewers.id, r.brewerId))
          .then((x) => x[0] ?? null)
      : Promise.resolve(null),
    r.grinderId
      ? db
          .select(grinderColumns)
          .from(grinders)
          .where(eq(grinders.id, r.grinderId))
          .then((x) => x[0] ?? null)
      : Promise.resolve(null),
    pickBrews(r, coffee, filter, options),
    loadHistory(r, coffee, options.before),
  ]);

  const brewRows = rows.map(({ row }) => withJoins(row));
  const matchOf = new Map(rows.map(({ row, match }) => [row.brew.id, match]));
  const ids = brewRows.map((b) => b.id);
  const otherBeanIds = [...new Set(brewRows.map((b) => b.beanId).filter((id) => id !== r.beanId))];
  const [marks, tools, problems, flavors, servings, servedAs, analyses, ...others] = await Promise.all([
    marksFor(ids),
    toolsFor(ids),
    problemsFor(ids),
    flavorsFor(ids),
    servingsFor(ids),
    drinksServed(brewRows.flatMap((b) => (b.drinkId ? [b.drinkId] : []))),
    latestAnalyses(ids),
    ...otherBeanIds.map(loadBean),
  ]);
  const beansById = new Map<string, LoadedBean>([[r.beanId, target]]);
  otherBeanIds.forEach((id, i) => {
    const b = others[i];
    if (b) beansById.set(id, b);
  });

  const [ws] = await db.select({ workspaceId: beans.workspaceId, settings: workspaces.settings }).from(beans).innerJoin(workspaces, eq(workspaces.id, beans.workspaceId)).where(eq(beans.id, r.beanId));
  const zone = settingsZone(ws?.settings);
  const today = localBrewDate(options.before ?? new Date(), null, zone);
  const age = target.roastDate ? effectiveRoastAge(target.roastDate.toISOString(), target.freezes, today) : null;
  const kinds = r.alternativesAsked ?? [];
  const alternatives = ws && kinds.length ? await loadOptions(r, ws.workspaceId, kinds, today) : {};
  const batch = batchFor(r, recipe, (recipe?.methodKind ?? brewer?.kind) === "espresso");
  const started = await withBrewedGrind(r, recipe, grinder, options.before);
  const typicalGrind =
    started && r.grinderId && grindUnknown({ recipe: started, grinder }) ? await typicalGrindFor(r.grinderId, brewer?.kind ?? started.methodKind, started.style?.brewsLike ?? null, options.before) : null;
  const profile =
    ws && options.profile
      ? await loadBrewProfile(
          {
            personId: r.requestedBy,
            workspaceId: ws.workspaceId,
            beanId: r.beanId,
            focus: { methodKind: recipe?.methodKind ?? brewer?.kind ?? null, brewerId: r.brewerId, brewer: brewer?.name ?? null, recipeId: r.recipeId, recipe: recipe?.name ?? null, roastLevel: target.info.roastLevel },
            before: options.before,
          },
          options.profile,
        )
      : null;
  const preferences = ws && options.profile ? await loadPreferences({ personId: r.requestedBy, workspaceId: ws.workspaceId }, options.profile, { votes: true }) : null;
  const experiments = ws && options.profile && !options.profile.has("experiments") ? await experimentResultLines(r.requestedBy, ws.workspaceId) : null;
  return {
    source: r.source,
    batch,
    bean: target.info,
    roastAgeDays: age?.ageDays ?? null,
    daysFrozen: age?.daysFrozen ?? null,
    // Step times for the batch asked with, as the brew page will time it.
    recipe: started && scaledToBrew(started, batch.waterGrams),
    brewer,
    grinder: await withLearnedMove(grinder, { grinderId: r.grinderId, personId: r.requestedBy, brewerId: r.brewerId, recipeKind: recipe?.methodKind ?? null, before: options.before }, options.profile),
    typicalGrind,
    history,
    brews: brewRows.map((b) => {
      const bean = beansById.get(b.beanId);
      return {
        ...summarize(b, bean?.roastDate ?? null, bean?.freezes ?? [], marks, tools, problems, flavors, servings, servedAs, zone),
        sameBag: b.beanId === r.beanId,
        sameBean: coffee.includes(b.beanId),
        sameRecipe: r.recipeId !== null && b.recipeId === r.recipeId,
        sameGrinder: r.grinderId !== null && b.grinderId === r.grinderId,
        bean: b.beanId === r.beanId ? null : (bean?.info ?? null),
        analysis: analyses.get(b.id) ?? null,
        match: matchOf.get(b.id) ?? null,
      };
    }),
    options: alternatives,
    profile,
    preferences,
    experiments,
    ratingScale: "0.5-5",
  };
}
