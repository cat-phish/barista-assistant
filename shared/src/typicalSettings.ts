// Which of a grinder's typical settings a recipe uses (docs/api/grinders.md
// §3b, "Typical settings").
import { COLD_STYLES, type GrinderTypicalSetting, type MethodKind, type RecipeStyle } from "./equipment.js";
import { isOldSetting, type Dial } from "./grindDial.js";

// The row for the recipe's style, else the one for its method. A cold style has
// only its own, since cold coffee is ground differently (GRINDER-DATA-18). An
// old setting the dial can't read isn't used (GRIND-DIAL-24).
export function typicalSettingFor(
  grinder: Pick<Dial, "dialStyle"> & { typicalSettings: GrinderTypicalSetting[] | null },
  method: MethodKind,
  style: RecipeStyle | null,
): GrinderTypicalSetting | null {
  const rows = (grinder.typicalSettings ?? []).filter((r) => r.method === method && !isOldSetting(grinder, r.from) && !isOldSetting(grinder, r.to));
  const row = (of: RecipeStyle | null) => rows.find((r) => r.style === of) ?? null;
  return (style && row(style)) ?? (style && COLD_STYLES.includes(style) ? null : row(null));
}
