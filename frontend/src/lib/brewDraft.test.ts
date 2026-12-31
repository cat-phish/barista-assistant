import { describe, expect, it } from 'vitest';
import type { BrewLog } from '../api/types';
import { amountsValid, draftFromLog, emptyDraft, netYield, parseBrewDraft, setVessel } from './brewDraft';
import { type Dial, PLAIN_DIAL } from './grindDial';

describe('parseBrewDraft', () => {
  it('parses a complete draft, trimming text and blanking empty optionals', () => {
    const draft = { dose: '18,5', water: '250', ice: '', yieldGrams: '', vesselId: '', vesselGrams: null, tds: '', temp: '', grinderId: '', waterProfileId: '', toolIds: [], problemIds: [], forGuests: false, forMe: true, guestIds: [], unnamedGuests: 0, flavors: [], attributes: { sweetness: 3, acidity: null, body: null, bitterness: null, clarity: null }, firstDrop: '', grind: '  ', rpm: '', beanIn: '', groundOut: '', steepTemp: '' as const, dilution: '', dilutedWith: '' as const, jarWater: '', time: '0:28', rating: 4, notes: ' Bright ', drinkRating: 5, drinkNotes: ' Sweet ' };
    expect(parseBrewDraft(draft)).toEqual({
      errors: {},
      firstDropSec: null,
      values: { actualDoseGrams: 18.5, actualWaterGrams: 250, actualIceGrams: null, actualYieldGrams: null, vesselId: null, vesselWeightGrams: null, tdsPercent: null, actualTempC: null, grinderId: null, waterProfileId: null, toolIds: [], problemIds: [], forMe: true, guestIds: [], unnamedGuests: 0, flavors: [], sweetness: 3, acidity: null, body: null, bitterness: null, clarity: null, actualGrindSetting: null, grindRpm: null, beanWeightInGrams: null, groundWeightOutGrams: null, steepTemp: null, dilutionRatio: null, dilutedWith: null, jarWaterGrams: null, actualTimeSec: 28, rating: 4, tastingNotes: 'Bright', drinkRating: null, drinkTastingNotes: null },
    });
  });
  it("sends the drink's own rating and notes only for a drink with ingredients", () => {
    const draft = { ...emptyDraft(), dose: '18', water: '250', time: '0:28', rating: null, drinkRating: 4, drinkNotes: ' caramel ' };
    expect(parseBrewDraft(draft, 'filter', true).values).toMatchObject({ rating: null, drinkRating: 4, drinkTastingNotes: 'caramel' });
    expect(parseBrewDraft(draft, 'filter', false).values).toMatchObject({ drinkRating: null, drinkTastingNotes: null });
  });
  it('reports every invalid field and returns no values', () => {
    const { errors, values } = parseBrewDraft({ ...emptyDraft(), temp: '120', yieldGrams: 'lots' });
    expect(values).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(['dose', 'temp', 'time', 'water', 'yieldGrams']);
  });
  it('measured yield is optional', () => {
    const ok = parseBrewDraft({ ...emptyDraft(), dose: '15', water: '250', yieldGrams: '226.5', time: '3:00' });
    expect(ok.values).toMatchObject({ actualWaterGrams: 250, actualYieldGrams: 226.5 });
  });
  it('TDS is optional: > 0, at most 30, two decimals', () => {
    const base = { ...emptyDraft(), dose: '15', water: '250', time: '3:00' };
    expect(parseBrewDraft({ ...base, tds: '1,38' }).values).toMatchObject({ tdsPercent: 1.38 });
    expect(parseBrewDraft(base).values).toMatchObject({ tdsPercent: null });
    for (const tds of ['0', '30.01', '1.385', 'high']) {
      expect(parseBrewDraft({ ...base, tds }).errors.tds, tds).toBeTruthy();
    }
  });
});

