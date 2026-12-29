import { describe, expect, it } from 'vitest';
import type { StartTrigger } from '../api/types';
import { startTriggerFor, TRIGGER_WAITS } from './startTrigger';

const chose = (startTrigger: StartTrigger | null) => ({ startTrigger });

describe('startTriggerFor (F-SCALE-START)', () => {
  it("SCALE-START-8: the recipe's wins, then its brewer's, then this device's setting", () => {
    expect(startTriggerFor(chose('button'), chose('lift'), true)).toBe('button');
    expect(startTriggerFor(chose(null), chose('lift'), true)).toBe('lift');
    expect(startTriggerFor(chose(null), chose('lift'), false)).toBe('lift');
    expect(startTriggerFor(null, chose('either'), false)).toBe('either');
    expect(startTriggerFor(chose(null), chose(null), true)).toBe('pour');
    expect(startTriggerFor(chose(null), chose(null), false)).toBe('button');
    expect(startTriggerFor(null, null, true)).toBe('pour');
  });
});

describe('what each trigger waits for (F-SCALE-START)', () => {
  it.each([
    ['pour', [2.01], [2, 0, -412]],
    ['lift', [-20.01, -412], [-20, 0, 125]],
    ['either', [2.01, -20.01], [2, 0, -20]],
  ] as const)('SCALE-START-7: %s starts the clock at %s g, not at %s g', (trigger, starts, waits) => {
    for (const grams of starts) expect(TRIGGER_WAITS[trigger].meets(grams), `${grams}`).toBe(true);
    for (const grams of waits) expect(TRIGGER_WAITS[trigger].meets(grams), `${grams}`).toBe(false);
  });
});
