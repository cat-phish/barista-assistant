import { describe, expect, it } from 'vitest';
import type { Brewer, Grinder, MachineCapabilities } from '../api/types';
import { adjustmentLabel, brewerForm, brewerInput, parseGroundsRetention, burrLabel, grinderForm, grinderSummary, machineSummary, parseGrinderForm, powerLabel, RECIPE_STYLES, STYLES_BY_KIND } from './equipment';
import { type Dial, PLAIN_DIAL } from './grindDial';

const c40WithStart: Grinder = {
  ...PLAIN_DIAL,
  id: 'g', name: 'C40', notes: null, adjustment: 'stepped', settingMin: 0, settingMax: 40, stepSize: 1, usualAdjustment: null,
  burrType: 'conical', burrSizeMm: 39, power: 'manual', variableSpeed: false, rpmMin: null, rpmMax: null,
  startingSetting: 22, startingPoints: [{ method: 'espresso', style: null, setting: 8 }, { method: 'filter', style: 'cold_brew', setting: 30.5 }],
  typicalSettings: [{ method: 'filter', style: null, from: 22, to: 28, url: 'https://example.com/c40' }], offsetMode: 'typed', offsetValue: -2.5, unavailableMethods: ['stovetop'],
  archivedAt: null, createdAt: '2026-10-20T00:00:00.000Z',
};

const c40 = c40WithStart;

describe('grinder form', () => {
  it('starting points: rows need a target and a setting, once each, not for a method it cannot do', () => {
    const base = { ...grinderForm(), name: 'G' };
    const rows = (startRows: Array<{ target: string; setting: string }>, unavailableMethods: Grinder['unavailableMethods'] & object = []) =>
      parseGrinderForm({ ...base, startRows, unavailableMethods }).errors.startRows;
    expect(rows([{ target: '', setting: '8' }])).toEqual({ 0: 'Choose a method or style' });
    expect(rows([{ target: 'espresso', setting: '' }])).toEqual({ 0: 'Enter a setting' });
    expect(rows([{ target: 'espresso', setting: '8' }, { target: 'espresso', setting: '9' }])).toEqual({ 1: 'Already listed' });
    expect(rows([{ target: 'espresso/soup', setting: '8' }], ['espresso'])?.[0]).toMatch(/not for espresso/);
    expect(parseGrinderForm({ ...base, startingSetting: 'x' }).errors.startingSetting).toBeTruthy();
    expect(parseGrinderForm(base).values).toMatchObject({ startingSetting: null, startingPoints: null, unavailableMethods: null });
  });

  it('GRINDER-DATA-17: typical settings need a method and a from below the to, once each', () => {
    const errors = (...typicalRows: Array<[target: string, from: string, to: string]>) =>
      parseGrinderForm({ ...grinderForm(), name: 'G', typicalRows: typicalRows.map(([target, from, to]) => ({ target, from, to, url: null })) }).errors.typicalRows;
    expect(errors(['filter', '22', '28'], ['filter/cold_brew', '30', '34'])).toBeUndefined();
    expect(errors(['', '22', '28'])).toEqual({ 0: 'Choose a method or style' });
    expect(errors(['filter', '22', '28'], ['filter', '20', '24'])).toEqual({ 1: 'Already listed' });
    expect(errors(['filter', '22', ''])).toEqual({ 0: 'Enter both ends of the range' });
    expect(errors(['filter', '28', '28'])).toEqual({ 0: '"To" must be more than "from"' });
    expect(errors(['filter', 'x', '28'])?.[0]).toMatch(/^From: /);
    expect(errors(['filter', '22', '10000'])?.[0]).toMatch(/^To: /);
  });

  it('round-trips a grinder and blanks become null', () => {
    const { id: _id, archivedAt: _archived, createdAt: _added, ...fields } = c40;
    expect(parseGrinderForm(grinderForm(c40)).values).toEqual(fields);
    expect(parseGrinderForm({ ...grinderForm(), name: ' Niche ' }).values).toMatchObject({ name: 'Niche', adjustment: null, settingMin: null, burrSizeMm: null });
  });

  it('checks the range is a pair in order, and the numbers', () => {
    const base = { ...grinderForm(), name: 'G' };
    expect(parseGrinderForm({ ...base, settingMin: '0' }).errors.range).toMatch(/both ends/);
    expect(parseGrinderForm({ ...base, settingMin: '10', settingMax: '5' }).errors.range).toMatch(/more than/);
    expect(parseGrinderForm({ ...base, stepSize: '0' }).errors.stepSize).toBeTruthy();
    expect(parseGrinderForm({ ...base, usualAdjustment: '0' }).errors.usualAdjustment).toBeTruthy();
    expect(parseGrinderForm({ ...base, usualAdjustment: '0,5' }).values).toMatchObject({ usualAdjustment: 0.5 });
    expect(parseGrinderForm({ ...base, burrSizeMm: '38.5' }).errors.burrSizeMm).toBeTruthy();
    expect(parseGrinderForm({ ...base, name: ' ' }).errors.name).toBe('Required');
  });

  it('a speed range only for a variable-speed grinder, a whole-number pair in order', () => {
    const base = { ...grinderForm(), name: 'EK43', variableSpeed: true };
    expect(parseGrinderForm({ ...base, rpmMin: '300', rpmMax: '1500' }).values).toMatchObject({ variableSpeed: true, rpmMin: 300, rpmMax: 1500 });
    expect(parseGrinderForm({ ...base, rpmMin: '300' }).errors.rpm).toMatch(/both ends/);
    expect(parseGrinderForm({ ...base, rpmMin: '900', rpmMax: '600' }).errors.rpm).toMatch(/more than/);
    expect(parseGrinderForm({ ...base, rpmMin: '300.5', rpmMax: '600' }).errors.rpm).toBeTruthy();
    // Switched off, a leftover range is dropped.
    expect(parseGrinderForm({ ...base, variableSpeed: false, rpmMin: '300', rpmMax: '1500' }).values).toMatchObject({ variableSpeed: false, rpmMin: null, rpmMax: null });
    const ek: Grinder = { ...c40, variableSpeed: true, rpmMin: 300, rpmMax: 1500 };
    expect(grinderForm(ek)).toMatchObject({ variableSpeed: true, rpmMin: '300', rpmMax: '1500' });
  });
});