describe('amountsValid (EASY-MODE-16)', () => {
  const draft = (dose: string, water: string, ice = '') => ({ ...emptyDraft(), dose, water, ice });
  it.each([
    ['15', '250', '', true],
    ['', '250', '', false],
    ['0', '250', '', false],
    ['1000', '250', '', false], // the most the API takes is under 1000
    ['15', '', '', false],
    ['15', 'lots', '', false],
    ['15', '10000', '', false],
    ['15', '150', '100', true],
    ['15', '150', 'x', false],
  ])('filter: dose %s, water %s, ice %s: %s', (dose, water, ice, ok) => {
    expect(amountsValid(draft(dose, water, ice), 'filter', null)).toBe(ok);
  });
  it('espresso needs the dose and the shot, not water', () => {
    expect(amountsValid(draft('18', ''), 'espresso', 36)).toBe(true);
    expect(amountsValid(draft('18', ''), 'espresso', null)).toBe(false);
    expect(amountsValid(draft('18', ''), 'espresso', 10000)).toBe(false);
    expect(amountsValid(draft('', ''), 'espresso', 36)).toBe(false);
  });
});

describe('grind speed', () => {
  const base = { ...emptyDraft(), dose: '15', water: '250', time: '3:00', rpm: '900' };
  const ek = { ...PLAIN_DIAL, variableSpeed: true, rpmMin: 300, rpmMax: 1500 };
  it('is sent only for a variable-speed grinder', () => {
    expect(parseBrewDraft(base, null, false, 'c', ek).values).toMatchObject({ grindRpm: 900 });
    expect(parseBrewDraft(base, null, false, 'c', { ...ek, variableSpeed: false }).values).toMatchObject({ grindRpm: null });
    expect(parseBrewDraft(base).values).toMatchObject({ grindRpm: null });
    expect(parseBrewDraft({ ...base, rpm: '' }, null, false, 'c', ek).values).toMatchObject({ grindRpm: null });
  });
  it("is a whole number within the grinder's range", () => {
    expect(parseBrewDraft({ ...base, rpm: '1600' }, null, false, 'c', ek).errors.rpm).toMatch(/300–1500/);
    expect(parseBrewDraft({ ...base, rpm: '900.5' }, null, false, 'c', ek).errors.rpm).toBeTruthy();
    expect(parseBrewDraft({ ...base, rpm: '4000' }, null, false, 'c', { ...ek, rpmMin: null, rpmMax: null }).values).toMatchObject({ grindRpm: 4000 });
    expect(parseBrewDraft({ ...base, rpm: '6000' }, null, false, 'c', { ...ek, rpmMin: null, rpmMax: null }).errors.rpm).toBeTruthy();
  });
});

describe('grind setting', () => {
  const base = { ...emptyDraft(), dose: '15', water: '250', time: '3:00' };
  it("is the number on the grinder's dial, at most 2 decimals; blank is none", () => {
    expect(parseBrewDraft({ ...base, grind: ' 20,5 ' }).values).toMatchObject({ actualGrindSetting: 20.5 });
    expect(parseBrewDraft({ ...base, grind: '0' }).values).toMatchObject({ actualGrindSetting: 0 });
    expect(parseBrewDraft(base).values).toMatchObject({ actualGrindSetting: null });
    for (const grind of ['18 clicks', '4.125', '10000']) expect(parseBrewDraft({ ...base, grind }).errors.grind, grind).toBeTruthy();
  });
  const on = (dial: Dial) => ({ ...dial, variableSpeed: false, rpmMin: null, rpmMax: null });
  const K6 = on({ ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 });
  const JX = on({ dialStyle: 'numbers', clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true });
  it.each([
    ['2.42', K6, 162],
    ['2,4', K6, 124],
    ['2', K6, 120],
    ['1.9.1', JX, 34],
    ['1.9', JX, 33],
    ['2.42', on(PLAIN_DIAL), 2.42],
  ])('GRIND-DIAL-11, 12, 17: %s is read the way the grinder\'s dial writes it', (grind, grinder, saved) => {
    expect(parseBrewDraft({ ...base, grind }, null, false, 'c', grinder).values).toMatchObject({ actualGrindSetting: saved });
  });
  it('GRIND-DIAL-13: a part that is too high, or too many parts, is an error', () => {
    const error = (grind: string, grinder: typeof K6) => parseBrewDraft({ ...base, grind }, null, false, 'c', grinder).errors.grind;
    expect(error('2.75', K6)).toBe('Clicks go from 0 to 59');
    expect(error('1.12', JX)).toBe('Numbers go from 0 to 9');
    expect(error('1.2.3', K6)).toMatch(/^Too many parts/);
  });
});

