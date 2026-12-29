// What a scale's weight means for the brew (docs/specs/features/F-BT-SCALE.md):
// plain functions with no browser calls, like bookoo.ts.

// Near starts 10 g or 10% below the target, whichever is smaller (BT-SCALE-22).
export function nearTarget(weightG: number, targetG: number): 'near' | 'over' | null {
  if (weightG > targetG) return 'over';
  // To the scale's 0.01 g, so 36 g is near from 32.4 g exactly.
  const near = Math.round((targetG - Math.min(10, targetG * 0.1)) * 100) / 100;
  return weightG >= near ? 'near' : null;
}

const FIRST_POUR_G = 2;

// Whether the weight since the tare means pouring has begun (BT-SCALE-31).
export const isFirstPour = (weightG: number): boolean => weightG > FIRST_POUR_G;

const LIFT_G = 20; // to tune on the real scale

// Whether the weight since the tare means the brewer was lifted off (SCALE-START-7).
export const isLift = (weightG: number): boolean => weightG < -LIFT_G;

const STEADY_MS = 1000;
const STEADY_G = 0.3; // to tune on the real scale

// The weight that is holding steady: readings over 1 second that differ by no
// more than 0.3 g. The lowest of them is the one that held; null = none.
function steadyWindow() {
  let recent: { weightG: number; atMs: number }[] = [];
  return {
    add(weightG: number, atMs: number): number | null {
      recent.push({ weightG, atMs });
      // Keep one reading that is a full second old, and those after it.
      while (recent[1] && atMs - recent[1].atMs >= STEADY_MS) recent.shift();
      if (atMs - recent[0]!.atMs < STEADY_MS) return null;
      const weights = recent.map((r) => r.weightG);
      const lowest = Math.min(...weights);
      // To the scale's 0.01 g, so 251.2 to 251.5 g is 0.3 exactly.
      return Math.round((Math.max(...weights) - lowest) * 100) <= STEADY_G * 100 ? lowest : null;
    },
    clear(): void {
      recent = [];
    },
  };
}

// The highest weight that held steady (BT-SCALE-24).
export function steadyPeak() {
  const steady = steadyWindow();
  let highest = 0;
  return {
    add(weightG: number, atMs: number): void {
      highest = Math.max(highest, steady.add(weightG, atMs) ?? 0);
    },
    gap: steady.clear, // the connection was lost: what came before can't hold on
    restart(): void {
      steady.clear();
      highest = 0;
    },
    highest: () => highest,
  };
}

// Whether the brewer is off the scale (SCALE-START-22): more than 20 g below
// the last steady weight, which stays the one to come back to while it's lifted.
// Before the clock starts nothing counts as lifted; the weight is only followed.
export function liftWatch() {
  const steady = steadyWindow();
  let last: number | null = null;
  return {
    add(weightG: number, atMs: number, brewing: boolean): boolean {
      // To the scale's 0.01 g, so 20 g below is not more than 20.
      const lifted = brewing && last !== null && Math.round((last - weightG) * 100) > LIFT_G * 100;
      if (lifted) steady.clear();
      else last = steady.add(weightG, atMs) ?? last;
      return lifted;
    },
    // The connection was lost. Before the brew the weight is forgotten too: a
    // scale switched off and on zeroes with everything on it.
    gap(brewing: boolean): void {
      steady.clear();
      if (!brewing) last = null;
    },
    // A tare: from zero.
    restart(): void {
      steady.clear();
      last = 0;
    },
  };
}
