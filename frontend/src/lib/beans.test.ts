import { describe, expect, it } from 'vitest';
import type { Bean } from '../api/types';
import { batchSuffix, beanFilter, beanFilterOptions, beanLabel, beanSortColumns, isBeanFilter, varietyLabel, DETAILED_ROAST_LEVELS, nextBatch, formatAltitude, roastLabel, formatPricePerGram, freezeState, latestThaw, periodsLatestFirst, pricePerGram, restingUntil, beanState, inBrewPicker, restReady, beanStock } from './beans';
import { sortBy, sortColumnOptions } from './listSort';
import { ROAST_LEVELS } from './scale';

describe('detailed roast levels', () => {
  it('each map to a 5-step level, never getting lighter as the roast darkens', () => {
    const order = Object.keys(ROAST_LEVELS);
    const steps = Object.values(DETAILED_ROAST_LEVELS).map((d) => order.indexOf(d.roastLevel));
    expect(steps.every((s) => s >= 0)).toBe(true);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });
});


describe('formatAltitude', () => {
  it('groups thousands', () => {
    expect(formatAltitude(1950)).toBe('1,950 m');
  });
});

describe('pricePerGram', () => {
  it('divides the bag price by its weight', () => {
    const p = pricePerGram({ priceAmount: 21.5, priceCurrency: 'USD', bagWeightGrams: 340 });
    expect(p?.currency).toBe('USD');
    expect(formatPricePerGram(p!)).toBe('0.063 USD/g');
  });

  it('is null without a price or a bag weight', () => {
    expect(pricePerGram({ priceAmount: null, priceCurrency: null, bagWeightGrams: 340 })).toBeNull();
    expect(pricePerGram({ priceAmount: 20, priceCurrency: 'EUR', bagWeightGrams: null })).toBeNull();
  });
});

const bean = (over: Partial<Bean>): Bean => ({
  id: over.beanName ?? 'x',
  workspaceId: 'w',
  roasterName: 'Onyx',
  beanName: 'Bean',
  processId: null,
  containerId: null,
  lastCountedAt: null,
  roastLevel: null,
  roastDate: null,
  inventoryWeightGrams: 0,
  showOnPublicMenu: true,
  roastType: null,
  detailedRoastLevel: null,
  blendType: null,
  decaf: false,
  varieties: null,
  species: null,
  website: null,
  priceAmount: null,
  priceCurrency: null,
  bagWeightGrams: null,
  notes: null,
  review: null,
  flavorProfile: null,
  originArea: null,
  country: null,
  region: null,
  altitudeMasl: null,
  roastWeightLossPercent: null,
  producer: null,
  purchaseDate: null,
  greenSupplier: null,
  batchNumber: null,
  rating: null,
  archivedAt: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  freezePeriods: [],
  frozen: false,
  photos: [],
  restingUntil: null,
  restInBrewPicker: false,
  restingBy: null,
  restLastRemindedOn: null,
  ...over,
});
// The workspace's process names, by id (editable, so the list passes them in).
const PROCESS_NAMES: Record<string, string> = { p1: 'Washed', p2: 'Natural', p3: 'Anaerobic Fermentation' };
const BEAN_SORT_COLUMNS = beanSortColumns((id) => PROCESS_NAMES[id] ?? null);
const order = (beans: Bean[], key: string) => sortBy(beans, key, BEAN_SORT_COLUMNS, (b) => b.beanName).map((b) => b.beanName);

