// AI suggestions as the app shows them: an analysis's changes (AnalysisCard,
// docs/api/analysis.md §8), and "Suggest parameters"' starting values for the
// brew being set up (§8b).
import { type AlternativeKind, type GrindDelta, type Grinder, type MethodKind, type ParameterSuggestion, type Recipe, type RecipeStyle, type SuggestedAlternative, type SuggestedRoute, type SuggestMatch, type SuggestSource } from '../api/types';
import { formatGrind } from './format';
import { type Dial, isOldSetting } from './grindDial';
import { grinderStartingPoint } from './grinderStart';
import type { ScaleField } from './scale';

export const GRIND_LABELS: Record<GrindDelta, string> = {
  much_finer: 'Grind much finer',
  finer: 'Grind finer',
  no_change: 'Keep the grind',
  coarser: 'Grind coarser',
  much_coarser: 'Grind much coarser',
};

export const CONFIDENCE_LABELS = { low: 'Low confidence', medium: 'Medium confidence', high: 'High confidence' } as const;

// A suggested grinder speed change as advice, or null for none.
export function rpmAdvice(delta: number | null): string | null {
  if (!delta) return null;
  return `${delta > 0 ? 'Raise' : 'Lower'} the grinder speed by ${Math.abs(delta)} RPM`;
}

// A suggested change in grams as advice: "Dose +0.5 g", or null for none.
export function gramsAdvice(label: string, delta: number | null): string | null {
  if (!delta) return null;
  return `${label} ${delta > 0 ? '+' : '−'}${Math.abs(delta)} g`;
}

// Which earlier brews "Suggest parameters" sends, as the dropdown says it.
// A bag is this exact bean; a bean is every bag of the coffee (roaster and
// name), whatever its roast date or batch.
export const SUGGEST_SOURCE_LABELS: Record<SuggestSource, string> = {
  auto: 'Best match',
  bag: 'This bag',
  bagRecipe: 'This bag and recipe',
  bagBrewer: 'This bag and brewer',
  bean: 'This bean',
  beanRecipe: 'This bean and recipe',
  beanBrewer: 'This bean and brewer',
  brewer: 'This brewer, any bean',
  recipe: 'This recipe, any bean',
};
// What else it can suggest, as the checkboxes say it.
export const ALTERNATIVE_LABELS: Record<AlternativeKind, string> = { recipe: 'Another recipe', brewer: 'Another brewer', bean: 'Another bean' };
// What a source needs chosen first to pick brews by.
export function sourceNeeds(source: SuggestSource): 'recipe' | 'brewer' | null {
  if (source === 'bagRecipe' || source === 'beanRecipe' || source === 'recipe') return 'recipe';
  if (source === 'bagBrewer' || source === 'beanBrewer' || source === 'brewer') return 'brewer';
  return null;
}

// The brew page's filters for which earlier brews it sends, like Repeat a
// brew's: none is best match (auto), which falls back across recipes,
// brewers and similar beans; any filter sends only its own brews.
export type BeanFilter = '' | 'bag' | 'bean';
export type MethodFilter = '' | 'recipe' | 'brewer';
export interface SuggestFilters {
  bean: BeanFilter;
  method: MethodFilter;
}
const FROM_FILTERS: Record<BeanFilter, Record<MethodFilter, SuggestSource>> = {
  '': { '': 'auto', recipe: 'recipe', brewer: 'brewer' },
  bag: { '': 'bag', recipe: 'bagRecipe', brewer: 'bagBrewer' },
  bean: { '': 'bean', recipe: 'beanRecipe', brewer: 'beanBrewer' },
};
export const filtersToSource = (f: SuggestFilters): SuggestSource => FROM_FILTERS[f.bean][f.method];
export function sourceToFilters(source: SuggestSource): SuggestFilters {
  for (const bean of ['', 'bag', 'bean'] as const) {
    for (const method of ['', 'recipe', 'brewer'] as const) if (FROM_FILTERS[bean][method] === source) return { bean, method };
  }
  return { bean: '', method: '' };
}
export const BEAN_FILTER_LABELS: Record<BeanFilter, string> = { '': 'All beans', bag: 'This bag', bean: 'This bean, every bag' };
export const METHOD_FILTER_LABELS: Record<MethodFilter, string> = { '': 'Any recipe or brewer', recipe: 'This recipe', brewer: 'This brewer' };
// The filters in words, for the folded line.
export function filtersSummary(f: SuggestFilters): string {
  const parts = [f.bean && BEAN_FILTER_LABELS[f.bean], f.method && METHOD_FILTER_LABELS[f.method]].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'No filters: best match';
}

