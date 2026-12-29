// The Weigh button's steps (docs/specs/features/F-SCALE-WEIGH.md, SCALE-WEIGH-9
// to 13 and 18): which prompt comes next, as plain functions over readings.
// The taring and the screen are in components/WeighSteps.vue.
import { roundWeight } from './steady';

// clear: take everything off. vessel: put the vessel back with the coffee in it.
// Weighed directly: empty: put an empty vessel on; pour: pour the coffee in.
// end: weighed, no prompt left.
export type WeighPrompt = 'clear' | 'vessel' | 'empty' | 'pour' | 'end';

export interface WeighSteps {
  prompt: WeighPrompt;
  highestG: number | null; // clear: what the weight has to fall from
  filledG: number | null; // the last weight filled in
  unsteadySinceMs: number | null; // something is on the scale, and not steady
  unsettled: boolean; // for 10 seconds now
}
export interface Weighing {
  weightG: number;
  steadyG: number | null; // the steady weight, if there is one
  atMs: number;
}
export type Act = 'tare' | { fillG: number } | null;

const CLEARED_G = 20;
const VESSEL_ON_G = 2;
const COFFEE_G = 0.5;
const NOTHING_G = 0.5; // this or less: nothing is on the scale
const UNSETTLED_MS = 10_000;

export const startSteps = (): WeighSteps => ({ prompt: 'clear', highestG: null, filledG: null, unsteadySinceMs: null, unsettled: false });

// The app tared, after the first prompt or with the empty vessel on.
export function afterTare(steps: WeighSteps, vesselG: number | null): WeighSteps {
  return { ...startSteps(), prompt: steps.prompt !== 'clear' ? 'pour' : vesselG === null ? 'empty' : 'vessel' };
}

// vesselG: the chosen vessel's own weight; null = weighed directly.
export function weighStep(before: WeighSteps, { weightG, steadyG, atMs }: Weighing, vesselG: number | null): { steps: WeighSteps; act: Act } {
  const unsteadySinceMs = steadyG !== null || weightG <= NOTHING_G ? null : (before.unsteadySinceMs ?? atMs);
  const steps = { ...before, unsteadySinceMs, unsettled: unsteadySinceMs !== null && atMs - unsteadySinceMs >= UNSETTLED_MS };
  const fill = (fillG: number): { steps: WeighSteps; act: Act } => ({ steps: { ...steps, filledG: fillG }, act: fillG === steps.filledG ? null : { fillG } });

  switch (steps.prompt) {
    case 'clear':
      // Only steady weights raise it: a press on the scale isn't one to fall from.
      steps.highestG = Math.max(steps.highestG ?? weightG, steadyG ?? Number.NEGATIVE_INFINITY);
      if (steadyG !== null && steps.highestG - steadyG > CLEARED_G) return { steps, act: 'tare' };
      break;
    case 'vessel':
      if (steadyG !== null && vesselG !== null && roundWeight(steadyG - vesselG, 1) > 0) {
        steps.prompt = 'end';
        return fill(roundWeight(steadyG, 1, vesselG));
      }
      break;
    case 'empty':
      if (steadyG !== null && steadyG > VESSEL_ON_G) return { steps, act: 'tare' };
      break;
    case 'pour':
      if (steadyG !== null && steadyG > COFFEE_G) return fill(roundWeight(steadyG, 1));
      break;
  }
  return { steps, act: null };
}
