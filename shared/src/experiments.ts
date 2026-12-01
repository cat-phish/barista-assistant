import type { ResearchScope } from "./research.js";

// Experiments (docs/api/experiments.md §6d, backlog 72): one variable tested
// at a time, on one bean and brewer. A template says what to test; the
// built-in ones are below, from docs/research/, and a workspace can add its
// own (experiment_templates). An experiment is one run of a template, and its
// brews are ordinary brew logs that name it and the option they brewed.

// What a template changes. "recipe" and "waterProfile" options name a recipe
// or profile, picked when the run starts for a built-in template; "mixed"
// options may each change something else (e.g. a shorter ratio vs a finer grind).
export const EXPERIMENT_VARIABLES = ["temperature", "ratio", "grind", "dose", "waterProfile", "rest", "recipe", "mixed"] as const;
export type ExperimentVariable = (typeof EXPERIMENT_VARIABLES)[number];

// sideBySide: every option brewed in one session and tasted together
// (optionally blind); spread: one option per brew, over days.
export const EXPERIMENT_MODES = ["sideBySide", "spread"] as const;
export type ExperimentMode = (typeof EXPERIMENT_MODES)[number];

// abandoned can be reopened; concluded names the preferred option (or none).
export const EXPERIMENT_STATUSES = ["open", "concluded", "abandoned"] as const;
export type ExperimentStatus = (typeof EXPERIMENT_STATUSES)[number];

// How strong the case behind a built-in template is. openQuestion: the
// research disagrees, so the experiment settles it for you.
export const EXPERIMENT_EVIDENCE = ["peerReviewed", "expert", "anecdotal", "openQuestion"] as const;
export type ExperimentEvidence = (typeof EXPERIMENT_EVIDENCE)[number];

// Scored 1–5 on a brew log, in or out of an experiment (docs/api/brew-logs.md §6).
export const TASTE_ATTRIBUTES = ["sweetness", "acidity", "body", "bitterness", "clarity"] as const;
export type TasteAttribute = (typeof TASTE_ATTRIBUTES)[number];

export const MIN_EXPERIMENT_OPTIONS = 2;
export const MAX_EXPERIMENT_OPTIONS = 4;
export const OPTION_KEYS = ["a", "b", "c", "d"] as const;

// One option. Only the fields its variable uses are set; the rest of the
// brew follows the run's base recipe.
export interface ExperimentOption {
  key: string; // OPTION_KEYS, in order
  label: string; // e.g. "88 °C"
  tempC?: number; // water temperature
  ratio?: number; // water per gram of coffee (espresso: yield per gram)
  grindSteps?: number; // usual grind adjustments from the base setting; negative = finer
  doseGrams?: number;
  restDays?: number; // days off roast when brewed
  recipeId?: string; // brew this recipe instead of the base one
  waterProfileId?: string;
}

type OptionField = Exclude<keyof ExperimentOption, "key" | "label">;
export const VARIABLE_FIELD: Record<Exclude<ExperimentVariable, "mixed">, OptionField> = {
  temperature: "tempC",
  ratio: "ratio",
  grind: "grindSteps",
  dose: "doseGrams",
  waterProfile: "waterProfileId",
  rest: "restDays",
  recipe: "recipeId",
};
const OPTION_FIELDS: readonly OptionField[] = ["tempC", "ratio", "grindSteps", "doseGrams", "restDays", "recipeId", "waterProfileId"];

// Options that fit their variable: 2–4, keys a, b, … in order, distinct
// labels, each setting its variable's field and nothing else (mixed: at
// least one field each). A run's options must name their recipe or water
// profile (forRun); a template's never do, the run picks them.
export function optionsError(variable: ExperimentVariable, options: readonly ExperimentOption[], forRun: boolean): string | null {
  if (options.length < MIN_EXPERIMENT_OPTIONS || options.length > MAX_EXPERIMENT_OPTIONS) {
    return `options: ${MIN_EXPERIMENT_OPTIONS} to ${MAX_EXPERIMENT_OPTIONS}`;
  }
  if (options.some((o, i) => o.key !== OPTION_KEYS[i])) return "options: keys must be a, b, c, d in order";
  if (new Set(options.map((o) => o.label.trim().toLowerCase())).size !== options.length) return "options: labels must differ";
  for (const o of options) {
    const set = OPTION_FIELDS.filter((f) => o[f] !== undefined && o[f] !== null);
    if (!forRun && (o.recipeId != null || o.waterProfileId != null)) return `options.${o.key}: a template doesn't name a recipe or water profile`;
    if (variable === "mixed") {
      if (set.length === 0) return `options.${o.key}: change something`;
      continue;
    }
    const field = VARIABLE_FIELD[variable];
    if (set.some((f) => f !== field)) return `options.${o.key}: only ${field} for a ${variable} experiment`;
    const ids = field === "recipeId" || field === "waterProfileId";
    if (o[field] == null && (!ids || forRun)) return `options.${o.key}: needs ${field}`;
  }
  return null;
}

