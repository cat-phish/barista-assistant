import { expect, it } from 'vitest';
import type { GrinderLookup, WebRange } from '../api/grinders';
import type { Grinder } from '../api/types';
import { grinderForm, parseGrinderForm } from './equipment';
import { type Dial, PLAIN_DIAL, type PublishedSetting } from './grindDial';
import { followDial, lookupOffers, useOffer, type UsedRanges } from './grinderLookup';

const url = 'https://example.com/jx';
const at = (parts: Partial<PublishedSetting>): PublishedSetting => ({ turns: null, numbers: null, clicks: null, number: null, ...parts });
const range = (from: Partial<PublishedSetting>, to: Partial<PublishedSetting>): WebRange => ({ published: { from: at(from), to: at(to) }, url });
const found = (change: Partial<GrinderLookup>): GrinderLookup => ({ specs: {}, typical: [], sources: [], error: null, ...change });
const filter = (from: Partial<PublishedSetting>, to: Partial<PublishedSetting>) => found({ typical: [{ method: 'filter', style: null, ...range(from, to) }] });
const JX: Dial = { dialStyle: 'numbers', clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
const form = (change: Partial<Grinder> = {}) => grinderForm({ name: 'JX', ...PLAIN_DIAL, ...change } as Grinder);
const shown = (f: ReturnType<typeof form>, result: GrinderLookup) => lookupOffers(f, result).map((o) => [o.label, o.text, o.missing]);

const specs: GrinderLookup['specs'] = {
  dial: { value: { ...JX, numbersBackwards: false }, url },
  range: range({ number: 0 }, { number: 40 }),
  stepSize: { value: 0.5, url },
  burrType: { value: 'conical', url },
  burrSizeMm: { value: 48, url },
};

it('GRINDER-DATA-5: only blank boxes get a result, and a plain number is a blank dial', () => {
  expect(shown(form(), found({ specs }))).toEqual([
    ['Dial style', 'Turns, numbers and clicks: 10 numbers per turn, 3 clicks per number', null],
    ['Setting range', '0–40', null],
    ['Per step', '0.5', null],
    ['Burrs', 'Conical', null],
    ['Burr size', '48 mm', null],
  ]);
  const filled = form({ ...JX, settingMin: 0, settingMax: 90, burrType: 'flat', burrSizeMm: 64 });
  expect(shown(filled, found({ specs }))).toEqual([]);
  // One end typed is not a blank range.
  expect(shown({ ...form({ burrType: 'flat', burrSizeMm: 64, stepSize: 1 }), settingMax: '30' }, found({ specs: { ...specs, dial: undefined } }))).toEqual([]);
  // The style is chosen, but its boxes are still empty.
  expect(shown({ ...form(), dialStyle: 'numbers' }, found({ specs: { dial: specs.dial } }))).toHaveLength(1);
  expect(shown({ ...form(), dialStyle: 'turns' }, found({ specs: { dial: specs.dial } }))).toEqual([]);
});

it('GRINDER-DATA-9: 1Zpresso\'s 2.3 shows as 2.7.0 on a dial with backward numbers', () => {
  expect(shown(form(JX), filter({ turns: 2, numbers: 3 }, { turns: 3, numbers: 0 }))).toEqual([['Filter (all styles)', '2.7.0–3.0.0', null]]);
});

it('GRINDER-DATA-10: a range that can\'t be converted is shown as published, with what is missing', () => {
  const turns = filter({ turns: 1, clicks: 12 }, { turns: 2 });
  expect(shown(form(), turns)).toEqual([['Filter (all styles)', '1 turn, 12 clicks – 2 turns', 'Set the clicks per turn first.']]);
  expect(shown({ ...form(), dialStyle: 'turns' }, turns)[0]![2]).toBe('Set the clicks per turn first.');
  expect(shown({ ...form(), dialStyle: 'turns', clicksPerTurn: '60' }, turns)).toEqual([['Filter (all styles)', '1.12–2.00', null]]);
  const numbers = filter({ turns: 2, numbers: 3 }, { turns: 3 });
  for (const dial of [{}, { dialStyle: 'turns' as const, clicksPerTurn: 30 }]) {
    expect(shown(form(dial), numbers)).toEqual([['Filter (all styles)', '2 turns, number 3 – 3 turns', 'Set the numbers per turn and clicks per number first.']]);
  }
  expect(shown(form(JX), filter({ number: 5 }, { number: 9 }))).toEqual([['Filter (all styles)', '5 – 9', "Doesn't fit the dial on this page."]]);
});

it('GRINDER-DATA-7: Use fills in only its own boxes, and a typical setting keeps its link', () => {
  const f = form();
  const result = { ...filter({ clicks: 22 }, { clicks: 28 }), specs };
  const used: UsedRanges = new Map();
  const use = (label: string) => useOffer(f, lookupOffers(f, result).find((o) => o.label === label)!, used);
  use('Filter (all styles)');
  expect(f).toEqual({ ...form(), typicalRows: [{ target: 'filter', from: '22', to: '28', url }] });
  for (const label of ['Setting range', 'Per step', 'Burrs', 'Burr size']) use(label);
  expect(parseGrinderForm(f).values).toMatchObject({ settingMin: 0, settingMax: 40, stepSize: 0.5, burrType: 'conical', burrSizeMm: 48, typicalSettings: [{ method: 'filter', style: null, from: 22, to: 28, url }] });
  use('Dial style');
  expect(f).toMatchObject({ dialStyle: 'numbers', numbersPerTurn: '10', clicksPerNumber: '3', numbersBackwards: false });
  expect(lookupOffers(f, result)).toEqual([]);
});

it('a row added by hand and still empty is filled in, and one with numbers is left alone', () => {
  const f = form();
  const result = filter({ clicks: 22 }, { clicks: 28 });
  f.typicalRows.push({ target: 'filter', from: '', to: '', url: null });
  useOffer(f, lookupOffers(f, result)[0]!, new Map());
  expect(f.typicalRows).toEqual([{ target: 'filter', from: '22', to: '28', url }]);
  f.typicalRows[0]!.to = '';
  expect(lookupOffers(f, result)).toEqual([]);
});

it('a used range follows the dial, so 22 clicks never turn into 22 turns', () => {
  const f = form();
  const used: UsedRanges = new Map();
  const result = found({ specs: { range: range({ clicks: 0 }, { turns: 3 }) }, typical: filter({ clicks: 22 }, { clicks: 70 }).typical });
  useOffer(f, lookupOffers(f, result)[1]!, used);
  Object.assign(f, { dialStyle: 'turns', clicksPerTurn: '6' });
  followDial(f, used);
  useOffer(f, lookupOffers(f, result)[0]!, used);
  expect([f.settingMin, f.settingMax, f.typicalRows[0]!.from]).toEqual(['0.0', '3.0', '3.4']);
  f.clicksPerTurn = '60';
  followDial(f, used);
  expect([f.settingMin, f.settingMax]).toEqual(['0.00', '3.00']);
  expect(f.typicalRows).toEqual([{ target: 'filter', from: '0.22', to: '1.10', url }]);
  // Turns mean nothing on a plain number, so its boxes empty until they do again.
  f.dialStyle = 'plain';
  followDial(f, used);
  expect([f.settingMin, f.settingMax, f.typicalRows[0]!.from]).toEqual(['', '', '22']);
  f.dialStyle = 'turns';
  f.typicalRows[0]!.to = '75'; // changed by hand: left alone from now on
  followDial(f, used);
  expect([f.settingMax, f.typicalRows[0]!.from, f.typicalRows[0]!.to]).toEqual(['3.00', '22', '75']);
});

it('removes a used typical setting row when the dial can no longer read it', () => {
  const f = form({ dialStyle: 'turns', clicksPerTurn: 60 });
  const used: UsedRanges = new Map();
  const result = filter({ turns: 1 }, { turns: 2 });
  useOffer(f, lookupOffers(f, result)[0]!, used);
  expect(f.typicalRows).toEqual([{ target: 'filter', from: '1.00', to: '2.00', url }]);
  f.dialStyle = 'plain';
  followDial(f, used);
  expect(f.typicalRows).toEqual([]);
  expect(parseGrinderForm(f).values).not.toBeNull();
  expect(lookupOffers(f, result)).toHaveLength(1);
});