describe('bean sorting', () => {
  it('sorts by roast lightness, using the 5-step level when there is no roast name', () => {
    const beans = [
      bean({ beanName: 'French', detailedRoastLevel: 'french', roastLevel: 'dark' }),
      bean({ beanName: 'Unknown' }),
      bean({ beanName: 'Medium only', roastLevel: 'medium' }),
      bean({ beanName: 'Cinnamon', detailedRoastLevel: 'cinnamon', roastLevel: 'light' }),
    ];
    expect(order(beans, 'roast_asc')).toEqual(['Cinnamon', 'Medium only', 'French', 'Unknown']);
    expect(order(beans, 'roast_desc')).toEqual(['French', 'Medium only', 'Cinnamon', 'Unknown']); // unset stays last
  });

  it('sorts by freeze state: frozen, thawed, never', () => {
    const beans = [
      bean({ beanName: 'Never' }),
      bean({ beanName: 'Thawed', freezePeriods: [{ id: '1', frozenOn: '2026-10-02', thawedOn: '2026-10-05' }] }),
      bean({ beanName: 'Frozen', frozen: true, freezePeriods: [{ id: '2', frozenOn: '2026-10-02', thawedOn: null }] }),
    ];
    expect(order(beans, 'frozen_asc')).toEqual(['Frozen', 'Thawed', 'Never']);
    expect(freezeState(beans[0]!)).toBe('never');
  });

  it('follows the frozen flag, not the order of the periods', () => {
    // A refreeze on the same date: the open period may come back first.
    const periods = [
      { id: 'b', frozenOn: '2026-10-05', thawedOn: null },
      { id: 'a', frozenOn: '2026-10-05', thawedOn: '2026-10-05' },
    ];
    expect(freezeState(bean({ frozen: true, freezePeriods: periods }))).toBe('frozen');
  });

  it('sorts by rating, stock, decaf and process, breaking ties by name', () => {
    const beans = [
      bean({ beanName: 'B', rating: 3, inventoryWeightGrams: 100, decaf: true, processId: 'p1' }),
      bean({ beanName: 'A', rating: 5, inventoryWeightGrams: 100, processId: 'p2' }),
      bean({ beanName: 'C', inventoryWeightGrams: 0, processId: 'p3' }),
    ];
    expect(order(beans, 'rating_desc')).toEqual(['A', 'B', 'C']);
    expect(order(beans, 'stock_desc')).toEqual(['A', 'B', 'C']);
    expect(order(beans, 'decaf_desc')).toEqual(['B', 'A', 'C']);
    expect(order(beans, 'process_asc')).toEqual(['C', 'A', 'B']); // Anaerobic Fermentation, Natural, Washed
  });

  it('sorts by effective roast age, freshest first', () => {
    const beans = [
      bean({ beanName: 'Old', roastDate: '2026-09-01T00:00:00.000Z' }),
      bean({ beanName: 'No date' }),
      // Roasted earlier, but frozen most of the time since: younger in effect.
      bean({ beanName: 'Frozen long', roastDate: '2026-08-01T00:00:00.000Z', freezePeriods: [{ id: '1', frozenOn: '2026-08-02', thawedOn: '2026-10-15' }] }),
    ];
    expect(order(beans, 'age_asc')).toEqual(['Frozen long', 'Old', 'No date']);
  });

  it('offers every column in the Sort by dropdown', () => {
    expect(sortColumnOptions(BEAN_SORT_COLUMNS).map((c) => c.value)).toEqual([
      'name', 'roaster', 'added', 'purchased', 'roastDate', 'age', 'batch', 'roast', 'process', 'variety', 'frozen', 'decaf', 'rating', 'stock', 'ready',
    ]);
    const b = (batchNumber: string | null) => ({ batchNumber }) as Bean;
    expect(BEAN_SORT_COLUMNS.batch.value(b('3'))! < BEAN_SORT_COLUMNS.batch.value(b('12'))!).toBe(true);
    expect(sortColumnOptions(BEAN_SORT_COLUMNS).find((c) => c.value === 'name')).toMatchObject({ asc: 'Ascending (A–Z)' });
    expect(sortColumnOptions(BEAN_SORT_COLUMNS).find((c) => c.value === 'roast')).toMatchObject({ asc: 'Ascending (lightest first)', desc: 'Descending (darkest first)' });
  });
});

describe('freeze periods', () => {
  it('puts the open period first, then by thaw date, like the API', () => {
    const periods = [
      { id: 'old', frozenOn: '2026-10-01', thawedOn: '2026-10-03' },
      { id: 'open', frozenOn: '2026-10-08', thawedOn: null },
      { id: 'mid', frozenOn: '2026-10-04', thawedOn: '2026-10-06' },
    ];
    expect(periodsLatestFirst(periods).map((p) => p.id)).toEqual(['open', 'mid', 'old']);
    expect(latestThaw(periods)).toBe('2026-10-06');
    expect(latestThaw([])).toBe('');
  });
});

describe('roastLabel', () => {
  it('shows the roast name only when the workspace records names', () => {
    const named = { detailedRoastLevel: 'city_plus' as const, roastLevel: 'medium' as const };
    expect(roastLabel(named, 'names')).toBe('City+');
    expect(roastLabel(named, 'levels')).toBe('Medium');
    expect(roastLabel({ detailedRoastLevel: null, roastLevel: 'dark' }, 'names')).toBe('Dark');
    expect(roastLabel({ detailedRoastLevel: null, roastLevel: null }, 'levels')).toBeNull();
  });
});

describe('batch no.', () => {
  const b = { roasterName: 'Home', beanName: 'Ethiopia Guji', batchNumber: '3' };
  it('labels the bean with its batch, or without one', () => {
    expect(beanLabel(b)).toBe('Home – Ethiopia Guji · Batch 3');
    expect(beanLabel({ ...b, batchNumber: null })).toBe('Home – Ethiopia Guji');
    expect(batchSuffix({ batchNumber: 'R-12' })).toBe(' · Batch R-12');
  });
  it('a copy moves a whole-number batch on, else starts blank', () => {
    expect(nextBatch('3')).toBe('4');
    expect(nextBatch(' 09 ')).toBe('10');
    expect(nextBatch('R-12')).toBe('');
    expect(nextBatch(null)).toBe('');
  });
});

