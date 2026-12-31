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
    create.mockRejectedValueOnce(new ApiError(0, "Can't reach the server.")).mockResolvedValueOnce({ brewLog: log });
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
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(log, create.mock.calls[0]![1]);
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
});