export interface BuiltInTemplate {
  key: string;
  name: string;
  variable: ExperimentVariable;
  options: readonly ExperimentOption[];
  scope: ResearchScope; // the brews it suits
  modes: readonly ExperimentMode[]; // rest only spreads out
  evidence: ExperimentEvidence;
  hold: string; // what to keep the same
  expect: string; // what the research says the options tend to do
  researchKeys: readonly string[]; // RESEARCH_FINDINGS keys behind it
  source: string | null; // docs/research/<file>.md; null: none (twoRecipes)
}

const BOTH_MODES: readonly ExperimentMode[] = ["sideBySide", "spread"];
const opts = (field: OptionField, values: ReadonlyArray<[string, number | undefined]>): ExperimentOption[] =>
  values.map(([label, value], i) => ({ key: OPTION_KEYS[i] as string, label, ...(value === undefined ? {} : { [field]: value }) }));

// The defaults. Wording is ours; claims and their strength are in the
// research files named. No template for magnesium (contradicted) or grinder
// RPM (conjecture).
export const BUILT_IN_TEMPLATES: readonly BuiltInTemplate[] = [
  {
    key: "temperature",
    name: "Water temperature",
    variable: "temperature",
    options: opts("tempC", [["88 °C", 88], ["93 °C", 93]]),
    scope: "filter",
    modes: BOTH_MODES,
    evidence: "peerReviewed",
    hold: "Grinder and grind, ratio, dose and pours. Hotter water also extracts more, so a TDS reading helps tell the two apart.",
    expect: "With extraction matched, blind tasters found little difference; unmatched, hotter extracts more and can add roasty bitterness.",
    researchKeys: ["tasteNotTemp", "kettleNotSlurry"],
    source: "temperature-roast-solubility.md",
  },
  {
    key: "lightRoastBoiling",
    name: "Light roast: hot or boiling",
    variable: "temperature",
    options: opts("tempC", [["90 °C", 90], ["99 °C", 99]]),
    scope: "filter",
    modes: BOTH_MODES,
    evidence: "openQuestion",
    hold: "Grinder and grind, ratio, dose and pours. Best on a light roast.",
    expect: "Well-known brewers disagree: some use boiling water for light roasts, others stay at 90–93 °C.",
    researchKeys: ["roastTemp"],
    source: "cold-bloom-low-temp.md",
  },
  {
    key: "darkRoastCooler",
    name: "Dark roast cooler",
    variable: "temperature",
    options: opts("tempC", [["85 °C", 85], ["93 °C", 93]]),
    scope: "filter",
    modes: BOTH_MODES,
    evidence: "expert",
    hold: "Grinder and grind, ratio, dose and pours. Best on a dark roast.",
    expect: "Cooler is said to taste less bitter and smoky and sweeter on dark roasts; never tested blind at small steps.",
    researchKeys: ["roastTemp"],
    source: "temperature-roast-solubility.md",
  },
  {
    key: "ratio",
    name: "Ratio (strength)",
    variable: "ratio",
    options: opts("ratio", [["1:15", 15], ["1:16.5", 16.5]]),
    scope: "filter",
    modes: BOTH_MODES,
    evidence: "peerReviewed",
    hold: "Grinder and grind, dose and temperature.",
    expect: "Strength drives how sour and bitter a cup reads; a shorter ratio is stronger and heavier.",
    researchKeys: ["sourStrong", "leverOrder"],
    source: "strength-water-rest.md",
  },
  {
    key: "espressoRatio",
    name: "Espresso ratio",
    variable: "ratio",
    options: opts("ratio", [["1:2", 2], ["1:2.5", 2.5]]),
    scope: "espresso",
    modes: BOTH_MODES,
    evidence: "peerReviewed",
    hold: "Grinder and grind, dose and temperature.",
    expect: "A longer shot is lighter and extracts more; a shorter one is thicker and more intense.",
    researchKeys: ["leverOrder"],
    source: "strength-water-rest.md",
  },
  {
    key: "grind",
    name: "Grind",
    variable: "grind",
    options: opts("grindSteps", [["One step finer", -1], ["Base grind", 0], ["One step coarser", 1]]),
    scope: "any",
    modes: BOTH_MODES,
    evidence: "peerReviewed",
    hold: "Ratio, dose, temperature and pours, on one grinder. A step is your usual grind adjustment from the base grind.",
    expect: "Finer extracts more, until fines slow the flow and the cup turns muddy or drying.",
    researchKeys: ["finesFlow", "espressoFinest"],
    source: "grind-fines-burrs.md",
  },
  {
    key: "sourCup",
    name: "Sour cup: ratio or grind?",
    variable: "mixed",
    options: [
      { key: "a", label: "Shorter ratio (1:15)", ratio: 15 },
      { key: "b", label: "One step finer", grindSteps: -1 },
    ],
    scope: "filter",
    modes: BOTH_MODES,
    evidence: "openQuestion",
    hold: "Everything but the one change. Start from a cup that tastes sour.",
    expect: "The research doesn't settle whether a sour cup wants more strength or more extraction.",
    researchKeys: ["sourStrong"],
    source: "strength-water-rest.md",
  },
  {
    key: "bloomLength",
    name: "Bloom length",
    variable: "recipe",
    options: opts("recipeId", [["30 s bloom", undefined], ["90 s bloom", undefined]]),
    scope: "pourOver",
    modes: BOTH_MODES,
    evidence: "expert",
    hold: "Pick two recipes that differ only in the bloom.",
    expect: "A longer bloom is said to add body and extraction, a shorter one to keep more aroma.",
    researchKeys: ["bloom"],
    source: "agitation-pour-structure.md",
  },
  {
    key: "bloomWater",
    name: "Bloom water",
    variable: "recipe",
    options: opts("recipeId", [["2× dose", undefined], ["3× dose", undefined]]),
    scope: "pourOver",
    modes: BOTH_MODES,
    evidence: "expert",
    hold: "Pick two recipes that differ only in the bloom water.",
    expect: "Advice ranges from twice to three times the dose; no comparison was found.",
    researchKeys: ["bloom"],
    source: "agitation-pour-structure.md",
  },
  {
    key: "pours",
    name: "Pour structure",
    variable: "recipe",
    options: opts("recipeId", [["2 pours", undefined], ["5 pulses", undefined]]),
    scope: "pourOver",
    modes: BOTH_MODES,
    evidence: "expert",
    hold: "Same total water and target time. More pulses also cool the bed and add agitation.",
    expect: "Some brewers favour few pours for an even bed; others use five on purpose for control.",
    researchKeys: ["finesFlow"],
    source: "agitation-pour-structure.md",
  },
  {
    key: "firstPourSplit",
    name: "First-pour split (4:6)",
    variable: "recipe",
    options: opts("recipeId", [["Bigger first pour", undefined], ["Smaller first pour", undefined]]),
    scope: "pourOver",
    modes: BOTH_MODES,
    evidence: "expert",
    hold: "Same total water; only the split of the first 40% changes.",
    expect: "A bigger first pour is said to bring out acidity, a smaller one sweetness. Untested.",
    researchKeys: ["firstPours"],
    source: "agitation-pour-structure.md",
  },
  {
    key: "coldBloom",
    name: "Cold bloom",
    variable: "recipe",
    options: opts("recipeId", [["Cool bloom", undefined], ["Hot bloom", undefined]]),
    scope: "pourOver",
    modes: BOTH_MODES,
    evidence: "anecdotal",
    hold: "Same pours after the bloom; only the bloom water's temperature changes.",
    expect: "Reported as sweeter or more aromatic; no controlled tests.",
    researchKeys: ["coldBloom"],
    source: "cold-bloom-low-temp.md",
  },
  {
    // Started from a chat experiment card (docs/api/chat.md §12): their recipe against the changed copy.
    key: "twoRecipes",
    name: "Your recipe vs a new one",
    variable: "recipe",
    options: opts("recipeId", [["Your recipe", undefined], ["The new one", undefined]]),
    scope: "any",
    modes: BOTH_MODES,
    evidence: "anecdotal",
    hold: "Pick your usual recipe and the one to try; ideally they differ in one thing.",
    expect: "Whatever the change is meant to do; tasting them side by side tells you whether it does it for you.",
    researchKeys: [],
    source: null,
  },
  {
    key: "water",
    name: "Water",
    variable: "waterProfile",
    options: opts("waterProfileId", [["Water A", undefined], ["Water B", undefined]]),
    scope: "any",
    modes: BOTH_MODES,
    evidence: "peerReviewed",
    hold: "Everything else. Pick two of your water profiles.",
    expect: "More bicarbonate (alkalinity) mutes acidity; tasters noticed it from about 120 mg/L.",
    researchKeys: ["alkalinity"],
    source: "strength-water-rest.md",
  },
  {
    key: "rest",
    name: "Rest",
    variable: "rest",
    options: opts("restDays", [["~7 days", 7], ["~14 days", 14], ["~21 days", 21]]),
    scope: "any",
    modes: ["spread"],
    evidence: "openQuestion",
    hold: "One bag, the same recipe each time. Fresh beans bloom harder: lengthen the bloom before changing the grind.",
    expect: "Windows differ by roast and there's no peer-reviewed study; blind cuppers found most coffees still improving past day 8.",
    researchKeys: ["degassing"],
    source: "strength-water-rest.md",
  },
];

