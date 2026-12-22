import { describe, expect, it } from 'vitest';
import { fileChatLimits, readAccountFile } from './accountSettings';

const exported = {
  format: 'barista-account',
  version: 1,
  exportedAt: '2026-12-21T08:00:00.000Z',
  preferences: { volumeUnit: 'ml' },
  aiPrompt: null,
  aiPreferences: null,
  research: null,
  chatLimits: { maxBytes: 1000, maxDays: 30, periodMaxBrews: null },
  notificationChannels: [],
};

describe('account settings file', () => {
  it('test_SETTINGS_BACKUP_10_sections_in_file: one per section present, nulls included', () => {
    const read = readAccountFile(JSON.stringify(exported));
    expect(read.ok && read.sections).toEqual(['preferences', 'aiPrompt', 'aiPreferences', 'research', 'chatLimits', 'notificationChannels']);
    const { aiPrompt: _a, research: _r, ...some } = exported;
    const fewer = readAccountFile(JSON.stringify(some));
    expect(fewer.ok && fewer.sections).toEqual(['preferences', 'aiPreferences', 'chatLimits', 'notificationChannels']);
  });
  it('refuses what is not an account file', () => {
    expect(readAccountFile('{nope').ok).toBe(false);
    expect(readAccountFile(JSON.stringify({ format: 'barista-backup' })).ok).toBe(false);
    expect(readAccountFile('null').ok).toBe(false);
    expect(readAccountFile(JSON.stringify({ format: 'barista-account', version: 1 })).ok).toBe(false);
  });
  it("previews the file's chat limits, null as not set", () => {
    const read = readAccountFile(JSON.stringify(exported));
    expect(read.ok && fileChatLimits(read.file)).toEqual({ maxBytes: 1000, maxDays: 30 });
    expect(fileChatLimits({ format: 'barista-account', version: 1, chatLimits: null })).toEqual({ maxBytes: null, maxDays: null });
  });
});
