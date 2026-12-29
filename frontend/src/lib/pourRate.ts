// Pour rates on bloom and pour steps (docs/specs/features/F-POUR-RATE.md): the
// rate worked out from a step's grams and time, and a brew's target from it.
import type { StepFields } from '../api/types';
import { formatGrams, formatTime } from './format';
import { isWaterStep, pourAmounts } from './steps';
import { round1 } from './units';

const WAITING_GS = 2; // this slow, a step's time includes waiting (POUR-RATE-3)

// The slowest rate that gets the water in on time, unrounded; null without a
// time or added water.
export const workedOutRate = (addedG: number | null, durationSec: number | null): number | null =>
  addedG !== null && addedG > 0 && durationSec ? addedG / durationSec : null;
const includesWaiting = (rate: number): boolean => round1(rate) <= WAITING_GS;
const tooSlow = (typed: number, needed: number): boolean => round1(typed) < round1(needed);

// The recipe form's Pour rate box: the grey rate in it, and the line under it.
export function pourRateNote(addedG: number | null, durationSec: number | null, typed: number | null): { workedOut: string | null; line: string | null } {
  const rate = workedOutRate(addedG, durationSec);
  if (rate === null) return { workedOut: null, line: null };
  if (typed !== null) {
    const line = tooSlow(typed, rate) ? `Too slow: +${formatGrams(addedG!)} g in ${formatTime(durationSec!)} needs at least ${round1(rate)} g/s` : null;
    return { workedOut: null, line };
  }
  return includesWaiting(rate) ? { workedOut: null, line: 'Looks like this time includes waiting' } : { workedOut: `≈ ${round1(rate)}`, line: null };
}

type PourStep = Pick<StepFields, 'stepType' | 'durationSec' | 'targetWaterGrams' | 'pourRateGs'>;
// Each step's target rate in a brew, unrounded (POUR-RATE-5): a typed one,
// raised when the batch needs it, or the worked-out one. own: the same steps
// as the recipe has them, which decide whether a time includes waiting.
export function pourTargets(own: readonly PourStep[], brew: readonly PourStep[]): Array<number | null> {
  const ownAdded = pourAmounts([...own]);
  const added = pourAmounts([...brew]);
  return brew.map((s, i) => {
    if (!isWaterStep(s.stepType)) return null;
    const rate = workedOutRate(added[i]!, s.durationSec);
    if (s.pourRateGs !== null) return rate !== null && tooSlow(s.pourRateGs, rate) ? rate : s.pourRateGs;
    const ownRate = workedOutRate(ownAdded[i] ?? null, own[i]?.durationSec ?? null);
    return ownRate === null || includesWaiting(ownRate) ? null : rate;
  });
}