describe('summaries', () => {
  it('describe what is recorded', () => {
    const c40 = { ...c40WithStart, unavailableMethods: null };
    expect(grinderSummary(c40)).toBe('Stepped · 0–40, 1 per step · Conical 39 mm · Hand grinder');
    expect(grinderSummary({ ...c40, usualAdjustment: 2 })).toBe('Stepped · 0–40, 1 per step, usually 2 · Conical 39 mm · Hand grinder');
    expect(grinderSummary({ ...c40, settingMin: null, settingMax: null, stepSize: null, usualAdjustment: 0.5 })).toMatch(/^Stepped · usually 0\.5 ·/);
    expect(grinderSummary({ ...c40, power: 'electric', variableSpeed: true, rpmMin: 300, rpmMax: 1500 })).toMatch(/Variable speed 300–1500 RPM$/);
    expect(grinderSummary({ ...c40, variableSpeed: true })).toMatch(/· Variable speed$/);
    expect(grinderSummary({ ...c40, unavailableMethods: ['espresso', 'stovetop'] })).toMatch(/· Not for espresso, stovetop$/);
    expect(grinderSummary({ ...c40, adjustment: null, settingMin: null, settingMax: null, stepSize: null, usualAdjustment: null, burrType: null, burrSizeMm: null, power: null })).toBe('');
    const m: MachineCapabilities = { preinfusion: 'manual', flowControl: 'manual', pressureControl: 'none' };
    expect(machineSummary(m)).toBe('Pre-infusion: manual · Flow: manual');
    expect(machineSummary({ ...m, preinfusion: 'none', flowControl: 'none' })).toBe('No pre-infusion, flow or pressure control');
  });
});

