import { describe, expect, it } from 'vitest';
import type { Container } from '../api/containers';
import type { Bean } from '../api/types';
import { changeLabel, countResult, isTouched, netGrams, problemSummary, startEntry, toCount } from './inventory';

const atmos: Container = { id: 'c1', name: 'Atmos', weightGrams: 386, archivedAt: null, createdAt: '2026-01-01T00:00:00Z' };
const tin: Container = { id: 'c2', name: 'Tin', weightGrams: 100.25, archivedAt: null, createdAt: '2026-01-01T00:00:00Z' };
const bean = { id: 'b1', containerId: 'c1', inventoryWeightGrams: 650 } as Bean;

describe('inventory rows (F-INVENTORY)', () => {
  it('INVENTORY-10 rounds net to whole grams the same way as the API', () => {
    expect(netGrams(1000, 386)).toBe(614);
    expect(netGrams(1000.5, 386.25)).toBe(614); // 614.25
    expect(netGrams(100.75, 100.25)).toBe(1); // 0.5 rounds up
    expect(netGrams(250.4, null)).toBe(250);
  });

  it('INVENTORY-10 shows net and change, refuses lighter than the container, counts 0 g', () => {
    const entry = { ...startEntry(bean), gross: '1000' };
    expect(countResult(bean, entry, [atmos])).toEqual({ kind: 'weighed', grossGrams: 1000, net: 614, change: -36, noContainer: false });
    expect(countResult(bean, { ...entry, gross: '380' }, [atmos])).toMatchObject({ kind: 'error', error: 'Lighter than its container (386 g)' });
    expect(countResult(bean, { ...entry, gross: '386' }, [atmos])).toMatchObject({ kind: 'weighed', net: 0 });
    expect(countResult(bean, { ...entry, gross: 'abc' }, [atmos])).toMatchObject({ kind: 'error' });
    expect(countResult(bean, { ...entry, containerId: null, gross: '300' }, [atmos])).toMatchObject({ net: 300, noContainer: true });
  });

  it('INVENTORY-11 treats a blank row as skipped and Matches as counted', () => {
    expect(countResult(bean, startEntry(bean), [atmos])).toEqual({ kind: 'skip' });
    expect(countResult(bean, { ...startEntry(bean), gross: '900', mark: 'skip' }, [atmos])).toEqual({ kind: 'skip' });
    expect(countResult(bean, { ...startEntry(bean), mark: 'matches' }, [atmos])).toEqual({ kind: 'matches' });
  });

  it('INVENTORY-12 sends the container only when it changed', () => {
    const same = { ...startEntry(bean), gross: '1000' };
    expect(toCount(bean, same, countResult(bean, same, [atmos]))).toEqual({ beanId: 'b1', grossGrams: 1000 });
    const moved = { ...same, containerId: 'c2' };
    expect(toCount(bean, moved, countResult(bean, moved, [atmos, tin]))).toEqual({ beanId: 'b1', containerId: 'c2', grossGrams: 1000 });
    const matched = { ...startEntry(bean), mark: 'matches' as const };
    expect(toCount(bean, matched, { kind: 'matches' })).toEqual({ beanId: 'b1', matches: true });
    expect(toCount(bean, startEntry(bean), { kind: 'skip' })).toBeNull();
  });

  it('INVENTORY-14 knows when leaving would lose entries', () => {
    expect(isTouched(bean, startEntry(bean))).toBe(false);
    expect(isTouched(bean, { ...startEntry(bean), mark: 'skip' })).toBe(false);
    expect(isTouched(bean, { ...startEntry(bean), gross: '1' })).toBe(true);
    expect(isTouched(bean, { ...startEntry(bean), containerId: null })).toBe(true);
    expect(changeLabel(-36)).toBe('−36 g');
    expect(changeLabel(12)).toBe('+12 g');
    expect(changeLabel(0)).toBe('no change');
  });

  it('INVENTORY-12 names the offending bean(s) in the finish error banner', () => {
    expect(problemSummary([])).toBe('');
    expect(problemSummary([{ name: 'Roaster Light', error: 'Lighter than its container (386 g)' }])).toBe(
      'Fix Roaster Light before finishing: Lighter than its container (386 g).',
    );
    expect(problemSummary([
      { name: 'Roaster A', error: 'Lighter than its container (386 g)' },
      { name: 'Roaster B', error: 'Enter a number' },
    ])).toBe('Fix 2 rows before finishing: Roaster A, Roaster B.');
  });
});
