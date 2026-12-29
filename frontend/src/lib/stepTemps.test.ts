import { describe, expect, it } from 'vitest';
import { fixedTempText, followText, isOffsetText, parseStepTemp, stepTempLine, stepTempText } from './stepTemps';

const ok = (c: number | null, offsetC: number | null) => ({ ok: true, value: { c, offsetC } });

describe('typing a step temperature', () => {
  it('STEP-TEMPS-1: a sign makes it an offset', () => {
    expect(parseStepTemp('86', 'c')).toEqual(ok(86, null));
    expect(parseStepTemp('-6', 'c')).toEqual(ok(null, -6));
    expect(parseStepTemp(' − 6 ', 'c')).toEqual(ok(null, -6));
    expect(parseStepTemp('+2,5', 'c')).toEqual(ok(null, 2.5));
    for (const zero of ['+0', '-0', '−0']) expect(parseStepTemp(zero, 'c'), zero).toEqual(ok(null, 0));
    expect(parseStepTemp(' ', 'c')).toEqual(ok(null, null));
    expect(['86', '', '-6', '−6', ' +0'].map(isOffsetText)).toEqual([false, false, true, true, true]);
  });

  it('STEP-TEMPS-7: refuses anything else', () => {
    for (const bad of ['*0.93', '-', '--6', '6-', '-6x']) expect(parseStepTemp(bad, 'c'), bad).toEqual({ ok: false, error: 'Enter a number' });
    for (const bad of ['-101', '+100.5']) expect(parseStepTemp(bad, 'c'), bad).toEqual({ ok: false, error: 'Must be between −100 and +100' });
    expect(parseStepTemp('-181', 'f')).toEqual({ ok: false, error: 'Must be between −180 and +180' });
    expect(parseStepTemp('120', 'c').ok).toBe(false);
  });

  it('STEP-TEMPS-2: shows it with its sign, and the result under it', () => {
    expect([-6, 2, 0, 2.5].map((offset) => stepTempText(null, offset, 'c'))).toEqual(['−6', '+2', '+0', '+2.5']);
    expect(stepTempText(86, null, 'c')).toBe('86');
    expect(stepTempText(null, null, 'c')).toBe('');
    expect(stepTempLine('-6', 92, 'c')).toBe('= 86 °C');
    expect(stepTempLine('-6', 89, 'c')).toBe('= 83 °C');
    expect(stepTempLine('+5', 98, 'c')).toBe('= 100 °C');
    for (const [text, target] of [['86', 92], ['', 92], ['-', 92], ['-6', null]] as const) expect(stepTempLine(text, target, 'c'), text).toBeNull();
  });

  it('STEP-TEMPS-5: °F degrees come back as typed', () => {
    expect(parseStepTemp('-6', 'f')).toEqual(ok(null, -3.33));
    expect(stepTempText(null, -3.33, 'f')).toBe('−6');
    expect(stepTempLine('-6', 92.2, 'f')).toBe('= 192 °F');
    for (let tenths = -1800; tenths <= 1800; tenths += 1) {
      const text = stepTempText(null, tenths / 18, 'f');
      const parsed = parseStepTemp(text, 'f');
      expect(parsed.ok && stepTempText(null, parsed.value.offsetC, 'f'), text).toBe(text);
    }
  });
});

describe('turning one into the other', () => {
  it('STEP-TEMPS-13: a fixed one follows the target by the degrees shown', () => {
    expect(followText('85', '94', 'c')).toBe('−9');
    expect(followText('94', '94', 'c')).toBe('+0');
    expect(followText('192', '198', 'f')).toBe('−6');
    for (const [text, target] of [['', '94'], ['-6', '94'], ['hot', '94'], ['85', ''], ['85', 'hot']] as const) expect(followText(text, target, 'c'), text).toBe(text);
  });
  it('STEP-TEMPS-23: an offset becomes the temperature it gave', () => {
    expect(fixedTempText('−6', 92, 'c')).toBe('86');
    expect(fixedTempText('−6', 92.2, 'f')).toBe('192');
    expect(fixedTempText('86', 92, 'c')).toBe('86');
    expect(fixedTempText('−6', null, 'c')).toBe('');
  });
});