describe('varieties and species', () => {
  const geisha = bean({ beanName: 'Panama', varieties: ['Geisha'], species: ['arabica'] });
  const sl = bean({ beanName: 'Kenya', varieties: ['SL28', 'SL34'], species: ['arabica'] });
  const crema = bean({ beanName: 'Crema', varieties: ['geisha'], species: ['arabica', 'robusta'] });
  const plain = bean({ beanName: 'Plain' });

  it('labels the varieties, then the species', () => {
    expect(varietyLabel(sl)).toBe('SL28, SL34 · Arabica');
    expect(varietyLabel(bean({ species: ['arabica', 'robusta'] }))).toBe('Arabica & Robusta');
    expect(varietyLabel(plain)).toBeNull();
  });

  it('offers each variety once and each species the beans have, after the fixed filters', () => {
    const extra = beanFilterOptions([geisha, sl, crema, plain]).filter((o) => o.group);
    expect(extra).toEqual([
      { value: 'variety:Geisha', label: 'Geisha', group: 'Variety' },
      { value: 'variety:SL28', label: 'SL28', group: 'Variety' },
      { value: 'variety:SL34', label: 'SL34', group: 'Variety' },
      { value: 'species:arabica', label: 'Arabica', group: 'Species' },
      { value: 'species:robusta', label: 'Robusta', group: 'Species' },
    ]);
    // A remembered choice stays offered after its beans are gone.
    expect(beanFilterOptions([plain], 'variety:Sidra').map((o) => o.value)).toContain('variety:Sidra');
  });

  it('filters by a variety ignoring case, or by a species', () => {
    const beans = [geisha, sl, crema, plain];
    expect(beans.filter(beanFilter('variety:GEISHA').test).map((b) => b.beanName)).toEqual(['Panama', 'Crema']);
    expect(beans.filter(beanFilter('species:robusta').test).map((b) => b.beanName)).toEqual(['Crema']);
    expect(isBeanFilter('species:robusta')).toBe(true);
    expect(isBeanFilter('species:coffea')).toBe(false);
    expect(isBeanFilter('variety:')).toBe(false);
  });

  it('sorts by the first variety, beans without one last', () => {
    expect(order([plain, sl, geisha], 'variety_asc')).toEqual(['Panama', 'Kenya', 'Plain']);
  });
});

describe('resting (docs/api/beans.md §4)', () => {
  it('is the ready day while resting, past it too, until made active', () => {
    expect(restingUntil({ restingUntil: '2026-11-02' })).toBe('2026-11-02');
    expect(restingUntil({ restingUntil: null })).toBeNull();
    expect(restReady({ restingUntil: '2026-11-02' }, '2026-10-29')).toBe(false);
    expect(restReady({ restingUntil: '2026-10-29' }, '2026-10-29')).toBe(true);
    expect(restReady({ restingUntil: null }, '2026-10-29')).toBe(false);
  });
  it('puts a bean on the Active, Resting or Archived tab', () => {
    expect(beanState(bean({}))).toBe('active');
    expect(beanState(bean({ restingUntil: '2026-11-02' }))).toBe('resting');
    expect(beanState(bean({ archivedAt: '2026-11-01T00:00:00Z' }))).toBe('archived');
  });
  it('offers a resting bean in the brew picker only when both the setting and its box are on', () => {
    expect(inBrewPicker(bean({}), true)).toBe(true);
    expect(inBrewPicker(bean({}), false)).toBe(true);
    expect(inBrewPicker(bean({ restingUntil: '2026-11-02' }), true)).toBe(false);
    expect(inBrewPicker(bean({ restingUntil: '2026-11-02', restInBrewPicker: true }), true)).toBe(true);
    expect(inBrewPicker(bean({ restingUntil: '2026-11-02', restInBrewPicker: true }), false)).toBe(false);
    expect(inBrewPicker(bean({ archivedAt: '2026-11-01T00:00:00Z' }), true)).toBe(false);
  });
});

describe('beanStock', () => {
  it('counts active and resting beans, splitting out resting, with the frozen part of ready, and leaves archived out', () => {
    const beans = [
      bean({ inventoryWeightGrams: 200 }),
      bean({ inventoryWeightGrams: 250, frozen: true }),
      bean({ inventoryWeightGrams: 300, restingUntil: '2026-11-25' }),
      bean({ inventoryWeightGrams: 1000, archivedAt: '2026-10-01T00:00:00Z' }),
    ];
    expect(beanStock(beans)).toEqual({ total: 750, ready: 450, resting: 300, frozen: 250 });
  });
  it('is all zero with no beans', () => {
    expect(beanStock([])).toEqual({ total: 0, ready: 0, resting: 0, frozen: 0 });
  });
});
