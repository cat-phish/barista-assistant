// The fixed lists for brewers, grinders and recipe styles (docs/schema.md §5),
// kept as varchars in the database. Re-exported by schema.ts.
export const GRINDER_ADJUSTMENTS = ["stepped", "stepless"] as const;
export const BURR_TYPES = ["conical", "flat"] as const;
export const GRINDER_POWER = ["manual", "electric"] as const;
// How a grinder's typical settings are shifted to fit it (docs/api/grinders.md §3b, "Calibration offset").
export const OFFSET_MODES = ["learned", "typed", "off"] as const;
export type OffsetMode = (typeof OFFSET_MODES)[number];
// Machine capabilities: who controls pre-infusion, flow and pressure.
export const PREINFUSION_MODES = ["none", "automatic", "manual"] as const;
export const PROFILE_CONTROLS = ["none", "manual", "programmable"] as const;
// What starts a filter brew's clock (docs/api/brewers.md §3): the Start button,
// the weight rising (a pour), dropping (the brewer is lifted), or either of
// the two. Null in the database = the next level decides.
export const START_TRIGGERS = ["button", "pour", "lift", "either"] as const;
export type StartTrigger = (typeof START_TRIGGERS)[number];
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
