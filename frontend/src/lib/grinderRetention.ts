import type { StatsBrew } from '../api/types';
import { meanBy } from './stats';

// Coffee left in the grinder: beans weighed in − grounds out (docs/api/brew-logs.md §6).
// Not the water the coffee bed keeps (lib/scale.ts), which is a different thing.
export function grinderRetention(beanInGrams: number | null, groundOutGrams: number | null): { grams: number; percent: number } | null {
  if (beanInGrams === null || groundOutGrams === null || !(beanInGrams > 0) || groundOutGrams > beanInGrams) return null;
  const grams = Math.round((beanInGrams - groundOutGrams) * 100) / 100;
  return { grams, percent: Math.round((grams / beanInGrams) * 1000) / 10 };
}

// "Grinder retention 0.3 g (1.6%)", or '' without both weights.
export function grinderRetentionText(beanInGrams: number | null, groundOutGrams: number | null): string {
  const r = grinderRetention(beanInGrams, groundOutGrams);
  return r ? `Grinder retention ${r.grams} g (${r.percent}%)` : '';
}

// Insights: each grinder's average (docs/api/stats.md §11, "How the client
// counts"), the most kept first. A brew counts once, whatever its dose.
type WeighedBrew = Pick<StatsBrew, 'grinderId' | 'beanWeightInGrams' | 'groundWeightOutGrams'>;
export const brewGrinderRetention = (b: WeighedBrew) => grinderRetention(b.beanWeightInGrams, b.groundWeightOutGrams);
export function retentionByGrinder(brews: readonly WeighedBrew[]): Array<{ key: string; grams: number; percent: number; n: number }> {
  const percents = new Map(meanBy(brews, (b) => b.grinderId, (b) => brewGrinderRetention(b)?.percent ?? null).map((m) => [m.key, m.mean]));
  return meanBy(brews, (b) => b.grinderId, (b) => brewGrinderRetention(b)?.grams ?? null).map((m) => ({ key: m.key, grams: m.mean, percent: Math.round(percents.get(m.key)! * 10) / 10, n: m.n }));
}
