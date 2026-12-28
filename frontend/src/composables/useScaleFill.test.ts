import { reactive } from 'vue';
import { describe, expect, it } from 'vitest';
import { emptyDraft } from '../lib/brewDraft';
import { useScaleFill } from './useScaleFill';

function setup() {
  const draft = reactive({ ...emptyDraft(), water: '250', vesselId: 'v1', vesselGrams: 400 });
  return { draft, ...useScaleFill(draft) };
}

describe('the final weight on the log form (F-BT-SCALE)', () => {
  it('BT-SCALE-25, 28: a filter brew gets it as Water, and its yield is left alone', () => {
    const { draft, fill, fromScale } = setup();
    fill(251.2, 'filter');
    expect(draft).toMatchObject({ water: '251.2', yieldGrams: '', vesselId: 'v1', vesselGrams: 400 });
    expect(fromScale.value).toBe('water');
  });
  it('BT-SCALE-25, 28: an espresso gets it as Shot weight, weighed directly', () => {
    const { draft, fill, fromScale } = setup();
    fill(36.4, 'espresso');
    expect(draft).toMatchObject({ water: '250', yieldGrams: '36.4', vesselId: '', vesselGrams: null });
    expect(fromScale.value).toBe('yieldGrams');
  });
  it.each([
    [251.2, 'stovetop'],
    [251.2, 'other'],
    [251.2, null],
    [null, 'filter'],
    [null, 'espresso'],
  ] as const)('BT-SCALE-25, 27: %s g for %s changes nothing', (grams, kind) => {
    const { draft, fill, fromScale } = setup();
    const before = { ...draft };
    fill(grams, kind);
    expect(draft).toEqual(before);
    expect(fromScale.value).toBeNull();
  });
  it('BT-SCALE-26: the note goes once the value is changed by hand', () => {
    const { draft, fill, fromScale } = setup();
    fill(251.2, 'filter');
    draft.water = '252';
    expect(fromScale.value).toBeNull();
  });
  it('BT-SCALE-26: the next brew starts from the planned water again', () => {
    const { draft, fill, fromScale, undo } = setup();
    fill(251.2, 'filter');
    undo();
    expect(draft.water).toBe('250');
    expect(fromScale.value).toBeNull();
  });
  it('BT-SCALE-26: the next brew starts without the last shot weight, in the vessel it had', () => {
    const { draft, fill, fromScale, undo } = setup();
    fill(36.4, 'espresso');
    undo();
    expect(draft).toMatchObject({ yieldGrams: '', vesselId: 'v1', vesselGrams: 400 });
    expect(fromScale.value).toBeNull();
  });
  it('undo without a fill leaves what was typed', () => {
    const { draft, undo } = setup();
    draft.water = '260';
    undo();
    expect(draft.water).toBe('260');
  });
});
