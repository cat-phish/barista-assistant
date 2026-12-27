import { describe, expect, it } from 'vitest';
import { WHATS_NEW, unseenEntries, type WhatsNewEntry } from './whatsNew';

// docs/specs/features/F-WHATS-NEW.md
const notes: WhatsNewEntry[] = [
  { version: '0.3.0', items: ['Three'] },
  { version: '0.2.0', items: ['Two'] },
  { version: '0.1.0', items: ['One'] },
];
const versions = (r: { entries: readonly WhatsNewEntry[] }) => r.entries.map((e) => e.version);

describe('unseenEntries', () => {
  it('WHATS-NEW-9: entries above the marker, by position only', () => {
    expect(unseenEntries('0.1.0', notes)).toEqual({ entries: notes.slice(0, 2), save: null });
    expect(unseenEntries('0.3.0', notes)).toEqual({ entries: [], save: null });
    // Position, not name: a version that sorts "higher" as text but sits lower in the file.
    const odd = [{ version: '1.0.0', items: ['New'] }, { version: '2026.12.21', items: ['Old'] }];
    expect(versions(unseenEntries('2026.12.21', odd))).toEqual(['1.0.0']);
  });

  it('WHATS-NEW-10: no marker shows only the newest entry, saving nothing until dismissed', () => {
    expect(unseenEntries(undefined, notes)).toEqual({ entries: [notes[0]], save: null });
    expect(unseenEntries(undefined, [])).toEqual({ entries: [], save: '' });
  });

  it("WHATS-NEW-11: a marker of '' shows every entry", () => {
    expect(unseenEntries('', notes)).toEqual({ entries: notes, save: null });
    expect(unseenEntries('', [])).toEqual({ entries: [], save: null });
  });

  it('WHATS-NEW-12: an unknown marker saves the newest version and shows nothing', () => {
    expect(unseenEntries('2026.12.01', notes)).toEqual({ entries: [], save: '0.3.0' });
  });

  it('defaults to the bundled notes file', () => {
    expect(unseenEntries('')).toEqual({ entries: WHATS_NEW, save: null });
  });
});

describe('WHATS_NEW notes file', () => {
  it('WHATS-NEW-6: versions unique and non-empty, every entry has non-empty items', () => {
    const seen = new Set<string>();
    for (const entry of WHATS_NEW) {
      expect(entry.version.trim()).not.toBe('');
      expect(seen.has(entry.version)).toBe(false);
      seen.add(entry.version);
      expect(entry.items.length).toBeGreaterThan(0);
      for (const item of entry.items) expect(item.trim()).not.toBe('');
    }
  });
});

describe('shared/src/whatsNew.ts', () => {
  // The frontend image copies in only this file (frontend/Dockerfile), so an
  // import would break the image build while every local test still passes.
  it('imports nothing', () => {
    const source = Object.values(import.meta.glob('../../../shared/src/whatsNew.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
    expect(source).toBeTruthy();
    expect(source).not.toMatch(/^\s*(import|export\s.*\sfrom)\s/m);
  });
});
