// What a scale's weight means for the brew (docs/specs/features/F-BT-SCALE.md):
// plain functions with no browser calls, like bookoo.ts.

// Near starts 10 g or 10% below the target, whichever is smaller (BT-SCALE-22).
export function nearTarget(weightG: number, targetG: number): 'near' | 'over' | null {
  if (weightG > targetG) return 'over';
  // To the scale's 0.01 g, so 36 g is near from 32.4 g exactly.
  const near = Math.round((targetG - Math.min(10, targetG * 0.1)) * 100) / 100;
  return weightG >= near ? 'near' : null;
}

export const ZERO_G = 0.5; // this close to zero counts as zero
const FIRST_POUR_G = 2;

// Whether the weight since the tare means pouring has begun (BT-SCALE-31).
export const isFirstPour = (weightG: number): boolean => weightG > FIRST_POUR_G;

const LIFT_G = 20; // to tune on the real scale

// Whether the weight since the tare means the brewer was lifted off (SCALE-START-7).
export const isLift = (weightG: number): boolean => weightG < -LIFT_G;

// What a box's weight is rounded to, in grams: 1 for water and any yield but an
// espresso's, 0.1 for the rest. It decides how steady the weight has to be
// (SCALE-WEIGH-1).
export type RoundTo = 1 | 0.1;
export const toleranceG = (roundTo: RoundTo): number => (roundTo === 1 ? 0.5 : 0.3); // to tune on the real scale

// With a vessel, what's in it is rounded, not the total (SCALE-WEIGH-3): 544.3 g
// in a 312.4 g vessel is 232 g, so 544.4. Counted in the scale's 0.01 g.
export function roundWeight(weightG: number, roundTo: RoundTo, vesselG = 0): number {
  const step = roundTo * 100;
  return (Math.round(Math.round((weightG - vesselG) * 100) / step) * step + Math.round(vesselG * 100)) / 100;
}

const FLOW_MS = 1000;

// The scale's flow, averaged over the last second of packets and never below 0
// (POUR-RATE-7); null before the first one.
export function flowAverage() {
  let recent: { flowGs: number; atMs: number }[] = [];
  return {
    add(flowGs: number, atMs: number): void {
      recent = [...recent.filter((r) => atMs - r.atMs < FLOW_MS), { flowGs, atMs }];
    },
    average: (): number | null => (recent.length ? Math.max(0, recent.reduce((sum, r) => sum + r.flowGs, 0) / recent.length) : null),
    clear(): void {
      recent = [];
    },
  };
}

const STEADY_MS = 1000;

// The last second of readings, and the weight they hold steady at.
export function steadyWindow() {
  let recent: { weightG: number; atMs: number }[] = [];
  return {
    add(weightG: number, atMs: number): void {
      recent.push({ weightG, atMs });
      // Keep one reading that is a full second old, and those after it.
      while (recent[1] && atMs - recent[1].atMs >= STEADY_MS) recent.shift();
    },
    // The middle reading, if they span a second and differ by no more than the
    // tolerance; else null.
    steady(withinG: number): number | null {
      const [first, last] = [recent[0], recent.at(-1)];
      if (!first || !last || last.atMs - first.atMs < STEADY_MS) return null;
      const weights = recent.map((r) => r.weightG).sort((a, b) => a - b);
      // To the scale's 0.01 g, so 251.2 to 251.5 g is 0.3 exactly.
      const spread = Math.round((weights.at(-1)! - weights[0]!) * 100);
      return spread <= withinG * 100 ? weights[weights.length >> 1]! : null;
    },
    lastMs: () => recent.at(-1)?.atMs ?? Number.NEGATIVE_INFINITY,
    clear(): void {
      recent = [];
    },
  };
}

// The highest weight that held steady (BT-SCALE-24).
export function steadyPeak(withinG: number) {
  const steady = steadyWindow();
  let highest = 0;
  return {
    add(weightG: number, atMs: number): void {
      steady.add(weightG, atMs);
      highest = Math.max(highest, steady.steady(withinG) ?? 0);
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
      else {
        steady.add(weightG, atMs);
        last = steady.steady(toleranceG(0.1)) ?? last;
      }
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
