// A coffee's brew history, counted (docs/api/analysis.md §8b, "suggest-history";
// docs/api/llm-contract.md §9b): how often it was brewed, on which recipes
// and brewers, and the settings of the best (else latest) brew on each. The
// panel above Suggest parameters shows it and the AI is sent the same
// figures, so its recap doesn't have to count. Pure: callers load the brews.

import type { Dial } from "./grindDial.js";

export interface HistoryBrew {
  at: string; // ISO timestamp
  rating: number | null; // the coffee rating (not the drink's)
  recipeId: string | null;
  recipe: string | null; // its name
  brewerId: string | null;
  brewer: string | null; // its name
  grindSetting: number | null;
  grinder: string | null; // its name
  grinderDial?: Dial | null; // writes grindSetting, for the panel; the worker leaves it out, so the AI isn't sent it
  tempC: number | null;
}

export interface HistoryBest {
  grindSetting: number | null;
  grinder: string | null;
  grinderDial?: Dial | null;
  tempC: number | null;
  rating: number | null; // null: no brew in the row was rated, so it's the latest
  at: string;
  recipe?: string | null; // a brewer row's: the recipe that brew used, as grind depends on it
}

export interface HistoryRow {
  id: string;
  name: string;
  brewer?: string | null; // a recipe's brewer
  brews: number;
  lastAt: string;
  bestRating: number | null;
  current: boolean; // the recipe or brewer chosen now
  best: HistoryBest;
}

export interface BrewHistory {
  brews: number;
  firstAt: string | null;
  lastAt: string | null;
  recipes: HistoryRow[];
  brewers: HistoryRow[];
}

export interface HistoryFocus {
  recipeId: string | null;
  brewerId: string | null;
}

function bestOf(rows: readonly HistoryBrew[]): HistoryBrew {
  // The highest rated, the newest among equals; with none rated, the newest.
  let best = rows[0]!;
  for (const b of rows) {
    const r = b.rating ?? -1;
    const br = best.rating ?? -1;
    if (r > br || (r === br && b.at > best.at)) best = b;
  }
  return best;
}

function rowsBy(brews: readonly HistoryBrew[], key: "recipe" | "brewer", currentId: string | null): HistoryRow[] {
  const groups = new Map<string, HistoryBrew[]>();
  for (const b of brews) {
    const id = key === "recipe" ? b.recipeId : b.brewerId;
    if (!id) continue;
    const list = groups.get(id);
    if (list) list.push(b);
    else groups.set(id, [b]);
  }
  const rows = [...groups].map(([id, list]): HistoryRow => {
    const best = bestOf(list);
    const latest = list.reduce((a, b) => (b.at > a.at ? b : a));
    const rated = list.flatMap((b) => (b.rating === null ? [] : [b.rating]));
    return {
      id,
      name: (key === "recipe" ? latest.recipe : latest.brewer) ?? "",
      ...(key === "recipe" ? { brewer: latest.brewer } : {}),
      brews: list.length,
      lastAt: latest.at,
      bestRating: rated.length ? Math.max(...rated) : null,
      current: id === currentId,
      best: {
        grindSetting: best.grindSetting,
        grinder: best.grinder,
        ...(best.grinderDial === undefined ? {} : { grinderDial: best.grinderDial }),
        tempC: best.tempC,
        rating: best.rating,
        at: best.at,
        ...(key === "brewer" ? { recipe: best.recipe } : {}),
      },
    };
  });
  // Most brewed first, then the most recent.
  return rows.sort((a, b) => b.brews - a.brews || (a.lastAt < b.lastAt ? 1 : a.lastAt > b.lastAt ? -1 : 0));
}

export function summarizeHistory(brews: readonly HistoryBrew[], focus: HistoryFocus): BrewHistory {
  const times = brews.map((b) => b.at).sort();
  return {
    brews: brews.length,
    firstAt: times[0] ?? null,
    lastAt: times[times.length - 1] ?? null,
    recipes: rowsBy(brews, "recipe", focus.recipeId),
    brewers: rowsBy(brews, "brewer", focus.brewerId),
  };
}
