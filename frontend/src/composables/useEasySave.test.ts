import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type BrewLogInput, brewLogsApi } from '../api/brews';
import { ApiError } from '../api/client';
import type { BrewLog } from '../api/types';
import { emptyDraft } from '../lib/brewDraft';
import { PLAIN_DIAL } from '../lib/grindDial';
import { NO_ANSWER_MS, parseEasyBrew, useEasySave } from './useEasySave';

describe('parseEasyBrew', () => {
  const setup = { ...emptyDraft(), dose: '15', water: '250', temp: '93', time: '2:50' };
  const filter = { kind: 'filter', shotGrams: null, fromScale: false, repeated: false, waterProfileId: 'tap', tempUnit: 'c', grinder: null } as const;

  it('EASY-MODE-17, 19, 20: saves what setup and the timer know, and nothing an earlier log form left', () => {
    const left = { yieldGrams: '231', vesselId: 'v1', vesselGrams: 400, tds: '1.4', jarWater: '100', rating: 4, notes: 'Nice', problemIds: ['p'], flavors: ['fruity'], forGuests: true, forMe: false, guestIds: ['sam'], waterProfileId: 'other' };
    const { values, unsaved } = parseEasyBrew({ ...setup, ...left }, filter);
    expect(unsaved).toEqual([]);
    expect(values).toMatchObject({
      actualDoseGrams: 15, actualWaterGrams: 250, actualTempC: 93, actualTimeSec: 170, actualYieldGrams: null, vesselId: null, tdsPercent: null, jarWaterGrams: null,
      rating: null, tastingNotes: null, problemIds: [], flavors: [], forMe: true, guestIds: [], unnamedGuests: 0, waterProfileId: 'tap',
    });
  });

  it('EASY-MODE-20: a repeat keeps its guests, and is for you when they are all archived', () => {
    const forSam = { ...setup, forGuests: true, forMe: false, guestIds: ['sam'] };
    expect(parseEasyBrew(forSam, { ...filter, repeated: true }).values).toMatchObject({ forMe: false, guestIds: ['sam'] });
    expect(parseEasyBrew({ ...forSam, guestIds: [] }, { ...filter, repeated: true }).values).toMatchObject({ forMe: true, guestIds: [] });
  });

  it("EASY-MODE-18: the shot weight is the scale's, else the target", () => {
    const shot = { ...filter, kind: 'espresso', shotGrams: 36 } as const;
    expect(parseEasyBrew({ ...setup, yieldGrams: '37.2' }, { ...shot, fromScale: true }).values).toMatchObject({ actualYieldGrams: 37.2, actualWaterGrams: null });
    expect(parseEasyBrew({ ...setup, yieldGrams: '30' }, shot).values).toMatchObject({ actualYieldGrams: 36 });
  });

  it('EASY-MODE-53: leaves out each mistyped optional value, and says what was wrong with it', () => {
    const draft = { ...setup, temp: '930', grind: '2o', rpm: '10', beanIn: '15', groundOut: '16' };
    const { values, unsaved } = parseEasyBrew(draft, { ...filter, grinder: { ...PLAIN_DIAL, variableSpeed: true, rpmMin: null, rpmMax: null } });
    expect(values).toMatchObject({ actualDoseGrams: 15, actualTempC: null, actualGrindSetting: null, grindRpm: null, beanWeightInGrams: 15, groundWeightOutGrams: null });
    expect(unsaved).toEqual([
      { label: 'Water temp', typed: '930', error: 'Must be at most 100' },
      { label: 'Grind setting', typed: '2o', error: 'Enter a number' },
      { label: 'Speed (RPM)', typed: '10', error: 'Must be at least 50' },
      { label: 'Grounds out', typed: '16', error: 'More than the beans weighed in' },
    ]);
    expect(draft.grind).toBe('2o'); // setup keeps what was typed
  });
});