describe('cold styles', () => {
  const base = { ...emptyDraft(), dose: '100', water: '800', time: '16:00:00' };
  it('records where it steeped and how it was served', () => {
    expect(parseBrewDraft({ ...base, steepTemp: 'fridge', dilution: '1', dilutedWith: 'water' }).values).toMatchObject({
      actualTimeSec: 57600, steepTemp: 'fridge', dilutionRatio: 1, dilutedWith: 'water',
    });
    expect(parseBrewDraft(base).values).toMatchObject({ steepTemp: null, dilutionRatio: null, dilutedWith: null });
    expect(parseBrewDraft({ ...base, dilution: '0' }).errors.dilution).toBeTruthy();
    // What it was diluted with only counts with a dilution.
    expect(parseBrewDraft({ ...base, dilutedWith: 'milk' }).values).toMatchObject({ dilutionRatio: null, dilutedWith: null });
  });
});

describe('grinder weights', () => {
  const base = { ...emptyDraft(), dose: '15', water: '250', time: '3:00' };
  it('are optional, each on its own; grounds out no more than beans in', () => {
    expect(parseBrewDraft({ ...base, beanIn: '18,2', groundOut: '17.9' }).values).toMatchObject({ beanWeightInGrams: 18.2, groundWeightOutGrams: 17.9 });
    expect(parseBrewDraft({ ...base, groundOut: '17.9' }).values).toMatchObject({ beanWeightInGrams: null, groundWeightOutGrams: 17.9 });
    expect(parseBrewDraft({ ...base, beanIn: '18', groundOut: '18.1' }).errors.groundOut).toMatch(/More than/);
    expect(parseBrewDraft({ ...base, beanIn: '0' }).errors.beanIn).toBeTruthy();
    expect(parseBrewDraft({ ...base, groundOut: 'lots' }).errors.groundOut).toBeTruthy();
  });
});

describe('parseBrewDraft for espresso', () => {
  const shot = { ...emptyDraft(), dose: '18', water: '250', time: '0:28' };
  it('needs the shot weight and sends no water', () => {
    expect(parseBrewDraft(shot, 'espresso').errors).toEqual({ yieldGrams: 'Enter the shot weight' });
    expect(parseBrewDraft({ ...shot, yieldGrams: '36.5' }, 'espresso').values).toMatchObject({ actualWaterGrams: null, actualYieldGrams: 36.5 });
  });
  it('first drop: optional seconds, within the shot, only for espresso', () => {
    const done = { ...shot, yieldGrams: '36' };
    expect(parseBrewDraft({ ...done, firstDrop: '7.4' }, 'espresso').firstDropSec).toBe(7.4);
    expect(parseBrewDraft({ ...done, firstDrop: '' }, 'espresso').firstDropSec).toBeNull();
    expect(parseBrewDraft({ ...done, firstDrop: '30' }, 'espresso').errors.firstDrop).toMatch(/end of the shot/);
    expect(parseBrewDraft({ ...done, firstDrop: 'soon' }, 'espresso').values).toBeNull();
    expect(parseBrewDraft({ ...done, firstDrop: '7.4', water: '250' }, 'filter').firstDropSec).toBeNull();
  });
  it('other kinds still need water', () => {
    expect(parseBrewDraft({ ...shot, water: '' }, 'filter').errors).toHaveProperty('water');
    expect(parseBrewDraft({ ...shot, water: '' }, null).errors).toHaveProperty('water');
  });
});

describe('parseBrewDraft for flash chilled (docs/api/brew-logs.md §6)', () => {
  const base = { ...emptyDraft(), dose: '15', water: '150', yieldGrams: '228', time: '2:30' };
  it('sends the ice, and no TDS with it', () => {
    expect(parseBrewDraft({ ...base, ice: '100', tds: '1.3' }).values).toMatchObject({ actualWaterGrams: 150, actualIceGrams: 100, actualYieldGrams: 228, tdsPercent: null });
    expect(parseBrewDraft({ ...base, ice: '', tds: '1.3' }).values).toMatchObject({ actualIceGrams: null, tdsPercent: 1.3 });
  });
  it('checks the ice like water, and ignores it for espresso', () => {
    expect(parseBrewDraft({ ...base, ice: '0' }).errors).toHaveProperty('ice');
    expect(parseBrewDraft({ ...base, ice: 'lots' }).values).toBeNull();
    expect(parseBrewDraft({ ...base, ice: '100' }, 'espresso').values).toMatchObject({ actualWaterGrams: null, actualIceGrams: null });
  });
});

