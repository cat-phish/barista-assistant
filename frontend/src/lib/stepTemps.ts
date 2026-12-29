// A recipe step's Pour temp and Set kettle to, as typed (docs/api/recipes.md §5):
// "86" is fixed; with a sign ("−6", "+2", "+0") it's an offset from the recipe's
// water temp and follows it. resolveStepTemps (lib/scale.ts) works them out.
import type { TemperatureUnit } from '../api/types';
import { formatGrams, parseDecimal, type Parsed } from './format';
import { resolveStepTemps } from './scale';
import { formatTemp, parseTemp, round1, tempText } from './units';

const SIGN = /^[-−+]/;
export const isOffsetText = (text: string): boolean => SIGN.test(text.trim());
const signed = (n: number): string => `${n < 0 ? '−' : '+'}${formatGrams(Math.abs(n))}`;

// The box's text for a stored temperature. An offset shows to 0.1 °F, so what
// was typed comes back: 6 °F is stored as 3.33 °C.
export function stepTempText(c: number | null | undefined, offsetC: number | null | undefined, unit: TemperatureUnit): string {
  if (offsetC == null) return tempText(c, unit);
  return signed(unit === 'f' ? round1(offsetC * 1.8) : offsetC);
}

// The box's text -> what to store, °C: a fixed temperature, an offset or neither.
export function parseStepTemp(text: string, unit: TemperatureUnit): Parsed<{ c: number | null; offsetC: number | null }> {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, value: { c: null, offsetC: null } };
  if (!isOffsetText(trimmed)) {
    const fixed = parseTemp(trimmed, unit);
    return fixed.ok ? { ok: true, value: { c: fixed.value, offsetC: null } } : fixed;
  }
  const max = unit === 'f' ? 180 : 100;
  const size = parseDecimal(trimmed.replace(SIGN, ''), { scale: unit === 'f' ? 1 : 2, min: 0, max });
  if (!size.ok) return size.error.startsWith('Must be') ? { ok: false, error: `Must be between −${max} and +${max}` } : size;
  const offsetC = unit === 'f' ? Math.round((size.value / 1.8) * 100) / 100 : size.value;
  return { ok: true, value: { c: null, offsetC: offsetC && !trimmed.startsWith('+') ? -offsetC : offsetC } };
}

// What an offset gives at the recipe's water temp; null when it isn't one, or there's none.
function resolved(text: string, targetC: number | null, unit: TemperatureUnit): number | null {
  const parsed = parseStepTemp(text, unit);
  if (targetC === null || !parsed.ok || parsed.value.offsetC === null) return null;
  return resolveStepTemps([{ targetTempC: null, tempOffsetC: parsed.value.offsetC }], targetC)[0]!.targetTempC;
}
// The line under the box: "= 86 °C".
export function stepTempLine(text: string, targetC: number | null, unit: TemperatureUnit): string | null {
  const c = resolved(text, targetC, unit);
  return c === null ? null : `= ${formatTemp(c, unit)}`;
}

// A fixed temperature as the offset it is from the target, both as typed, so
// 192 °F under 198 °F is −6. Anything else stays as it is.
export function followText(text: string, target: string, unit: TemperatureUnit): string {
  if (!parseTemp(text, unit).ok || !parseTemp(target, unit).ok) return text;
  const typed = (t: string) => Number(t.trim().replace(',', '.'));
  return signed(round1(typed(text) - typed(target)));
}
// An offset as the temperature it gives; a fixed one stays.
export const fixedTempText = (text: string, targetC: number | null, unit: TemperatureUnit): string =>
  isOffsetText(text) ? tempText(resolved(text, targetC, unit), unit) : text;
