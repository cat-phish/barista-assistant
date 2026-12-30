import { describe, expect, it } from 'vitest';
import type { QuickEntry } from '../api/types';
import { DEFAULT_PREFERENCES } from '../composables/usePreferences';
import { moveQuick, QUICK_OPTIONS, quickSteps, toggleQuick } from './quickEntry';

const q: QuickEntry = { fields: ['water', 'yield', 'firstDrop', 'rating'], nudges: [], brewers: { b1: ['time', 'tds'] }, recipes: { r1: ['notes'] } };
const brew = { brewerId: null, recipeId: null, espresso: false, drinkTasting: false, show: () => true };

describe('quickSteps', () => {
  it('takes the recipe list, else the brewer list, else your own', () => {
    expect(quickSteps(q, { ...brew, brewerId: 'b1', recipeId: 'r1' })).toEqual(['notes']);
    expect(quickSteps(q, { ...brew, brewerId: 'b1', recipeId: 'r2' })).toEqual(['time', 'tds']);
    expect(quickSteps(q, { ...brew, brewerId: 'b2' })).toEqual(['water', 'yield', 'rating']);
  });
  it('drops hidden fields and what the brew cannot have', () => {
    expect(quickSteps(q, { ...brew, espresso: true, show: (f) => f !== 'brew.yield' })).toEqual(['water', 'firstDrop', 'rating']);
    expect(quickSteps({ ...q, fields: ['drinkRating'] }, brew)).toEqual([]);
    expect(quickSteps({ ...q, fields: ['drinkRating'] }, { ...brew, drinkTasting: true })).toEqual(['drinkRating']);
  });
  it("EASY-MODE-50, 51: asks who it's for once it's in a list, unless the field is hidden", () => {
    expect(quickSteps({ ...q, fields: ['forWho', 'rating'] }, brew)).toEqual(['forWho', 'rating']);
    expect(quickSteps({ ...q, fields: ['forWho', 'rating'] }, { ...brew, show: (f) => f !== 'brew.forWho' })).toEqual(['rating']);
    expect(QUICK_OPTIONS.map((o) => o.key)).toContain('forWho');
    expect(DEFAULT_PREFERENCES.quickEntry.fields).not.toContain('forWho');
  });
});

describe('editing a list', () => {
  it('moves within bounds, adds once, removes', () => {
    expect(moveQuick(['water', 'time', 'rating'], 'time', -1)).toEqual(['time', 'water', 'rating']);
    expect(moveQuick(['water', 'time'], 'water', -1)).toEqual(['water', 'time']);
    expect(toggleQuick(['water'], 'water', true)).toEqual(['water']);
    expect(toggleQuick(['water'], 'time', true)).toEqual(['water', 'time']);
    expect(toggleQuick(['water', 'time'], 'water', false)).toEqual(['time']);
  });
});