describe('weighing in a vessel', () => {
  const base = { ...emptyDraft(), dose: '15', water: '250', time: '3:00', vesselId: 'carafe', vesselGrams: 312.5 };
  it('sends the yield less the vessel, and the weight subtracted', () => {
    expect(parseBrewDraft({ ...base, yieldGrams: '537,6' }).values).toMatchObject({ actualYieldGrams: 225.1, vesselId: 'carafe', vesselWeightGrams: 312.5 });
    expect(netYield({ ...base, yieldGrams: '537,6' })).toBe(225.1);
  });
  it('SCALE-WEIGH-3: a rounded total in a vessel shows and saves the same whole yield', () => {
    const d = { ...base, vesselGrams: 312.4, yieldGrams: '544.4' };
    expect(netYield(d)).toBe(232);
    expect(parseBrewDraft(d).values).toMatchObject({ actualYieldGrams: 232, vesselWeightGrams: 312.4 });
  });
  it('refuses a total that is not more than the vessel', () => {
    const { errors, values } = parseBrewDraft({ ...base, yieldGrams: '312.5' });
    expect(values).toBeNull();
    expect(errors.yieldGrams).toBe("Less than the vessel's 312.5 g");
    expect(netYield({ ...base, yieldGrams: '300' })).toBeNull();
  });
  it('sends no vessel without a weight', () => {
    expect(parseBrewDraft({ ...base, yieldGrams: '' }).values).toMatchObject({ actualYieldGrams: null, vesselId: null, vesselWeightGrams: null });
  });
  it('espresso takes the shot weight through a vessel too', () => {
    const shot = { ...emptyDraft(), dose: '18', time: '0:28', vesselId: 'cup', vesselGrams: 120, yieldGrams: '156' };
    expect(parseBrewDraft(shot, 'espresso').values).toMatchObject({ actualYieldGrams: 36, vesselWeightGrams: 120 });
  });
  it('setVessel sets both, and null goes back to direct', () => {
    const d = emptyDraft();
    setVessel(d, { id: 'carafe', weightGrams: 300 });
    expect(d).toMatchObject({ vesselId: 'carafe', vesselGrams: 300 });
    setVessel(d, null);
    expect(d).toMatchObject({ vesselId: '', vesselGrams: null });
  });
  it('editing a brew shows the total, from the weight it saved', () => {
    const log = { actualDoseGrams: 15, actualWaterGrams: 250, actualIceGrams: null, actualYieldGrams: 225.1, vesselId: 'carafe', vesselWeightGrams: 312.5, tdsPercent: null, actualTempC: null, grinderId: null, waterProfileId: null, tools: [], forMe: false, guests: [{ id: 'sam', name: 'Sam' }], unnamedGuests: 1, problems: [], flavors: [], marks: [], actualGrindSetting: null, grindRpm: null, beanWeightInGrams: null, groundWeightOutGrams: null, steepTemp: null, dilutionRatio: null, dilutedWith: null, jarWaterGrams: null, actualTimeSec: 180, rating: null, tastingNotes: null, drinkRating: null, drinkTastingNotes: null } as unknown as BrewLog;
    expect(draftFromLog(log)).toMatchObject({ yieldGrams: '537.6', vesselId: 'carafe', vesselGrams: 312.5 });
  });
});

