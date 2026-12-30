import { expect, it } from 'vitest';
import type { BrewLog } from '../api/types';
import { draftFromLog, parseBrewDraft } from './brewDraft';
import { QUICK_TASTES, quickTastesError, quickTastesText } from './quickTastes';

it('EASY-MODE-42: writes the picked ones as on the buttons, and nothing for none', () => {
  expect(quickTastesText(['too_sour', 'too_weak'])).toBe('Too sour / acidic · Too weak');
  expect(quickTastesText(['just_right'])).toBe('Just right');
  expect(quickTastesText(null)).toBe('');
});

it('EASY-MODE-24: every quick taste but Just right clashes with exactly one other', () => {
  for (const a of QUICK_TASTES.filter((t) => t !== 'just_right')) {
    expect(quickTastesError([a, 'just_right']), a).toBeTruthy();
    expect(QUICK_TASTES.filter((b) => b !== a && b !== 'just_right' && quickTastesError([a, b])), a).toHaveLength(1);
  }
});

it("EASY-MODE-42: editing or repeating a brew doesn't send them, so an edit keeps them and a repeat has none", () => {
  const log = { actualDoseGrams: 15, actualWaterGrams: 250, actualIceGrams: null, actualYieldGrams: null, tdsPercent: null, actualTempC: null, grinder: null, tools: [], guests: [], problems: [], flavors: [], actualGrindSetting: null, grindRpm: null, beanWeightInGrams: null, groundWeightOutGrams: null, dilutionRatio: null, jarWaterGrams: null, actualTimeSec: 150, forMe: true, quickTastes: ['too_weak'] } as unknown as BrewLog;
  const { values } = parseBrewDraft(draftFromLog(log));
  expect(values).not.toBeNull();
  expect(values).not.toHaveProperty('quickTastes');
});
