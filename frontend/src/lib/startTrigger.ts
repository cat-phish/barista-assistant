// Start trigger (docs/api/brewers.md §3, docs/api/recipes.md §5; behavior:
// docs/specs/features/F-SCALE-START.md): what starts a filter brew's clock when
// a Bluetooth scale is connected.
import type { Brewer, Recipe, StartTrigger } from '../api/types';
import { isFirstPour, isLift } from './btScale/steady';

// The forms' choices; "Use default" (null) comes before them.
export const START_TRIGGERS: Record<StartTrigger, string> = {
  button: 'Start button',
  pour: 'Weight rises',
  lift: 'Weight drops',
  either: 'Either',
};

// The recipe's when it has one, else its brewer's, else this device's setting
// (Start on first pour).
export function startTriggerFor(recipe: Pick<Recipe, 'startTrigger'> | null, brewer: Pick<Brewer, 'startTrigger'> | null, firstPour: boolean): StartTrigger {
  return recipe?.startTrigger ?? brewer?.startTrigger ?? (firstPour ? 'pour' : 'button');
}

// Whether lifting the brewer is part of the brew, so the timer says "Lifted".
export const includesLift = (trigger: StartTrigger): boolean => trigger === 'lift' || trigger === 'either';

// The timer's main button, its line while waiting, and the weight since the
// tare that starts the clock.
export const TRIGGER_WAITS: Record<Exclude<StartTrigger, 'button'>, { button: string; line: string; meets: (weightG: number) => boolean }> = {
  pour: { button: 'Tare & wait for first pour', line: 'Waiting for the first pour: it starts the clock.', meets: isFirstPour },
  lift: { button: 'Tare & wait for lift', line: 'Waiting for the lift: it starts the clock.', meets: isLift },
  either: { button: 'Tare & wait to start', line: 'Waiting for a pour or a lift: it starts the clock.', meets: (weightG) => isFirstPour(weightG) || isLift(weightG) },
};
