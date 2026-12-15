// Counting stock by weighing the container (F-INVENTORY; docs/api/beans.md,
// "Inventory count"). One row's logic, shared by the Do inventory list, the
// one-at-a-time mode and Weigh on a single bean.
import type { InventoryCount } from '../api/beans';
import type { Container } from '../api/containers';
import type { Bean } from '../api/types';
import { formatGrams, parseDecimal } from './format';

// What's entered for one bean. mark: Matches (stock is right) or Skip.
export interface CountEntry {
  containerId: string | null;
  gross: string;
  mark: 'matches' | 'skip' | null;
}

export type CountResult =
  | { kind: 'skip' }
  | { kind: 'matches' }
  | { kind: 'weighed'; grossGrams: number; net: number; change: number; noContainer: boolean }
  | { kind: 'error'; error: string };

export const GROSS_LIMITS = { scale: 2, min: 0, max: 100_000, exclusiveMax: true } as const;

export function startEntry(bean: Bean): CountEntry {
  return { containerId: bean.containerId, gross: '', mark: null };
}

// Gross minus the container, to whole grams; the API's netGrams
// (backend/src/beanContainers.ts) does the same sum.
export function netGrams(grossGrams: number, containerGrams: number | null): number {
  return Math.round((Math.round(grossGrams * 100) - Math.round((containerGrams ?? 0) * 100)) / 100);
}

export function countResult(bean: Bean, entry: CountEntry, containers: Container[]): CountResult {
  if (entry.mark) return { kind: entry.mark };
  if (!entry.gross.trim()) return { kind: 'skip' }; // a blank row is skipped
  const gross = parseDecimal(entry.gross, GROSS_LIMITS);
  if (!gross.ok) return { kind: 'error', error: gross.error };
  let tare: number | null = null;
  if (entry.containerId) {
    const container = containers.find((c) => c.id === entry.containerId);
    if (!container) return { kind: 'error', error: 'Its container is not loaded' };
    tare = container.weightGrams;
  }
  const net = netGrams(gross.value, tare);
  if (net < 0) return { kind: 'error', error: `Lighter than its container (${formatGrams(tare ?? 0)} g)` };
  return { kind: 'weighed', grossGrams: gross.value, net, change: net - bean.inventoryWeightGrams, noContainer: tare === null };
}

// The request row, or null when there's nothing to save.
export function toCount(bean: Bean, entry: CountEntry, result: CountResult): InventoryCount | null {
  const container = entry.containerId === bean.containerId ? {} : { containerId: entry.containerId };
  if (result.kind === 'weighed') return { beanId: bean.id, ...container, grossGrams: result.grossGrams };
  if (result.kind === 'matches') return { beanId: bean.id, ...container, matches: true };
  return null;
}

// Something would be lost by leaving.
export function isTouched(bean: Bean, entry: CountEntry): boolean {
  return entry.gross.trim() !== '' || entry.mark === 'matches' || entry.containerId !== bean.containerId;
}

// -36 -> "−36 g", 12 -> "+12 g", 0 -> "no change"
export function changeLabel(change: number): string {
  if (change === 0) return 'no change';
  return `${change > 0 ? '+' : '−'}${Math.abs(change)} g`;
}

// Names the invalid bean(s) so One at a time mode (and long lists) point right
// at what needs fixing (F-INVENTORY INVENTORY-12).
export function problemSummary(problems: ReadonlyArray<{ name: string; error: string }>): string {
  if (problems.length === 0) return '';
  if (problems.length === 1) {
    const { name, error } = problems[0]!;
    return `Fix ${name} before finishing: ${error.replace(/\.$/, '')}.`;
  }
  return `Fix ${problems.length} rows before finishing: ${problems.map((p) => p.name).join(', ')}.`;
}
