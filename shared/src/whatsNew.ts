// What's new after a release (docs/specs/features/F-WHATS-NEW.md). The
// frontend bundles this file as source (frontend/src/lib/whatsNew.ts), so
// keep it free of imports.

export interface WhatsNewEntry {
  version: string; // a plain label, e.g. "0.2.0"; also the entry's id
  items: string[]; // one plain sentence per user-visible change: no links or markup
}

// Newest first. Entries are never removed or renamed once shipped
// (WHATS-NEW-6); each is approved by hand before it's committed (WHATS-NEW-21).
export const WHATS_NEW: readonly WhatsNewEntry[] = [];

// What a person hasn't seen, from their whatsNewSeen marker, and the marker
// to save without showing anything (null = keep it). Newer is decided by
// position in the file only, never by comparing versions (WHATS-NEW-9 to -12).
export function unseenEntries(
  marker: string | undefined,
  notes: readonly WhatsNewEntry[] = WHATS_NEW,
): { entries: readonly WhatsNewEntry[]; save: string | null } {
  if (marker === "") return { entries: notes, save: null };
  const seen = marker === undefined ? -1 : notes.findIndex((e) => e.version === marker);
  if (seen === -1) return { entries: [], save: notes[0]?.version ?? "" };
  return { entries: notes.slice(0, seen), save: null };
}
