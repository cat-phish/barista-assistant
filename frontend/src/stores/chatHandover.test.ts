import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { chartAttachment } from '../lib/chartHarvest';
import { useChatHandoverStore } from './chatHandover';

const table = { head: ['Day', 'Brews'], rows: [['Mon', 2]] };
const chart = (key: string, filters: string) => chartAttachment(key.split(':')[0]!, key, key, null, filters, table);

describe('chat handover tray', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('keeps one item per chart and filters, and another under other filters', () => {
    const tray = useChatHandoverStore();
    const week = chart('brews:brews.count', 'Last 7 days');
    tray.add(week);
    tray.add(chart('brews:brews.count', 'Last 7 days'));
    expect(tray.pending).toHaveLength(1);
    const month = chart('brews:brews.count', 'Last 30 days');
    expect(tray.has(month.id)).toBe(false);
    tray.add(month);
    expect(tray.pending.map((c) => c.id)).toEqual([week.id, month.id]);
  });

  it('removes one, and take empties it', () => {
    const tray = useChatHandoverStore();
    const a = chart('brews:brews.count', 'All time');
    const b = chart('beans:beans.roast', 'All time');
    tray.add(a);
    tray.add(b);
    tray.remove(a.id);
    expect(tray.take().map((c) => c.id)).toEqual([b.id]);
    expect(tray.pending).toEqual([]);
    expect(tray.has(b.id)).toBe(false);
  });
});
