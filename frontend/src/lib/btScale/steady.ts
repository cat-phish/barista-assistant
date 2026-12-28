// What a scale's weight means for the brew (docs/specs/features/F-BT-SCALE.md):
// plain functions with no browser calls, like bookoo.ts.

// Near starts 10 g or 10% below the target, whichever is smaller (BT-SCALE-22).
export function nearTarget(weightG: number, targetG: number): 'near' | 'over' | null {
  if (weightG > targetG) return 'over';
  // To the scale's 0.01 g, so 36 g is near from 32.4 g exactly.
  const near = Math.round((targetG - Math.min(10, targetG * 0.1)) * 100) / 100;
  return weightG >= near ? 'near' : null;
}