describe('a grinder with a dial that counts in turns (F-GRIND-DIAL)', () => {
  const JX: Dial = { dialStyle: 'numbers', clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
  const jx: Grinder = { ...c40, ...JX, name: 'JX', settingMin: 30, settingMax: 63, stepSize: null, usualAdjustment: 3, offsetValue: 4, startingSetting: 34, startingPoints: [{ method: 'espresso', style: null, setting: 36 }], typicalSettings: [{ method: 'filter', style: null, from: 60, to: 90, url: null }], unavailableMethods: null };

  it('GRIND-DIAL-1: a new grinder and a plain one send a plain dial', () => {
    expect(grinderForm().dialStyle).toBe('plain');
    expect(parseGrinderForm({ ...grinderForm(), name: 'G' }).values).toMatchObject(PLAIN_DIAL);
  });

  it('GRIND-DIAL-2, 3: asks for what the style needs, within its limits', () => {
    const errors = (change: object) => parseGrinderForm({ ...grinderForm(), name: 'G', ...change }).errors;
    expect(errors({ dialStyle: 'turns' })).toEqual({ clicksPerTurn: 'Enter a number' });
    expect(errors({ dialStyle: 'turns', clicksPerTurn: '1' }).clicksPerTurn).toBe('Must be at least 2');
    expect(errors({ dialStyle: 'turns', clicksPerTurn: '30.5' }).clicksPerTurn).toBe('Use a whole number');
    expect(errors({ dialStyle: 'numbers', clicksPerTurn: '30', numbersPerTurn: '101', clicksPerNumber: '' })).toEqual({ numbersPerTurn: 'Must be at most 100', clicksPerNumber: 'Enter a number' });
    // Until the dial is filled in, its settings can't be checked.
    expect(errors({ dialStyle: 'turns', settingMin: '2.75', settingMax: '1' })).toEqual({ clicksPerTurn: 'Enter a number' });
  });

  it('GRIND-DIAL-10, 11: the range and starting points are written and read in the dial style', () => {
    const form = grinderForm(jx);
    expect(form).toMatchObject({ settingMin: '1.0.0', settingMax: '2.9.0', startingSetting: '1.9.1', startRows: [{ target: 'espresso', setting: '1.8.0' }], typicalRows: [{ target: 'filter', from: '2.0.0', to: '3.0.0', url: null }], numbersPerTurn: '10', clicksPerNumber: '3' });
    const { id: _id, archivedAt: _archived, createdAt: _added, ...fields } = jx;
    expect(parseGrinderForm(form).values).toEqual(fields);
    expect(parseGrinderForm({ ...form, startingSetting: '2,1,0', settingMax: '3' }).values).toMatchObject({ startingSetting: 87, settingMax: 90 });
  });

  it('GRIND-DIAL-13: a part that is too high names the limit', () => {
    const { errors } = parseGrinderForm({ ...grinderForm(), name: 'K6', dialStyle: 'turns', clicksPerTurn: '60', settingMin: '0', settingMax: '2.75', startingSetting: '1.2.3', startRows: [{ target: 'filter', setting: '1.60' }] });
    expect(errors).toEqual({ range: 'To: Clicks go from 0 to 59', startingSetting: 'Too many parts: write it as turns.clicks', startRows: { 0: 'Clicks go from 0 to 59' } });
  });

  it('GRIND-DIAL-14, 15: no step size, and the usual adjustment is whole clicks', () => {
    expect(parseGrinderForm({ ...grinderForm(jx), stepSize: 'x', usualAdjustment: '3' }).values).toMatchObject({ stepSize: null, usualAdjustment: 3 });
    expect(parseGrinderForm({ ...grinderForm(jx), usualAdjustment: '0.5' }).errors.usualAdjustment).toBe('Use a whole number');
  });

  it('the grinder list shows the range in the dial style', () => {
    expect(adjustmentLabel(jx)).toBe('Stepped · 1.0.0–2.9.0');
    expect(grinderSummary(jx)).toMatch(/^Stepped · 1\.0\.0–2\.9\.0, usually 3 clicks ·/);
  });
});

describe('grinder table cells', () => {
  it('shows power, burrs and adjustment, or null when not set', () => {
    expect([powerLabel(c40), burrLabel(c40), adjustmentLabel(c40)]).toEqual(['Hand', 'Conical 39 mm', 'Stepped · 0–40']);
    const bare: Grinder = { ...c40, adjustment: null, settingMin: null, settingMax: null, burrType: null, burrSizeMm: null, power: null };
    expect([powerLabel(bare), burrLabel(bare), adjustmentLabel(bare)]).toEqual([null, null, null]);
    expect(burrLabel({ ...bare, burrSizeMm: 64 })).toBe('Burrs 64 mm');
    expect(adjustmentLabel({ ...bare, adjustment: 'stepless' })).toBe('Stepless');
    expect(powerLabel({ ...bare, power: 'electric' })).toBe('Electric');
  });
});

describe('recipe styles', () => {
  it('each brew method offers its own styles, all labelled', () => {
    expect(STYLES_BY_KIND.filter).toEqual(['pour_over', 'immersion', 'hybrid', 'cold_brew', 'rapid_cold', 'kyoto_drip', 'other']);
    expect(STYLES_BY_KIND.espresso).toEqual(['standard', 'soup', 'other']);
    for (const st of [...STYLES_BY_KIND.filter, ...STYLES_BY_KIND.espresso]) expect(RECIPE_STYLES[st]).toBeTruthy();
  });
});

describe('brewer form', () => {
  it('the finish offset goes to text and back; blank is none', () => {
    const oxo: Brewer = {
      id: 'b', name: 'OXO', kind: 'filter', methodId: 'm', notes: null, finishOffsetSec: 4, startTrigger: null, groundsRetention: null,
      preinfusion: 'none', flowControl: 'none', pressureControl: 'none', defaultVesselId: null, archivedAt: null, createdAt: '2026-11-08T00:00:00.000Z',
    };
    const form = brewerForm(oxo);
    expect(form.finishOffset).toBe('4');
    expect(brewerInput(form).finishOffsetSec).toBe(4);
    expect(brewerInput({ ...form, finishOffset: ' ' }).finishOffsetSec).toBeNull();
    expect(brewerForm().finishOffset).toBe('');
  });

  it('SCALE-START-7, 10: the start trigger: blank is the default, and only filter brewers keep one', () => {
    expect(brewerInput(brewerForm()).startTrigger).toBeNull();
    const form = { ...brewerForm(), startTrigger: 'lift' as const };
    expect(brewerInput(form).startTrigger).toBe('lift');
    expect(brewerInput({ ...form, kind: 'espresso' }).startTrigger).toBeNull();
  });

  it('the default vessel: blank is none', () => {
    expect(brewerForm().defaultVesselId).toBe('');
    expect(brewerInput(brewerForm()).defaultVesselId).toBeNull();
    expect(brewerInput({ ...brewerForm(), defaultVesselId: 'v' }).defaultVesselId).toBe('v');
  });

  it('the grounds retention: blank is learned, decimals to 2, espresso keeps none', () => {
    const oxo: Brewer = {
      id: 'b', name: 'OXO', kind: 'filter', methodId: 'm', notes: null, finishOffsetSec: null, startTrigger: null, groundsRetention: 1.1,
      preinfusion: 'none', flowControl: 'none', pressureControl: 'none', defaultVesselId: null, archivedAt: null, createdAt: '2026-11-08T00:00:00.000Z',
    };
    const form = brewerForm(oxo);
    expect(form.groundsRetention).toBe('1.1');
    expect(brewerInput(form).groundsRetention).toBe(1.1);
    expect(brewerInput({ ...form, groundsRetention: '1,05' }).groundsRetention).toBe(1.05);
    expect(brewerInput({ ...form, groundsRetention: '' }).groundsRetention).toBeNull();
    expect(brewerInput({ ...form, kind: 'espresso' }).groundsRetention).toBeNull();
    expect(brewerForm().groundsRetention).toBe('');
    expect(parseGroundsRetention(' ')).toEqual({ ok: true, value: null });
    expect(parseGroundsRetention('0.2').ok).toBe(false);
    expect(parseGroundsRetention('1.125').ok).toBe(false);
    expect(parseGroundsRetention('4').ok).toBe(false);
  });
});