// ---- Results across finished runs (docs/api/experiments.md "Results") ------

// One concluded run, as the results read it.
export interface ResultRun {
  templateKey: string | null;
  templateId: string | null;
  name: string;
  variable: ExperimentVariable;
  roastLevel: string | null; // the bean's
  process: string | null; // the bean's process name
  brewerKind: string | null;
  preferredOption: string | null; // an option key, or null for no preference
  options: readonly ExperimentOption[];
  cups: ReadonlyArray<{ option: string | null; rating: number | null } & Record<TasteAttribute, number | null>>;
}
// One option across runs: options match by what they change (optionValueKey),
// not by name, so "93 °C" and "200 °F" count together.
export interface OptionTally {
  label: string; // the newest run's name for it
  option: Omit<ExperimentOption, "key" | "label">; // what it changes
  runs: number; // runs it was in
  wins: number; // runs that preferred it
  cups: number;
  rating: number | null; // mean
  attributes: Record<TasteAttribute, number | null>; // means
}
export interface ResultSlice {
  runs: number;
  noPreference: number;
  options: OptionTally[];
}
export const RESULT_SPLITS = ["roastLevel", "process", "brewerKind"] as const;
export type ResultSplit = (typeof RESULT_SPLITS)[number];
export interface TemplateResult extends ResultSlice {
  templateKey: string | null;
  templateId: string | null;
  name: string; // the latest run's
  variable: ExperimentVariable;
  // The same tallies per bean roast level, process and brewer kind (value null: not set).
  by: Record<ResultSplit, Array<ResultSlice & { value: string | null }>>;
}