// Best match's tiers, as "Based on …" says them.
export const MATCH_LABELS: Record<SuggestMatch, string> = {
  bagRecipe: 'this bag on this recipe',
  beanRecipe: 'other bags on this recipe',
  beanBrewer: 'this bean on this brewer',
  bean: 'this bean on other recipes',
  similarBean: 'similar beans',
  method: 'other beans on this recipe or brewer',
};
// "3 of this bean on this recipe, 2 of similar beans": nearest first.
export function matchesSummary(matches: Partial<Record<SuggestMatch, number>> | null): string | null {
  if (!matches) return null;
  const parts = (Object.keys(MATCH_LABELS) as SuggestMatch[]).flatMap((k) => (matches[k] ? [`${matches[k]} of ${MATCH_LABELS[k]}`] : []));
  return parts.length ? parts.join(', ') : null;
}

// One route's values (docs/api/analysis.md §8b).
export type RouteValues = Pick<SuggestedRoute, 'grindSetting' | 'grindRpm' | 'tempC' | 'ratio'>;

// A finished suggestion, for the brew being set up: its routes, and the
// first one's values as its own.
export interface StartingParameters extends RouteValues {
  id: string;
  grinderId: string | null; // the grinder the setting is for
  recap: string | null;
  reasoning: string;
  nextStep: string | null;
  confidence: 'low' | 'medium' | 'high' | null;
  brewCount: number; // earlier brews it was based on
  source: SuggestSource;
  matches: Partial<Record<SuggestMatch, number>> | null;
  routes: SuggestedRoute[]; // at least one
  alternatives: SuggestedAlternative[];
}

export function startingParameters(s: ParameterSuggestion): StartingParameters | null {
  if (s.status !== 'done' || s.reasoning === null) return null;
  const values = { grindSetting: s.grindSetting, grindRpm: s.grindRpm, tempC: s.tempC, ratio: s.ratio };
  return {
    id: s.id,
    grinderId: s.grinderId,
    ...values,
    recap: s.recap ?? null,
    reasoning: s.reasoning,
    nextStep: s.nextStep,
    confidence: s.confidence,
    brewCount: s.brewCount ?? 0,
    source: s.source,
    matches: s.matches ?? null,
    // One from before routes: its values are the only route.
    routes: s.routes?.length ? s.routes : [{ label: 'Suggested', why: '', findings: [], ...values }],
    alternatives: s.alternatives ?? [],
  };
}

// The suggestion with one route's values in place of the first's.
export function withRoute(p: StartingParameters, route: number): StartingParameters {
  const r = p.routes[route];
  return r ? { ...p, grindSetting: r.grindSetting, grindRpm: r.grindRpm, tempC: r.tempC, ratio: r.ratio } : p;
}

// What each research finding is called, for "Follows …" on a route: the same
// keys as @barista/shared/research (lib/suggest.test.ts checks). A key not
// here (a newer worker's) is left out.
export const RESEARCH_TITLES: Record<string, string> = {
  leverOrder: 'Which lever to move',
  tasteNotTemp: 'Taste follows strength and extraction, not temperature',
  sourStrong: 'Sour can mean too strong',
  immersionRatio: 'In immersion, the ratio sets the cup',
  ownPattern: 'No universal ideal',
  kettleNotSlurry: "The kettle isn't the slurry",
  roastTemp: 'Roast sets the temperature band',
  finesFlow: 'Fines and agitation set the drawdown',
  bloom: 'Bloom size and length',
  espressoFinest: "Finer isn't always more extraction",
  coldBeansFiner: 'Frozen beans and dark roasts grind finer',
  alkalinity: 'Alkalinity matters more than hardness',
  degassing: 'Fresh beans and rest',
  naturalsWeightLoss: 'Naturals lose more weight',
  coldBloom: 'Cold or cool bloom',
  firstPours: 'First pours and pour count',
};
// An own finding (docs/api/research.md §1f, SEC-04): a workspace's by its
// title, when known (`workspace`, id → title); any other is the asker's
// private one, "Your research" only when you asked (`mine`).
export function findingTitles(keys: readonly string[], own: { workspace?: Readonly<Record<string, string>>; mine?: boolean } = {}): string[] {
  const titles = keys.flatMap((k) => {
    if (RESEARCH_TITLES[k]) return [RESEARCH_TITLES[k]];
    if (!k.startsWith('own.')) return [];
    const title = own.workspace?.[k.slice('own.'.length)];
    return [title ?? (own.mine ? 'Your research' : "The asker's research")];
  });
  return [...new Set(titles)];
}