describe('draftFromLog', () => {
  it("GRIND-DIAL-10: writes the setting the way the brew's grinder does, and saves the same clicks again", () => {
    const K6 = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 } as const;
    const log = { actualDoseGrams: 15, actualWaterGrams: 250, actualIceGrams: null, actualYieldGrams: null, tdsPercent: null, actualTempC: null, grinderId: 'k6', grinder: { id: 'k6', name: 'K6', ...K6 }, tools: [], guests: [], problems: [], flavors: [], actualGrindSetting: 162, grindRpm: null, beanWeightInGrams: null, groundWeightOutGrams: null, dilutionRatio: null, jarWaterGrams: null, actualTimeSec: 150, forMe: true } as unknown as BrewLog;
    const draft = draftFromLog(log);
    expect(draft.grind).toBe('2.42');
    expect(parseBrewDraft(draft, null, false, 'c', { ...K6, variableSpeed: false, rpmMin: null, rpmMax: null }).values).toMatchObject({ actualGrindSetting: 162 });
  });
  it('round-trips a stored brew log', () => {
    const log = { actualDoseGrams: 15, actualWaterGrams: 250.5, actualIceGrams: null, actualYieldGrams: null, tdsPercent: 1.38, actualTempC: 93.5, grinderId: 'g1', waterProfileId: 'w1', tools: [{ id: 't1', name: 'WDT' }], forMe: false, guests: [{ id: 'sam', name: 'Sam' }], unnamedGuests: 1, problems: [{ id: 'p1', name: 'Fast drawdown' }], flavors: [{ key: 'fruity.citrus.lemon', label: 'Lemon' }], sweetness: 4, acidity: null, body: 2, bitterness: null, clarity: null, actualGrindSetting: 20.5, grindRpm: 1100, beanWeightInGrams: 18.2, groundWeightOutGrams: null, steepTemp: 'fridge', dilutionRatio: 1, dilutedWith: 'milk', jarWaterGrams: 310, actualTimeSec: 150, rating: null, tastingNotes: null, drinkRating: 3, drinkTastingNotes: 'milky' } as BrewLog;
    const draft = draftFromLog(log);
    expect(draft).toEqual({ dose: '15', water: '250.5', ice: '', yieldGrams: '', vesselId: '', vesselGrams: null, tds: '1.38', temp: '93.5', grinderId: 'g1', waterProfileId: 'w1', toolIds: ['t1'], problemIds: ['p1'], forGuests: true, forMe: false, guestIds: ['sam'], unnamedGuests: 1, flavors: ['fruity.citrus.lemon'], attributes: { sweetness: 4, acidity: null, body: 2, bitterness: null, clarity: null }, firstDrop: '', grind: '20.5', rpm: '1100', beanIn: '18.2', groundOut: '', steepTemp: 'fridge', dilution: '1', dilutedWith: 'milk', jarWater: '310', time: '2:30', rating: null, notes: '', drinkRating: 3, drinkNotes: 'milky' });
    expect(parseBrewDraft(draft, null, false, 'c', { ...PLAIN_DIAL, variableSpeed: true, rpmMin: null, rpmMax: null }).values).toMatchObject({ actualDoseGrams: 15, actualWaterGrams: 250.5, actualYieldGrams: null, tdsPercent: 1.38, actualTempC: 93.5, grinderId: 'g1', waterProfileId: 'w1', toolIds: ['t1'], problemIds: ['p1'], flavors: ['fruity.citrus.lemon'], sweetness: 4, body: 2, grindRpm: 1100, beanWeightInGrams: 18.2, groundWeightOutGrams: null, actualTimeSec: 150 });
  });
});

describe('parseBrewDraft: who it was for (docs/api/brew-logs.md §6)', () => {
  const base = { ...emptyDraft(), dose: '15', water: '250', time: '2:30' };
  it('is yours alone unless For a guest is on, whatever was picked', () => {
    const v = parseBrewDraft({ ...base, forMe: false, guestIds: ['sam'], unnamedGuests: 2 }).values;
    expect(v).toMatchObject({ forMe: true, guestIds: [], unnamedGuests: 0 });
  });
  it('sends who drank it, and needs someone', () => {
    const v = parseBrewDraft({ ...base, forGuests: true, forMe: false, guestIds: ['sam'], unnamedGuests: 1 }).values;
    expect(v).toMatchObject({ forMe: false, guestIds: ['sam'], unnamedGuests: 1 });
    const none = parseBrewDraft({ ...base, forGuests: true, forMe: false });
    expect(none.values).toBeNull();
    expect(none.errors.forWho).toBe('Pick who it was for');
  });
});