const meanOf = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

// What an option changes, as a key; temperature to the whole degree.
export function optionValueKey(o: ExperimentOption): string {
  return JSON.stringify([o.tempC === undefined ? null : Math.round(o.tempC), o.ratio ?? null, o.grindSteps ?? null, o.doseGrams ?? null, o.restDays ?? null, o.recipeId ?? null, o.waterProfileId ?? null]);
}

function tally(runs: readonly ResultRun[]): ResultSlice {
  const byValue = new Map<string, { label: string; option: Omit<ExperimentOption, "key" | "label">; runs: number; wins: number; ratings: number[]; attrs: Record<TasteAttribute, number[]>; cups: number }>();
  for (const run of runs) {
    for (const o of run.options) {
      const { key: _key, label, ...option } = o;
      const t = byValue.get(optionValueKey(o)) ?? { label, option, runs: 0, wins: 0, ratings: [], attrs: { sweetness: [], acidity: [], body: [], bitterness: [], clarity: [] }, cups: 0 };
      byValue.set(optionValueKey(o), t);
      t.runs++;
      if (run.preferredOption === o.key) t.wins++;
      for (const c of run.cups.filter((c) => c.option === o.key)) {
        t.cups++;
        if (c.rating !== null) t.ratings.push(c.rating);
        for (const a of TASTE_ATTRIBUTES) if (c[a] !== null) t.attrs[a].push(c[a]!);
      }
    }
  }
  return {
    runs: runs.length,
    noPreference: runs.filter((r) => r.preferredOption === null).length,
    options: [...byValue.values()].map((t) => ({
      label: t.label,
      option: t.option,
      runs: t.runs,
      wins: t.wins,
      cups: t.cups,
      rating: meanOf(t.ratings),
      attributes: Object.fromEntries(TASTE_ATTRIBUTES.map((a) => [a, meanOf(t.attrs[a])])) as Record<TasteAttribute, number | null>,
    })),
  };
}

