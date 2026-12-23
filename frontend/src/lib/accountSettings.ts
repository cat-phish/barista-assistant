// The account settings file (docs/api/auth.md §1 "Account settings",
// F-SETTINGS-BACKUP): read in the browser before importing, so the dialog
// can offer one checkbox per section in it (SETTINGS-BACKUP-10). The server
// checks the rest and refuses a bad file with nothing changed.
import type { ChatLimits } from '../api/chats';
import type { User } from '../api/types';
import { slugify } from './slug';

export const ACCOUNT_SECTIONS = ['preferences', 'aiPrompt', 'aiPreferences', 'research', 'chatLimits', 'notificationChannels'] as const;
export type AccountSection = (typeof ACCOUNT_SECTIONS)[number];

export const SECTION_LABELS: Record<AccountSection, string> = {
  preferences: 'Preferences',
  aiPrompt: 'AI prompt',
  aiPreferences: 'Learned preferences',
  research: 'Research',
  chatLimits: 'Chat limits',
  notificationChannels: 'Notification channels',
};

// Only what the page reads; the rest goes back to the server as it is.
export interface AccountFile {
  format: 'barista-account';
  version: number;
  chatLimits?: ChatLimits | null;
  [section: string]: unknown;
}

export type ReadAccount = { ok: true; file: AccountFile; sections: AccountSection[] } | { ok: false; error: string };

export function readAccountFile(text: string): ReadAccount {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't JSON." };
  }
  if (typeof data !== 'object' || data === null || (data as { format?: unknown }).format !== 'barista-account') {
    return { ok: false, error: "That isn't an account settings file. Use one from Export account settings." };
  }
  const file = data as AccountFile;
  const sections = ACCOUNT_SECTIONS.filter((s) => s in file);
  if (sections.length === 0) return { ok: false, error: 'That file has no settings in it.' };
  return { ok: true, file, sections };
}

// The file's own chat limits, for the cleanup preview; null = not set (the server's apply).
export const fileChatLimits = (file: AccountFile): ChatLimits => ({ maxBytes: file.chatLimits?.maxBytes ?? null, maxDays: file.chatLimits?.maxDays ?? null });

// "barista-account-jordan-2026-12-22.json": whose settings, from the name or
// else the email before the @, so files from two accounts don't look alike.
export function accountFileName(user: Pick<User, 'name' | 'email'>, date: string): string {
  const who = slugify(user.name || user.email.split('@')[0]);
  return `barista-account-${who ? `${who}-` : ''}${date}.json`;
}
