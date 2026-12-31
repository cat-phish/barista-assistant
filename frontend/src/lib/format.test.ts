import { describe, expect, it } from 'vitest';
import { formatDoseLine, formatListDay, formatRatio, formatTime, localDateInput, maskTime, nudgeGrams, parseDecimal, parseTime, timerAmounts, toDateInput } from './format';

describe('parseDecimal', () => {
  const dose = { scale: 2, min: 0, max: 1000, exclusiveMin: true, exclusiveMax: true };
  it('accepts dots and commas', () => {
    expect(parseDecimal('18.5', dose)).toEqual({ ok: true, value: 18.5 });
    expect(parseDecimal(' 18,25 ', dose)).toEqual({ ok: true, value: 18.25 });
  });
  it('mirrors the API limits', () => {
    expect(parseDecimal('15.123', dose)).toMatchObject({ ok: false, error: 'At most 2 decimal places' });
    expect(parseDecimal('0', dose)).toMatchObject({ ok: false, error: 'Must be more than 0' });
    expect(parseDecimal('1000', dose)).toMatchObject({ ok: false, error: 'Must be less than 1000' });
    expect(parseDecimal('100', { scale: 1, min: 0, max: 100 })).toEqual({ ok: true, value: 100 });
    expect(parseDecimal('93.25', { scale: 1, min: 0, max: 100 })).toMatchObject({ ok: false, error: 'At most 1 decimal place' });
  });
  it('rejects non-numbers', () => {
    for (const bad of ['', 'abc', '-5', '1e3', '1.2.3']) expect(parseDecimal(bad, dose).ok, bad).toBe(false);
  });
});

describe('time', () => {
  it('fills a time field typed without a colon from the right', () => {
    expect(maskTime('')).toBe('');
    expect(maskTime('0')).toBe('0:00');
    expect(maskTime('3')).toBe('0:03');
    expect(maskTime('33')).toBe('0:33');
    expect(maskTime('330')).toBe('3:30');
    expect(maskTime('1030')).toBe('10:30');
    expect(maskTime('160000')).toBe('16:00:00');
    expect(maskTime('1680000')).toBe('168:00:00');
    expect(maskTime('16800001')).toBe('168:00:00'); // 7 digits at most
    // Typing on: the next digit shifts in.
    expect(maskTime('0:033')).toBe('0:33');
    expect(maskTime('0:330')).toBe('3:30');
    // Backspace drops the last digit.
    expect(maskTime('3:3')).toBe('0:33');
    // A colon typed in full, and saved values, stay as they are.
    expect(maskTime('3:30')).toBe('3:30');
    expect(maskTime('0:05')).toBe('0:05');
    expect(maskTime('16:00:00')).toBe('16:00:00');
    expect(parseTime(maskTime('330'))).toEqual({ ok: true, value: 210 });
  });
  it('formats and parses m:ss', () => {
    expect(formatTime(150)).toBe('2:30');
    expect(formatTime(5)).toBe('0:05');
    expect(parseTime('2:30')).toEqual({ ok: true, value: 150 });
    expect(parseTime('45')).toEqual({ ok: true, value: 45 });
    // Long cold brews: hours, up to 7 days.
    expect(formatTime(57600)).toBe('16:00:00');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(parseTime('16:00:00')).toEqual({ ok: true, value: 57600 });
    expect(parseTime('169:00:00').ok).toBe(false);
    expect(parseTime('2:75').ok).toBe(false);
    expect(parseTime('abc').ok).toBe(false);
    expect(parseTime('604801').ok).toBe(false); // over 7 days
  });
});

describe('dates and ratios', () => {
  it('handles dates as calendar days', () => {
    expect(toDateInput('2026-10-01T00:00:00.000Z')).toBe('2026-10-01');
    expect(toDateInput(null)).toBe('');
    expect(localDateInput(new Date(2026, 9, 19, 23, 59))).toBe('2026-10-19'); // local, not UTC
  });
  it('formats brew ratios', () => {
    expect(formatRatio(15, 250)).toBe('1:16.7');
    expect(formatRatio(18, 36)).toBe('1:2');
  });
  it('formats dose lines, with the ice of a flash chilled brew counted in', () => {
    expect(formatDoseLine(15, 250, 220, null)).toBe('15 g : 250 g (1:16.7)');
    expect(formatDoseLine(15, 150, 225, 100)).toBe('15 g : 250 g (150 g water + 100 g ice · 1:16.7)');
    expect(formatDoseLine(18, null, 36, null)).toBe('18 g → 36 g (1:2)');
    expect(formatDoseLine(18, null, 36, null, 'ml')).toBe('18 g → 36 ml (1:2)'); // EASY-MODE-15
    expect(formatDoseLine(15, 250, 220, null, 'ml')).toBe('15 g : 250 g (1:16.7)');
  });
});

describe('timerAmounts (PREP-WEIGH-15)', () => {
  const none = { doseGrams: null, waterGrams: null, iceGrams: null, yieldGrams: null };
  it.each([
    ['filter, stovetop, other', { doseGrams: 15, waterGrams: 250 }, '15 g → 250 g · 1:16.7'],
    ['flash chilled, counting the ice', { doseGrams: 15, waterGrams: 150, iceGrams: 100 }, '15 g → 150 g + 100 g ice · 1:16.7'],
    ['espresso', { doseGrams: 18, yieldGrams: 36 }, '18 g → 36 g · 1:2'],
    ['no water', { doseGrams: 15 }, '15 g'],
    ['no dose', { waterGrams: 250 }, '250 g'],
    ['no amounts', {}, ''],
  ])('%s', (_brew, amounts, line) => {
    expect(timerAmounts({ ...none, ...amounts })).toBe(line);
  });
  it('EASY-MODE-15: an espresso by volume has its shot in ml, and water stays in g', () => {
    expect(timerAmounts({ ...none, doseGrams: 18, yieldGrams: 36 }, 'ml')).toBe('18 g → 36 ml · 1:2');
    expect(timerAmounts({ ...none, doseGrams: 15, waterGrams: 250 }, 'ml')).toBe('15 g → 250 g · 1:16.7');
  });
});

describe('formatListDay', () => {
  const now = new Date(2026, 9, 26);
  it('is the calendar date, no time zone shift, with the year only outside this one', () => {
    expect(formatListDay('2026-10-01T00:00:00.000Z', now)).toMatch(/1(?!\d)/);
    expect(formatListDay('2026-10-01T00:00:00.000Z', now)).not.toMatch(/2026|30/);
    expect(formatListDay('2025-12-31', now)).toMatch(/2025/);
    expect(formatListDay('2025-12-31', now)).toMatch(/31/);
  });
});

describe('nudgeGrams', () => {
  it('adds and removes grams', () => {
    expect(nudgeGrams('250', 1)).toBe('251');
    expect(nudgeGrams('250', -5)).toBe('245');
    expect(nudgeGrams('250,5', -1)).toBe('249.5');
    expect(nudgeGrams('0.1', 0.2)).toBe('0.3');
  });
  it('starts an empty box from 0 and empties it at 0', () => {
    expect(nudgeGrams('', 5)).toBe('5');
    expect(nudgeGrams('3', -5)).toBe('');
    expect(nudgeGrams('5', -5)).toBe('');
  });
});