describe('useEasySave', () => {
  const input = { beanId: 'b1' } as BrewLogInput;
  const log = { id: 'log1' } as BrewLog;
  const create = vi.spyOn(brewLogsApi, 'create');
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-30T08:00:00Z') });
    create.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('EASY-MODE-21, 22: a failed save says why, and Try again sends the same id and values', async () => {
    const onSaved = vi.fn();
    const { start, retry, saving, error } = useEasySave(onSaved);
    create.mockRejectedValueOnce(new ApiError(0, "Can't reach the server.")).mockResolvedValueOnce({ brewLog: log, reminder: 'queued' });
    start('w1', input);
    expect(saving.value).toBe(true);
    await flushPromises();
    expect([saving.value, error.value]).toEqual([false, "Can't reach the server."]);
    await vi.advanceTimersByTimeAsync(60_000);
    retry();
    expect([saving.value, error.value]).toEqual([true, '']);
    await flushPromises();
    expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
    expect(create.mock.calls[0]).toEqual(['w1', { beanId: 'b1', id: expect.stringMatching(/^[0-9a-f-]{36}$/), timestamp: '2026-12-30T08:00:00.000Z' }]);
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(log, create.mock.calls[0]![1], 'queued');
  });

  it('EASY-MODE-21: no answer in 15 seconds counts as not saved, and a late answer still counts once', async () => {
    const onSaved = vi.fn();
    const { start, retry, saving, error } = useEasySave(onSaved);
    const answers: ((r: { brewLog: BrewLog }) => void)[] = [];
    create.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    start('w1', input);
    await vi.advanceTimersByTimeAsync(NO_ANSWER_MS - 1);
    expect(saving.value).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect([saving.value, error.value]).toEqual([false, "The server didn't answer. Check your connection and try again."]);
    retry();
    for (const answer of answers) answer({ brewLog: log });
    await flushPromises();
    expect(onSaved).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(NO_ANSWER_MS);
    expect([saving.value, error.value]).toEqual([false, '']);
  });

  it("EASY-MODE-21: the first try failing late doesn't end the second", async () => {
    const { start, retry, saving, error } = useEasySave(vi.fn());
    let fail = (_: Error): void => {};
    create.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject))).mockImplementationOnce(() => new Promise(() => {}));
    start('w1', input);
    await vi.advanceTimersByTimeAsync(NO_ANSWER_MS);
    retry();
    fail(new ApiError(502, 'Request failed (502)'));
    await flushPromises();
    expect([saving.value, error.value]).toEqual([true, '']);
  });

  it('saves one brew for a double tap on Finish, and forgets an abandoned one', async () => {
    const onSaved = vi.fn();
    const { start, reset } = useEasySave(onSaved);
    create.mockResolvedValue({ brewLog: log });
    start('w1', input);
    start('w1', input);
    expect(create).toHaveBeenCalledTimes(1);
    reset();
    await flushPromises();
    expect(onSaved).not.toHaveBeenCalled();
  });

  // Without the timer the values can change between two tries (EASY-MODE-47).
  describe('a brew that can still be changed', () => {
    const update = vi.spyOn(brewLogsApi, 'update');
    const remove = vi.spyOn(brewLogsApi, 'remove');
    const lost = new ApiError(0, "Can't reach the server.");
    const first = { beanId: 'b1', actualDoseGrams: 15, actualTimeSec: 170, rating: 4, quickTastes: ['too_weak'], suggestionId: 's1', suggestionRoute: 0, expectedFinishMinSec: 160 } as unknown as BrewLogInput;
    // Saves with the first try's answer lost, and the server there again after it.
    async function lostFirst() {
      const onSaved = vi.fn();
      const easy = useEasySave(onSaved);
      create.mockRejectedValueOnce(lost).mockResolvedValue({ brewLog: log });
      easy.start('w1', first, true);
      await flushPromises();
      const save = async (input: BrewLogInput) => {
        easy.start('w1', input, true);
        await flushPromises();
      };
      return { ...easy, onSaved, save };
    }
    beforeEach(() => {
      update.mockReset().mockResolvedValue({ brewLog: { ...log, rating: 2 } });
      remove.mockReset().mockResolvedValue(undefined as never);
    });

    it('EASY-MODE-47: sends the first values again, then what differs from them; a cleared value counts', async () => {
      const { save, onSaved } = await lostFirst();
      const { suggestionId: _id, suggestionRoute: _route, ...rest } = first;
      const changed = { ...rest, actualDoseGrams: 16, rating: null, quickTastes: [] } as BrewLogInput;
      await save(changed);
      expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
      expect(update.mock.calls).toEqual([['w1', 'log1', { actualDoseGrams: 16, rating: null, quickTastes: [], suggestionId: null, suggestionRoute: null }]]);
      expect(onSaved).toHaveBeenCalledExactlyOnceWith({ id: 'log1', rating: 2 }, expect.objectContaining(changed), undefined);
    });

    it('EASY-MODE-47: nothing changed sends no PATCH, and another route of a suggestion goes with its id', async () => {
      const same = await lostFirst();
      await same.save({ ...first });
      expect(update).not.toHaveBeenCalled();
      expect(same.onSaved).toHaveBeenCalledTimes(1);
      const route = await lostFirst();
      await route.save({ ...first, suggestionRoute: 1 });
      expect(update.mock.calls[0]![2]).toEqual({ suggestionId: 's1', suggestionRoute: 1 });
    });

    it('EASY-MODE-47: a failed PATCH is still not saved, and is sent again, also for a value changed back since', async () => {
      const { save, onSaved, saving, error } = await lostFirst();
      update.mockRejectedValueOnce(lost);
      await save({ ...first, rating: 2 });
      expect([saving.value, error.value]).toEqual([false, lost.message]);
      expect(onSaved).not.toHaveBeenCalled();
      await save({ ...first }); // that PATCH may have arrived too
      expect(update.mock.calls.map((c) => c[2])).toEqual([{ rating: 2 }, { rating: 4 }]);
      expect(onSaved).toHaveBeenCalledTimes(1);
    });

    it("EASY-MODE-47: a changed finish window, which PATCH doesn't take, saves the brew anew under the same id", async () => {
      const { save, onSaved, error } = await lostFirst();
      remove.mockRejectedValueOnce(lost);
      const changed = { ...first, expectedFinishMinSec: 200, rating: 2 };
      await save(changed);
      expect(error.value).toBe(lost.message);
      remove.mockRejectedValueOnce(new ApiError(404, 'Brew log not found')); // the first DELETE did arrive
      await save(changed);
      const { id, timestamp } = create.mock.calls[0]![1];
      expect(create.mock.lastCall![1]).toEqual({ ...changed, id, timestamp });
      expect(update).not.toHaveBeenCalled();
      expect(onSaved).toHaveBeenCalledTimes(1);
    });

    it("EASY-MODE-47: an answer after the 15 seconds doesn't end a page that may have changed since", async () => {
      const onSaved = vi.fn();
      const { start, error } = useEasySave(onSaved);
      let answer = (_: { brewLog: BrewLog }): void => {};
      create.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve))).mockResolvedValue({ brewLog: log });
      start('w1', first, true);
      await vi.advanceTimersByTimeAsync(NO_ANSWER_MS);
      answer({ brewLog: log });
      await flushPromises();
      expect(onSaved).not.toHaveBeenCalled();
      expect(error.value).not.toBe('');
      start('w1', { ...first, rating: 2 }, true);
      await flushPromises();
      expect(update.mock.calls[0]![2]).toEqual({ rating: 2 });
      expect(onSaved).toHaveBeenCalledTimes(1);
    });
  });
});