// What a suggested ratio keeps as it is (docs/api/analysis.md §8b), the rest
// of the batch moving around it: espresso keeps the dose, which the basket
// fixes, so the shot weight moves. A filter batch keeps what was typed last;
// untouched, the recipe's water, so the cup stays about the same size and
// the dose moves.
export function heldForRatio(o: { espresso: boolean; scaled: boolean; lead: ScaleField }): ScaleField {
  if (o.espresso) return 'dose';
  if (!o.scaled && o.lead === 'dose') return 'water';
  return o.lead;
}

// Does the suggested setting apply to the grinder being used now?
// ('' = no grinder chosen: a suggestion without one has no setting anyway.)
export function suggestionFitsGrinder(p: StartingParameters, grinderId: string): boolean {
  return (p.grinderId ?? '') === grinderId;
}

// A grind held from a repeated brew or a chat proposal beats the pre-fill, so
// using a suggestion with a setting for that grinder has to let it go.
export function keptOverSuggestion<T extends { grinderId: string }>(held: T | null, p: StartingParameters): T | null {
  return p.grindSetting !== null && held?.grinderId === p.grinderId ? null : held;
}

// 'repeat': taken from the brew being repeated (lib/repeatBrew.ts).
// 'grinder': the grinder's own starting point (docs/api/grinders.md §3b).
export type GrindSource = 'last' | 'suggestion' | 'recipe' | 'grinder' | 'repeat' | 'proposal' | 'none';

// What to pre-fill the grind setting with when starting a brew:
//   1. the suggested setting, when it was asked for this grinder,
//   2. else the last setting used with this grinder and recipe,
//   3. else the recipe's approximate starting point for this grinder,
//   4. else the grinder's starting point for the recipe's style or method,
//   5. else nothing.
// An old setting the dial can't read is skipped (GRIND-DIAL-24). value is the
// text for the grind box, as the grinder's dial writes it.
export function chooseGrind(opts: {
  lastSetting: number | null;
  suggestion: StartingParameters | null;
  grinderId: string;
  recipe?: Pick<Recipe, 'grindSettings'> | null;
  grinder?: (Pick<Grinder, 'startingSetting' | 'startingPoints'> & Dial) | null;
  kind?: MethodKind | null;
  style?: RecipeStyle | null;
}): { value: string; source: GrindSource } {
  const usable = (setting: number) => !opts.grinder || !isOldSetting(opts.grinder, setting);
  const s = opts.suggestion;
  if (s && s.grindSetting !== null && usable(s.grindSetting) && opts.grinderId && suggestionFitsGrinder(s, opts.grinderId)) return { value: formatGrind(s.grindSetting, opts.grinder), source: 'suggestion' };
  if (opts.lastSetting !== null) return { value: formatGrind(opts.lastSetting, opts.grinder), source: 'last' };
  const start = opts.grinderId ? opts.recipe?.grindSettings.find((g) => g.grinderId === opts.grinderId) : undefined;
  if (start && usable(start.setting)) return { value: formatGrind(start.setting, opts.grinder), source: 'recipe' };
  const own = opts.grinderId && opts.grinder ? grinderStartingPoint(opts.grinder, opts.kind ?? null, opts.style ?? null) : null;
  if (own) return { value: formatGrind(own.setting, opts.grinder), source: 'grinder' };
  return { value: '', source: 'none' };
}
