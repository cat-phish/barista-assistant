// What a scale's weight means for the brew (docs/specs/features/F-BT-SCALE.md):
// plain functions with no browser calls, like bookoo.ts.

// Near starts 10 g or 10% below the target, whichever is smaller (BT-SCALE-22).
export function nearTarget(weightG: number, targetG: number): 'near' | 'over' | null {
  if (weightG > targetG) return 'over';
  // To the scale's 0.01 g, so 36 g is near from 32.4 g exactly.
  const near = Math.round((targetG - Math.min(10, targetG * 0.1)) * 100) / 100;
  return weightG >= near ? 'near' : null;
}

const FIRST_POUR_G = 2; // to tune on the real scale

// Whether the weight since the tare means pouring has begun (BT-SCALE-31).
export const isFirstPour = (weightG: number): boolean => weightG > FIRST_POUR_G;

const STEADY_MS = 1000;
const STEADY_G = 0.3; // to tune on the real scale

// The highest weight that held steady (BT-SCALE-24): readings over 1 second
// that differ by no more than 0.3 g. The lowest of them is the one that held.
export function steadyPeak() {
  let recent: { weightG: number; atMs: number }[] = [];
  let highest = 0;
  const gap = (): void => {
    recent = [];
  };
  return {
    add(weightG: number, atMs: number): void {
      recent.push({ weightG, atMs });
      // Keep one reading that is a full second old, and those after it.
      while (recent[1] && atMs - recent[1].atMs >= STEADY_MS) recent.shift();
      if (atMs - recent[0]!.atMs < STEADY_MS) return;
      const weights = recent.map((r) => r.weightG);
      const lowest = Math.min(...weights);
      // To the scale's 0.01 g, so 251.2 to 251.5 g is 0.3 exactly.
      if (Math.round((Math.max(...weights) - lowest) * 100) <= STEADY_G * 100) highest = Math.max(highest, lowest);
    },
    gap, // the connection was lost: what came before can't hold on
    restart(): void {
      gap();
      highest = 0;
    },
    highest: () => highest,
  };
}
