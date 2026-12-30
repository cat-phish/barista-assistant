// Grind settings in the Insights charts (GRIND-DIAL-16). A dial with turns is
// spaced by its total clicks and written the way the dial does.
import { hasTurns, PLAIN_DIAL, writeDial, type Dial } from './grindDial';

// On an axis or in a tooltip. An average can fall between two clicks.
export function grindTick(n: number, dial: Dial): string {
  if (!hasTurns(dial)) return String(Math.round(n * 100) / 100);
  return n < 0 ? '' : writeDial(dial, Math.round(n)); // an axis can start below 0
}

// In a chart's table, with the clicks too: Add to chat sends the table to the
// AI, which works in total clicks (GRIND-DIAL-28).
export function grindCell(n: number, dial: Dial): string | number {
  const clicks = Math.round(n);
  return hasTurns(dial) ? `${grindTick(n, dial)} (${clicks} click${clicks === 1 ? '' : 's'})` : n;
}

// The dial that labels an axis several grinders share, or null when their
// dials differ: the axis then shows the stored numbers.
export function axisDial(dials: readonly Dial[]): Dial | null {
  const first = dials[0] ?? PLAIN_DIAL;
  return dials.every((d) => (Object.keys(PLAIN_DIAL) as Array<keyof Dial>).every((k) => d[k] === first[k])) ? first : null;
}