// Runs newest first; one result per template (a deleted custom template's
// runs group by name), with the same split by roast, process and brewer kind.
export function experimentResults(runs: readonly ResultRun[]): TemplateResult[] {
  const groups = new Map<string, ResultRun[]>();
  for (const r of runs) {
    const id = r.templateKey ? `key:${r.templateKey}` : r.templateId ? `id:${r.templateId}` : `name:${r.name}`;
    groups.set(id, [...(groups.get(id) ?? []), r]);
  }
  return [...groups.values()].map((list) => {
    const split = (key: ResultSplit) => {
      const values = [...new Set(list.map((r) => r[key]))];
      return values.map((value) => ({ value, ...tally(list.filter((r) => r[key] === value)) }));
    };
    const { templateKey, templateId, name, variable } = list[0]!;
    return { templateKey, templateId, name, variable, ...tally(list), by: { roastLevel: split("roastLevel"), process: split("process"), brewerKind: split("brewerKind") } };
  });
}

// ---- Results as lines for the AI (docs/api/llm-contract.md §9, "Experiments") ----

export const EXPERIMENT_LINES_MAX = 10; // templates, newest run first

// A temperature by its value, as runs may name it in either unit.
const tallyName = (o: OptionTally, variable: ExperimentVariable) => (variable === "temperature" && o.option.tempC !== undefined ? `${o.option.tempC} °C` : o.label);
const tallyText = (o: OptionTally, variable: ExperimentVariable) => {
  const name = tallyName(o, variable);
  const scores = [o.rating === null ? null : `rating ${o.rating}`, ...TASTE_ATTRIBUTES.map((a) => (o.attributes[a] === null ? null : `${a} ${o.attributes[a]}`))].filter(Boolean);
  return `${name} preferred in ${o.wins} of ${o.runs}, ${o.cups} ${o.cups === 1 ? "cup" : "cups"}${scores.length ? ` (${scores.join(", ")})` : ""}`;
};
const SPLIT_NAMES: Record<ResultSplit, string> = { roastLevel: "roast level", process: "process", brewerKind: "brewer kind" };

// One line per template: each option's wins and mean scores, then, where the
// runs differ, who won per roast level, process and brewer kind.
// "Water temperature (temperature), 3 finished runs: 93 °C preferred in 2 of 3,
// 4 cups (rating 4.1, sweetness 3.8); 88 °C preferred in 1 of 3, 3 cups. By
// roast level: light 93 °C 2 of 2; dark 88 °C 1 of 1."
export function experimentLines(results: readonly TemplateResult[]): string[] {
  return results.slice(0, EXPERIMENT_LINES_MAX).map((r) => {
    const head = `${r.name} (${r.variable}), ${r.runs} finished ${r.runs === 1 ? "run" : "runs"}${r.noPreference ? `, ${r.noPreference} with no preference` : ""}: `;
    const splits = RESULT_SPLITS.flatMap((key) => {
      const slices = r.by[key].filter((s) => s.value !== null);
      if (slices.length < 2) return [];
      const winners = slices.map((s) => {
        const best = [...s.options].sort((a, b) => b.wins - a.wins)[0];
        return best && best.wins ? `${s.value} ${tallyName(best, r.variable)} ${best.wins} of ${s.runs}` : `${s.value} no winner`;
      });
      return [`By ${SPLIT_NAMES[key]}: ${winners.join("; ")}.`];
    });
    return [head + r.options.map((o) => tallyText(o, r.variable)).join("; ") + ".", ...splits].join(" ");
  });
}
