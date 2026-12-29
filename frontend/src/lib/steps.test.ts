import { describe, expect, it } from 'vitest';
import type { Mark, StepFields } from '../api/types';
import {
  brewSchedule,
  finishSpread,
  finishStatus,
  formatFinishWindow,
  insertStepAfter,
  machineNote,
  moveStep,
  nextTempChange,
  parseFinishWindow,
  parseSteps,
  plannedEnd,
  plannedStarts,
  plannedTimes,
  pourAmounts,
  recipeWarnings,
  kettleLine,
  pourStyleLine,
  proposedStepDrafts,
  splitPrep,
  stepDraft,
  type StepDraft,
  stepInstruction,
  stepsTotalLine,
  stepTimeParts,
  stepTitle,
  stepTypesFor,
} from './steps';
import { prepCountdown, prepLeft, prepSide } from './prepSteps';

const step = (s: Partial<StepFields>): StepFields => ({
  stepType: 'pour', label: null, durationSec: 10, advance: 'auto', targetWaterGrams: null, targetTempC: null,
  pressureBar: null, pressureEndBar: null, flowRate: null, flowEndRate: null, scalesWithBatch: true,
  kettleSetC: null, pourStyle: null, pourRateGs: null, noteBefore: null, noteAfter: null, records: null, tempOffsetC: null, kettleOffsetC: null, ...s,
});
const draft = (s: Partial<StepFields> & { water?: string }) => ({ ...stepDraft('k', { durationSec: 10, ...s }), ...(s.water !== undefined ? { water: s.water } : {}) });
const mark = (kind: Mark['kind'], atSec: number, stepOrder: number | null = null): Mark => ({ kind, stepOrder, atSec });

describe('scalesWithBatch', () => {
  it('defaults by type, keeps what a saved step says, and goes out with the step', () => {
    expect(stepDraft('k', { stepType: 'bloom' }).scalesWithBatch).toBe(true);
    expect(stepDraft('k', { stepType: 'stir' }).scalesWithBatch).toBe(false);
    expect(stepDraft('k').scalesWithBatch).toBe(true); // a new pour
    const saved = stepDraft('k', { stepType: 'pour', targetWaterGrams: 100, durationSec: 10, scalesWithBatch: false });
    expect(saved.scalesWithBatch).toBe(false);
    expect(parseSteps([saved], 'filter').steps[0]?.scalesWithBatch).toBe(false);
    const ticked = stepDraft('k', { stepType: 'stir', durationSec: 10, scalesWithBatch: true });
    expect(parseSteps([ticked], 'filter').steps[0]?.scalesWithBatch).toBe(true);
  });
});

describe('step types per kind', () => {
  it('pour over and espresso get their own types, both get Prep (first) and Other', () => {
    expect(stepTypesFor('filter')).toEqual(['prep', 'bloom', 'pour', 'swirl', 'stir', 'wait', 'press', 'other']);
    expect(stepTypesFor('espresso')).toEqual(['prep', 'preinfusion', 'soak', 'pressure', 'flow', 'other']);
  });
});

describe('parseSteps', () => {
  it('parses durations, how each step moves on, and values', () => {
    const { steps, errors } = parseSteps(
      [
        draft({ stepType: 'bloom', durationSec: 45, advance: 'tap', targetWaterGrams: 50, targetTempC: 85 }),
        draft({ stepType: 'pour', durationSec: 30, targetWaterGrams: 250, targetTempC: 93 }),
        { ...draft({ stepType: 'wait', label: 'Drawdown' }), duration: '' }, // last: until you finish
      ],
      'filter',
    );
    expect(errors).toEqual({});
    expect(steps.map((s) => [s.stepType, s.durationSec, s.advance, s.targetWaterGrams, s.targetTempC, s.label])).toEqual([
      ['bloom', 45, 'tap', 50, 85, null],
      ['pour', 30, 'auto', 250, 93, null],
      ['wait', null, 'auto', null, null, 'Drawdown'],
    ]);
  });

  it('flags the same problems as the API, on the right step', () => {
    const open = { ...draft({ stepType: 'wait' }), duration: '' };
    expect(parseSteps([open, draft({ stepType: 'stir' })], 'filter').errors[0]).toMatch(/only the last step/);
    expect(parseSteps([{ ...open, advance: 'auto_log' }], 'filter').errors[0]).toMatch(/how long/);
    expect(parseSteps([draft({ stepType: 'pour', water: '' })], 'filter').errors[0]).toMatch(/weight to pour to/);
    expect(parseSteps([draft({ water: '100' }), draft({ water: '50' })], 'filter').errors[1]).toMatch(/running total/);
    expect(parseSteps([{ ...draft({ stepType: 'stir' }), duration: '1:7' }], 'filter').errors[0]).toMatch(/Time/);
    expect(parseSteps([{ ...draft({ stepType: 'stir' }), advance: 'first_drop' }], 'filter').errors[0]).toMatch(/espresso/);
    // A tap step's time is only a guide.
    expect(parseSteps([{ ...draft({ stepType: 'stir', advance: 'tap' }), duration: '' }, draft({ stepType: 'stir' })], 'filter').errors).toEqual({});
  });

  it('espresso: pressure/flow per type, ramps, one first-drop step; no water', () => {
    const profile = [
      { ...draft({ stepType: 'pressure', advance: 'first_drop' }), duration: '', pressure: '9' },
      draft({ stepType: 'soak', durationSec: 10 }),
      { ...draft({ stepType: 'flow' }), duration: '', flow: '4', flowEnd: '2' },
    ];
    const ok = parseSteps(profile, 'espresso');
    expect(ok.errors).toEqual({});
    expect(ok.steps.map((s) => [s.stepType, s.advance, s.durationSec, s.pressureBar, s.flowRate, s.flowEndRate])).toEqual([
      ['pressure', 'first_drop', null, 9, null, null],
      ['soak', 'auto', 10, null, null, null],
      ['flow', 'auto', null, null, 4, 2],
    ]);
    expect(parseSteps([{ ...draft({ stepType: 'pressure' }), pressure: '' }], 'espresso').errors[0]).toMatch(/pressure/);
    expect(parseSteps([{ ...draft({ stepType: 'flow' }), flowEnd: '2' }], 'espresso').errors[0]).toMatch(/flow/i);
    expect(parseSteps([{ ...draft({ stepType: 'preinfusion' }), pressure: '3', flow: '2' }], 'espresso').errors[0]).toMatch(/not both/);
    expect(parseSteps([{ ...draft({ stepType: 'pressure' }), pressure: '25' }], 'espresso').errors[0]).toMatch(/0–20/);
    const twoDrops = [{ ...draft({ stepType: 'soak', advance: 'first_drop' }) }, { ...draft({ stepType: 'soak', advance: 'first_drop' }) }];
    expect(parseSteps(twoDrops, 'espresso').errors[1]).toMatch(/Only one/);
    // A pour-over step left over after switching the method to espresso.
    expect(parseSteps([draft({ stepType: 'bloom', water: '50' })], 'espresso').errors[0]).toMatch(/shot profile step type/);
    // Water typed on an espresso "other" step is ignored, not sent.
    expect(parseSteps([{ ...draft({ stepType: 'other', label: 'x' }), water: '40' }], 'espresso').steps[0]?.targetWaterGrams).toBeNull();
  });
});

describe('prep steps', () => {
  const prep = (label: string, duration = '') => ({ ...stepDraft('k', { stepType: 'prep' }), label, duration });
  it('a label and an optional countdown; nothing else is kept', () => {
    const { steps, errors } = parseSteps([{ ...prep('Rinse the filter'), temp: '95', advance: 'tap' }, prep(' Preheat ', '2:00'), draft({ stepType: 'swirl' })], 'filter');
    expect(errors).toEqual({});
    expect(steps.slice(0, 2)).toEqual([
      step({ stepType: 'prep', label: 'Rinse the filter', durationSec: null, scalesWithBatch: false }),
      step({ stepType: 'prep', label: 'Preheat', durationSec: 120, scalesWithBatch: false }),
    ]);
    expect(parseSteps([prep('Warm the cup')], 'espresso').errors).toEqual({});
  });
  it('need a label, a valid time, and come before the brew steps', () => {
    expect(parseSteps([prep('')], 'filter').errors[0]).toMatch(/Say what to do/);
    expect(parseSteps([prep('Preheat', 'soon')], 'filter').errors[0]).toMatch(/Countdown/);
    expect(parseSteps([draft({ stepType: 'swirl' }), prep('Rinse')], 'filter').errors[1]).toMatch(/go before the brew steps/);
  });
  it('split off from the brew steps', () => {
    const steps = [step({ stepType: 'prep', label: 'Rinse' }), step({ stepType: 'bloom' })];
    expect(splitPrep(steps)).toEqual({ prep: [steps[0]], brew: [steps[1]] });
  });
  it('count down in whole seconds, to 0', () => {
    expect(prepLeft(1000, 120, 1000)).toBe(120);
    expect(prepLeft(1000, 120, 1500)).toBe(120); // 119.5 left shows 2:00
    expect(prepLeft(1000, 120, 31_000)).toBe(90);
    expect(prepLeft(1000, 120, 500_000)).toBe(0);
  });
  it('on the timer page: the side line, and the countdown before and after its start', () => {
    expect(prepSide(step({ stepType: 'prep', label: 'Preheat', durationSec: 120 }))).toBe('Preheat · 2:00');
    expect(prepSide(step({ stepType: 'prep', label: 'Rinse the filter', durationSec: null }))).toBe('Rinse the filter');
    expect(prepCountdown({ durationSec: null }, null, 0)).toEqual({ big: '', small: '', left: null, progress: 0 });
    expect(prepCountdown({ durationSec: 120 }, null, 5000)).toEqual({ big: '2:00', small: 'countdown', left: 120, progress: 0 });
    expect(prepCountdown({ durationSec: 120 }, 1000, 31_000)).toEqual({ big: '1:30', small: 'left', left: 90, progress: 0.25 });
    expect(prepCountdown({ durationSec: 120 }, 1000, 500_000)).toEqual({ big: '0:00', small: 'left', left: 0, progress: 1 });
  });
});

describe('planned starts', () => {
  it('add up durations; after a tap or first-drop step they are estimates; after an open step unknown', () => {
    expect(plannedStarts([step({ durationSec: 45, advance: 'tap' }), step({ durationSec: 30 }), step({ durationSec: null })])).toEqual([
      { at: 0, exact: true },
      { at: 45, exact: false },
      { at: 75, exact: false },
    ]);
    expect(plannedStarts([step({ durationSec: null, advance: 'first_drop' }), step({})])).toEqual([{ at: 0, exact: true }, null]);
  });
  it('prep steps are off the clock: the first brew step starts at 0:00', () => {
    const steps = [step({ stepType: 'prep', durationSec: 120 }), step({ durationSec: 30 }), step({ durationSec: 60 })];
    expect(plannedTimes(steps)).toEqual([
      { start: null, end: null },
      { start: { at: 0, exact: true }, end: { at: 30, exact: true } },
      { start: { at: 30, exact: true }, end: { at: 90, exact: true } },
    ]);
    expect(plannedEnd(steps)).toEqual({ at: 90, exact: true });
    expect(plannedEnd([step({ stepType: 'prep' })])).toBeNull();
  });
  it("ends too; a tap step's end is an estimate (its time is a guide)", () => {
    expect(plannedTimes([step({ durationSec: 30 }), step({ durationSec: 45, advance: 'tap' })])).toEqual([
      { start: { at: 0, exact: true }, end: { at: 30, exact: true } },
      { start: { at: 30, exact: true }, end: { at: 75, exact: false } },
    ]);
    expect(plannedEnd([step({ durationSec: 30 }), step({ durationSec: 60 })])).toEqual({ at: 90, exact: true });
    expect(plannedEnd([step({ durationSec: 30 }), step({ durationSec: null })])).toBeNull();
    expect(plannedEnd([])).toBeNull();
  });
});

describe("the builder's step times", () => {
  const steps = [
    step({ stepType: 'prep', durationSec: 120 }),
    step({ durationSec: 30 }),
    step({ durationSec: 45, advance: 'tap' }),
    step({ durationSec: 60 }),
    step({ durationSec: null }),
  ];
  it('start and end under each step', () => {
    expect(steps.map((_s, i) => stepTimeParts(steps, i))).toEqual([
      ['Before the timer starts'],
      ['Starts at 0:00', 'Ends at 0:30'],
      ['Starts at 0:30', 'Ends ≈ 1:15'],
      ['Starts ≈ 1:15', 'Ends ≈ 2:15'],
      ['Starts ≈ 2:15', 'Runs until you finish'],
    ]);
    const unknown = [step({ durationSec: null, advance: 'tap' }), step({ durationSec: 20 })];
    expect(stepTimeParts(unknown, 0)).toEqual(['Starts at 0:00']);
    expect(stepTimeParts(unknown, 1)).toEqual(['Starts after step 1']);
  });
  it('the total against the target finish window', () => {
    const timed = [step({ stepType: 'prep', durationSec: 120 }), step({ durationSec: 60 }), step({ durationSec: 135 })];
    expect(stepsTotalLine(timed, { min: 180, max: 210 })).toEqual({ parts: ['Steps end at 3:15', 'Target finish 3:00–3:30'], outside: false });
    expect(stepsTotalLine(timed, { min: 120, max: 150 })).toEqual({ parts: ['Steps end at 3:15', 'Target finish 2:00–2:30'], outside: true });
    expect(stepsTotalLine(timed, { min: 240, max: 270 })?.outside).toBe(true);
    expect(stepsTotalLine(timed, null)).toEqual({ parts: ['Steps end at 3:15'], outside: false });
    expect(stepsTotalLine(steps, { min: 180, max: 210 })).toEqual({ parts: ['Steps run until you finish', 'Target finish 3:00–3:30'], outside: false });
    expect(stepsTotalLine([step({ stepType: 'prep' })], { min: 180, max: 210 })).toBeNull();
    expect(stepsTotalLine([], null)).toBeNull();
  });
});

describe('what a card says', () => {
  it('instructions: pour-to with amount, pressure/flow (ramps), pump off', () => {
    expect(stepInstruction(step({ targetWaterGrams: 150 }), 100, 'g_s', 'c')).toBe('Pour to 150 g (+100)');
    expect(stepInstruction(step({ stepType: 'pressure', pressureBar: 9 }), null, 'g_s', 'c')).toBe('9 bar');
    expect(stepInstruction(step({ stepType: 'pressure', pressureBar: 9, pressureEndBar: 6 }), null, 'g_s', 'c')).toBe('9 → 6 bar');
    expect(stepInstruction(step({ stepType: 'flow', flowRate: 4, flowEndRate: 2 }), null, 'ml_s', 'c')).toBe('4 → 2 ml/s');
    expect(stepInstruction(step({ stepType: 'soak' }), null, 'g_s', 'c')).toBe('Pump off');
    expect(stepInstruction(step({ stepType: 'swirl' }), null, 'g_s', 'c')).toBeNull();
    expect(stepInstruction(step({ targetWaterGrams: 150, targetTempC: 93 }), 100, 'g_s', 'c')).toBe('Pour to 150 g (+100) at 93 °C');
    expect(stepInstruction(step({ stepType: 'bloom', targetWaterGrams: 50, targetTempC: 85 }), 50, 'g_s', 'f')).toBe('Pour to 50 g (+50) at 185 °F');
    expect(stepInstruction(step({ stepType: 'pressure', pressureBar: 9, targetTempC: 93 }), null, 'g_s', 'c')).toBe('9 bar');
  });
  it('the kettle setting and the pour style, apart from the pour temp', () => {
    expect(kettleLine(step({ stepType: 'wait', kettleSetC: 92 }), 'c')).toBe('Set kettle to 92 °C');
    expect(kettleLine(step({ stepType: 'wait', kettleSetC: 92 }), 'f')).toBe('Set kettle to 198 °F');
    expect(kettleLine(step({ targetTempC: 93 }), 'c')).toBeNull(); // a pour temp isn't a kettle setting
    expect(pourStyleLine(step({ pourStyle: 'laminar', pourRateGs: 3 }))).toBe('Laminar · ~3 g/s');
    expect(pourStyleLine(step({ pourStyle: 'high_flow' }))).toBe('High flow');
    expect(pourStyleLine(step({ pourRateGs: 4.5 }))).toBe('~4.5 g/s');
    expect(pourStyleLine(step({}))).toBeNull();
  });
  it('parses the kettle, pour style, rate and notes; pour style only on water steps, no kettle on espresso', () => {
    const drafts = [
      { ...draft({ stepType: 'bloom', targetWaterGrams: 50 }), pourStyle: 'spiral' as const, pourRate: '4', noteBefore: ' Close switch ' },
      { ...draft({ stepType: 'wait' }), kettle: '92', noteBefore: 'Open switch', noteAfter: 'Close switch', pourStyle: 'laminar' as const },
    ];
    const { steps, errors } = parseSteps(drafts, 'filter');
    expect(errors).toEqual({});
    expect(steps.map((s) => [s.kettleSetC, s.pourStyle, s.pourRateGs, s.noteBefore, s.noteAfter])).toEqual([
      [null, 'spiral', 4, 'Close switch', null],
      [92, null, null, 'Open switch', 'Close switch'], // a wait isn't poured
    ]);
    expect(parseSteps([{ ...draft({ stepType: 'wait' }), kettle: '120' }], 'filter').errors[0]).toMatch(/Set kettle to/);
    expect(parseSteps([{ ...draft({ stepType: 'pressure', pressureBar: 9 }), kettle: '93' }], 'espresso').steps[0]?.kettleSetC).toBeNull();
    // A draft keeps them as written.
    expect(stepDraft('k', { kettleSetC: 92, pourStyle: 'pulse', pourRateGs: 3.5, noteAfter: 'Close switch' })).toMatchObject({ kettle: '92', pourStyle: 'pulse', pourRate: '3.5', noteAfter: 'Close switch' });
  });
  it('STEP-TEMPS-16: a pour temp left on a step that does not pour is not saved, and cannot block saving', () => {
    const { steps, errors } = parseSteps([{ ...draft({ stepType: 'wait' }), temp: '90' }, { ...draft({ stepType: 'swirl' }), temp: 'hot' }, { ...draft({ stepType: 'other' }), temp: '91' }], 'filter');
    expect(errors).toEqual({});
    expect(steps.map((s) => s.targetTempC)).toEqual([null, null, 91]);
    expect(parseSteps([{ ...draft({ stepType: 'soak' }), temp: 'hot' }], 'espresso').errors).toEqual({});
  });
  it("STEP-TEMPS-24: an old chat's pour temp on a step that does not pour opens as its kettle setting", () => {
    const old = [stepDraft('a', { stepType: 'wait', durationSec: 20, kettleSetC: 92 }), stepDraft('b', { stepType: 'soak' })];
    const open = (steps: Parameters<typeof proposedStepDrafts>[0], espresso = false) => proposedStepDrafts(steps, old, 'c', () => 'k', espresso).drafts.map((d) => [d.temp, d.kettle]);
    expect(open([{ stepType: 'bloom', targetTempC: 85 }, { stepType: 'wait', durationSec: 20, targetTempC: 90 }])).toEqual([['85', ''], ['', '90']]);
    expect(open([{ stepType: 'wait', durationSec: 20, targetTempC: 90, kettleSetC: 91 }])).toEqual([['', '91']]);
    expect(open([{ stepType: 'wait', durationSec: 20, targetTempC: null }])).toEqual([['', '92']]); // kept from the recipe
    expect(open([{ stepType: 'prep', targetTempC: 95 }, { stepType: 'soak', targetTempC: 91 }], true)).toEqual([['', ''], ['', '']]);
  });
  it('STEP-TEMPS-1, 3: an offset is saved in its own field, and needs a water temp', () => {
    const drafts = [
      draft({ stepType: 'prep', label: 'Boil', kettleOffsetC: 1 }),
      draft({ stepType: 'bloom', targetWaterGrams: 50, tempOffsetC: -6 }),
      { ...draft({ stepType: 'wait' }), temp: '-3', kettle: '+0' },
      draft({ stepType: 'pour', targetWaterGrams: 250, targetTempC: 80, kettleSetC: 90 }),
    ];
    expect(drafts.map((d) => [d.temp, d.kettle])).toEqual([['', '+1'], ['−6', ''], ['-3', '+0'], ['80', '90']]);
    const { steps, errors } = parseSteps(drafts, 'filter', 'c', 92);
    expect(errors).toEqual({});
    expect(steps.map((s) => [s.targetTempC, s.tempOffsetC, s.kettleSetC, s.kettleOffsetC])).toEqual([[null, null, null, 1], [null, -6, null, null], [null, null, null, 0], [80, null, 90, null]]);
    const missing = "Enter the recipe's water temp first";
    expect(parseSteps(drafts, 'filter').errors).toEqual({ 0: missing, 1: missing, 2: missing });
    expect(parseSteps(drafts.slice(1, 2), 'filter', 'c', null, true).errors[0]).toMatch(/^This style has no water temp/);
    // Espresso has no kettle setting, so one left over needs nothing.
    expect(parseSteps([{ ...draft({ stepType: 'pressure', pressureBar: 9 }), kettle: '-6' }], 'espresso').errors).toEqual({});
    expect(parseSteps([{ ...draft({ stepType: 'stir' }), kettle: '*0.93' }], 'filter', 'c', 92).errors[0]).toBe('Set kettle to: Enter a number');
  });
  it('STEP-TEMPS-23: a proposed temperature keeps following when its matching step did', () => {
    const old = [
      stepDraft('a', { stepType: 'bloom', durationSec: 30, tempOffsetC: -6, kettleOffsetC: 2 }),
      stepDraft('b', { stepType: 'wait', durationSec: 20, kettleOffsetC: -4 }),
      stepDraft('c', { stepType: 'pour', durationSec: 30, targetTempC: 80 }),
    ];
    const proposed = [
      { stepType: 'bloom' as const, durationSec: 30, targetTempC: 85 },
      { stepType: 'wait' as const, durationSec: 20, targetTempC: null, kettleSetC: 88 },
      { stepType: 'pour' as const, durationSec: 30, targetTempC: 82 },
      { stepType: 'pour' as const, durationSec: 30, targetTempC: 90 },
    ];
    const open = (target: string) => proposedStepDrafts(proposed, old, 'c', () => 'k', false, target).drafts.map((d) => [d.temp, d.kettle]);
    // The bloom's kettle setting is left out, so it stays as it was.
    expect(open('90')).toEqual([['−5', '+2'], ['', '−2'], ['82', ''], ['90', '']]);
  });
  it('PREP-WEIGH-1, 2: a prep step records a weight, each once; other step types never do', () => {
    const prep = (records: 'beans_in' | 'grounds_out' | null) => draft({ stepType: 'prep', label: 'Weigh', records });
    const { steps, errors } = parseSteps([prep('beans_in'), prep(null), prep('grounds_out'), { ...draft({ stepType: 'wait' }), records: 'beans_in' }], 'filter');
    expect(errors).toEqual({});
    expect(steps.map((s) => s.records)).toEqual(['beans_in', null, 'grounds_out', null]);
    expect(parseSteps([prep('beans_in'), prep('grounds_out'), prep('beans_in')], 'filter').errors).toEqual({ 2: 'Only one step can record Beans in' });
    expect(parseSteps([prep('grounds_out'), prep('grounds_out')], 'espresso').errors).toEqual({ 1: 'Only one step can record Grounds out' });
  });
  it("PREP-WEIGH-1: a chat proposal's steps keep the recorded weight, which it never mentions", () => {
    const old = [stepDraft('a', { stepType: 'prep', label: 'Weigh', records: 'beans_in' }), stepDraft('b', { stepType: 'pour' })];
    const { drafts, kept } = proposedStepDrafts([{ stepType: 'prep', label: 'Weigh' }, { stepType: 'pour', durationSec: 20 }], old, 'c', () => 'k');
    expect(drafts.map((d) => d.records)).toEqual(['beans_in', '']);
    expect(kept).toEqual([1]);
  });
  it("a chat proposal's steps keep the kettle, pour style and notes it leaves out, from the matching step", () => {
    const ramped = [
      stepDraft('a', { stepType: 'bloom', label: 'First bloom', targetWaterGrams: 60, durationSec: 10, noteBefore: 'Close switch' }),
      stepDraft('b', { stepType: 'wait', durationSec: 20, kettleSetC: 92, noteBefore: 'Open switch', noteAfter: 'Close switch' }),
      stepDraft('c', { stepType: 'bloom', label: 'Second bloom', targetWaterGrams: 120, durationSec: 10 }),
      stepDraft('d', { stepType: 'wait', durationSec: 20, noteBefore: 'Open switch' }),
      stepDraft('e', { stepType: 'pour', targetWaterGrams: 210, durationSec: 10, pourStyle: 'laminar', pourRateGs: 3 }),
    ];
    let n = 0;
    const key = () => `k${++n}`;
    const shape = (r: { drafts: StepDraft[] }) => r.drafts.map((d) => [d.stepType, d.kettle, d.pourStyle, d.noteBefore, d.noteAfter]);
    // Numbers changed, and a kettle setting and a note written: those win (null clears).
    const tweaked = proposedStepDrafts(
      [
        { stepType: 'bloom', label: 'First bloom', durationSec: 15, targetWaterGrams: 50 },
        { stepType: 'wait', durationSec: 25, kettleSetC: 91, noteAfter: null },
        { stepType: 'bloom', label: 'Second bloom', durationSec: 10, targetWaterGrams: 110 },
        { stepType: 'wait', durationSec: 20 },
        { stepType: 'pour', durationSec: 10, targetWaterGrams: 210 },
      ],
      ramped, 'c', key,
    );
    expect(shape(tweaked)).toEqual([
      ['bloom', '', '', 'Close switch', ''],
      ['wait', '91', '', 'Open switch', ''],
      ['bloom', '', '', '', ''],
      ['wait', '', '', 'Open switch', ''],
      ['pour', '', 'laminar', '', ''],
    ]);
    expect(tweaked.kept).toEqual([1, 2, 4, 5]);
    expect(tweaked.drafts.map((d) => d.water)).toEqual(['50', '', '110', '', '210']); // the rest is the proposal's
    // A bloom and wait added up front: the old steps' values stay on their own steps, not shifted.
    const added = proposedStepDrafts(
      [
        { stepType: 'bloom', label: 'Pre-wet', durationSec: 5, targetWaterGrams: 20 },
        { stepType: 'wait', durationSec: 10 },
        { stepType: 'bloom', label: 'First bloom', durationSec: 10, targetWaterGrams: 60 },
        { stepType: 'wait', durationSec: 20 },
        { stepType: 'bloom', label: 'Second bloom', durationSec: 10, targetWaterGrams: 120 },
        { stepType: 'wait', durationSec: 20 },
        { stepType: 'pour', durationSec: 10, targetWaterGrams: 210 },
      ],
      ramped, 'c', key,
    );
    expect(shape(added)).toEqual([
      ['bloom', '', '', '', ''],
      ['wait', '', '', '', ''],
      ['bloom', '', '', 'Close switch', ''],
      ['wait', '92', '', 'Open switch', 'Close switch'],
      ['bloom', '', '', '', ''],
      ['wait', '', '', 'Open switch', ''],
      ['pour', '', 'laminar', '', ''],
    ]);
    // The second wait taken out: the first keeps the kettle, the pour keeps its style.
    const removed = proposedStepDrafts(
      [
        { stepType: 'bloom', label: 'First bloom', durationSec: 10, targetWaterGrams: 60 },
        { stepType: 'wait', durationSec: 20 },
        { stepType: 'bloom', label: 'Second bloom', durationSec: 10, targetWaterGrams: 120 },
        { stepType: 'pour', durationSec: 10, targetWaterGrams: 210 },
      ],
      ramped, 'c', key,
    );
    expect(shape(removed)).toEqual([
      ['bloom', '', '', 'Close switch', ''],
      ['wait', '92', '', 'Open switch', 'Close switch'],
      ['bloom', '', '', '', ''],
      ['pour', '', 'laminar', '', ''],
    ]);
  });
  it('a change of temperature, on a step that only sets it and on the step before', () => {
    const bloom = step({ stepType: 'bloom', targetWaterGrams: 50, targetTempC: 85 });
    const wait = (targetTempC: number | null) => step({ stepType: 'wait', targetTempC });
    const pour = step({ targetWaterGrams: 250, targetTempC: 93 });
    const set = [bloom, wait(93), pour];
    expect(nextTempChange(set, 0, 94, 'c')).toEqual({ next: '93 °C', now: '85 °C' });
    expect(nextTempChange([pour, bloom], 0, 94, 'c')).toEqual({ next: '85 °C', now: '93 °C' });
    expect(nextTempChange(set, 1, 94, 'c')).toBeNull(); // same again
    expect(nextTempChange([bloom, wait(null), pour], 0, 94, 'c')).toBeNull(); // the next step sets none
    expect(nextTempChange([bloom, wait(null), pour], 1, 94, 'c')).toEqual({ next: '93 °C', now: '85 °C' }); // carried past the wait
    expect(nextTempChange([wait(null), pour], 0, 94, 'c')).toEqual({ next: '93 °C', now: '94 °C' });
    expect(nextTempChange([wait(null), pour], 0, null, 'c')).toEqual({ next: '93 °C', now: null });
    expect(nextTempChange([step({ targetTempC: 93 }), step({ targetTempC: 92.9 })], 0, null, 'f')).toBeNull(); // both 199 °F
    expect(nextTempChange(set, 2, 94, 'c')).toBeNull(); // last step
  });
  it("notes what the machine can't do", () => {
    const basic = { preinfusion: 'none', flowControl: 'none', pressureControl: 'none' } as const;
    expect(machineNote(step({ stepType: 'pressure', pressureBar: 6 }), basic)).toBe("Your machine can't set pressure");
    expect(machineNote(step({ stepType: 'flow', flowRate: 2 }), { ...basic, flowControl: 'manual' })).toBeNull();
    expect(machineNote(step({ stepType: 'preinfusion' }), basic)).toBe('Your machine has no pre-infusion');
    expect(machineNote(step({ stepType: 'pressure', pressureBar: 6 }), null)).toBeNull();
  });
  it('titles fall back to the type name', () => {
    expect(stepTitle({ stepType: 'soak', label: null })).toBe('Soak (pump off)');
    expect(stepTitle({ stepType: 'pour', label: ' Center pour ' })).toBe('Center pour');
  });
});

describe('brewSchedule', () => {
  // Bloom waits for the kettle (tap, 45 s guide), then a timed pour, then drawdown until finish.
  const v60 = [
    step({ stepType: 'bloom', durationSec: 45, advance: 'tap', targetWaterGrams: 50 }),
    step({ stepType: 'pour', durationSec: 30, targetWaterGrams: 250 }),
    step({ stepType: 'wait', durationSec: null }),
  ];

  it('a tap step waits; past its guide it is due; later steps follow the real tap', () => {
    expect(brewSchedule(v60, 20, [])).toMatchObject({ kind: 'step', index: 0, start: 0, end: null, guideEnd: 45, due: false, from: 0, to: 45, amount: 50 });
    expect(brewSchedule(v60, 50, [])).toMatchObject({ index: 0, due: true });
    const tapped = [mark('step_end', 52, 1)];
    expect(brewSchedule(v60, 60, tapped)).toMatchObject({ index: 1, start: 52, end: 82, amount: 200, prevIndex: 0, nextIndex: 2 });
    expect(brewSchedule(v60, 90, tapped, { finishMax: 180 })).toMatchObject({ index: 2, start: 82, end: null, from: 82, to: 180 });
  });

  it('auto steps run on the clock; a timed last step ends in done', () => {
    const timed = [step({ durationSec: 30, targetWaterGrams: 100 }), step({ durationSec: 30, targetWaterGrams: 200 })];
    expect(brewSchedule(timed, 45, [])).toMatchObject({ index: 1, start: 30, end: 60 });
    expect(brewSchedule(timed, 61, [])).toEqual({ kind: 'done', prevIndex: 1, from: 60 });
    // A logged moment doesn't change the schedule.
    expect(brewSchedule([step({ advance: 'auto_log', durationSec: 30 }), step({})], 35, [mark('step_end', 40, 1)])).toMatchObject({ index: 1, start: 30 });
  });

  it('a held step stops its countdown; later steps move by the time held; Next ends it', () => {
    const timed = [step({ durationSec: 30, targetWaterGrams: 100 }), step({ durationSec: 30, targetWaterGrams: 200 })];
    // Held at 10 s: 20 s left, frozen; the progress bar stops too.
    const held = [mark('step_hold', 10, 1)];
    expect(brewSchedule(timed, 25, held)).toMatchObject({ index: 0, end: null, holding: true, held: 15, guideEnd: 45, from: 15, to: 45 });
    expect(brewSchedule(timed, 40, held)).toMatchObject({ index: 0, holding: true, held: 30, guideEnd: 60 });
    // Resumed at 22 s: the step ends 12 s late, and so does the next.
    const resumed = [...held, mark('step_resume', 22, 1)];
    expect(brewSchedule(timed, 35, resumed)).toMatchObject({ index: 0, end: 42, held: 12, holding: false, from: 12, to: 42 });
    expect(brewSchedule(timed, 50, resumed)).toMatchObject({ index: 1, start: 42, end: 72, held: 0 });
    // Held twice.
    const twice = [...resumed, mark('step_hold', 30, 1), mark('step_resume', 35, 1)];
    expect(brewSchedule(timed, 40, twice)).toMatchObject({ index: 0, end: 47, held: 17 });
    // Next while held ends the step then.
    const next = [...held, mark('step_end', 18, 1)];
    expect(brewSchedule(timed, 20, next)).toMatchObject({ index: 1, start: 18, end: 48 });
    expect(brewSchedule(timed, 17, next)).toMatchObject({ index: 0, held: 8, end: 18 });
    // An auto_log step logged before the hold stays held.
    const logged = [step({ advance: 'auto_log', durationSec: 30 }), step({})];
    expect(brewSchedule(logged, 20, [mark('step_end', 5, 1), mark('step_hold', 10, 1)])).toMatchObject({ index: 0, holding: true });
    // A hold after the step ended changes nothing.
    expect(brewSchedule(timed, 40, [mark('step_hold', 31, 1)])).toMatchObject({ index: 1, start: 30, end: 60 });
  });

  it('an instant step shows briefly without delaying the next', () => {
    const steps = [step({ durationSec: 10 }), step({ stepType: 'swirl', durationSec: 0 }), step({ durationSec: 20 })];
    expect(brewSchedule(steps, 11, [])).toMatchObject({ index: 1, from: 10, to: 12 });
    expect(brewSchedule(steps, 12.5, [])).toMatchObject({ index: 2, start: 10, end: 30 });
  });

  it('espresso: first-drop step ends at the tap (or right away if it already happened)', () => {
    const profile = [
      step({ stepType: 'pressure', pressureBar: 9, advance: 'first_drop', durationSec: null }),
      step({ stepType: 'soak', durationSec: 10 }),
      step({ stepType: 'flow', flowRate: 4, flowEndRate: 2, durationSec: null }),
    ];
    expect(brewSchedule(profile, 5, [], { firstDropMax: 9 })).toMatchObject({ index: 0, end: null, to: 9 });
    expect(brewSchedule(profile, 10, [mark('first_drop', 7.4)])).toMatchObject({ index: 1, start: 7.4, end: 17.4 });
    expect(brewSchedule(profile, 20, [mark('first_drop', 7.4)])).toMatchObject({ index: 2, start: 17.4, end: null });
    // Timed pre-infusion first; the drop came during it, so the first-drop step ends as soon as it starts.
    const timed = [step({ stepType: 'preinfusion', durationSec: 8 }), step({ stepType: 'pressure', pressureBar: 9, advance: 'first_drop' }), step({ stepType: 'soak', durationSec: 5 })];
    expect(brewSchedule(timed, 9, [mark('first_drop', 6)])).toMatchObject({ index: 2, start: 8 });
  });

  it('idle without steps', () => {
    expect(brewSchedule([], 10, [])).toEqual({ kind: 'idle' });
  });
});

describe('editing the list', () => {
  it('moves without re-timing; no-ops out of range', () => {
    expect(moveStep(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    const list = ['a', 'b'];
    expect(moveStep(list, 0, 5)).toBe(list);
  });
  it('inserts a 10 s pour to the running total, or a soak for espresso', () => {
    const drafts = [draft({ stepType: 'bloom', targetWaterGrams: 50 }), draft({ stepType: 'stir' }), draft({ stepType: 'pour', targetWaterGrams: 250 })];
    const { steps, index } = insertStepAfter(drafts, 1, 'new', 'filter');
    expect(index).toBe(2);
    expect(steps[2]).toMatchObject({ key: 'new', stepType: 'pour', duration: '0:10', water: '50' });
    expect(insertStepAfter(drafts, -1, 'first', 'espresso').steps[0]).toMatchObject({ stepType: 'soak', duration: '0:10' });
    expect(insertStepAfter(drafts, 9, 'x', 'filter').index).toBe(-1);
  });
});

describe('pourAmounts and warnings', () => {
  it('per-step amount = difference from the previous water step', () => {
    expect(pourAmounts([{ targetWaterGrams: 50 }, { targetWaterGrams: null }, { targetWaterGrams: 250 }])).toEqual([50, null, 200]);
  });
  it('warns when steps and recipe disagree', () => {
    const steps = [step({ durationSec: 60, targetWaterGrams: 240 }), step({ durationSec: 120 })];
    expect(recipeWarnings({ waterGrams: 250, finishMaxSec: 150, steps })).toEqual([
      'The steps pour to 240 g, but the recipe\'s water is 250 g.',
      'The target finish window ends (2:30) before the steps do (3:00).',
    ]);
    expect(recipeWarnings({ waterGrams: 240, finishMaxSec: 200, steps })).toEqual([]);
    // Prep time isn't brew time.
    expect(recipeWarnings({ waterGrams: 240, finishMaxSec: 200, steps: [step({ stepType: 'prep', durationSec: 120 }), ...steps] })).toEqual([]);
    // Espresso (no water): only the shot time against the steps.
    const shot = [step({ stepType: 'preinfusion', durationSec: 8 }), step({ stepType: 'pressure', durationSec: 22, pressureBar: 9 })];
    expect(recipeWarnings({ waterGrams: null, finishMaxSec: 20, steps: shot })).toEqual(['The target finish window ends (0:20) before the steps do (0:30).']);
    expect(recipeWarnings({ waterGrams: null, finishMaxSec: 32, steps: shot })).toEqual([]);
  });
});

describe('finish window', () => {
  it('one end alone gets the other ±15 s (same as the API)', () => {
    expect(parseFinishWindow('2:45', '')).toEqual({ ok: true, value: { min: 165, max: 180 } });
    expect(parseFinishWindow('', '3:15')).toEqual({ ok: true, value: { min: 180, max: 195 } });
    expect(parseFinishWindow('', '0:10')).toEqual({ ok: true, value: { min: 0, max: 10 } });
    expect(parseFinishWindow('', '')).toEqual({ ok: true, value: null });
    expect(parseFinishWindow('3:20', '3:00')).toMatchObject({ ok: false, error: '"From" is after "to"' });
    expect(parseFinishWindow('x', '')).toMatchObject({ ok: false });
    expect(parseFinishWindow('0:06', '', 3)).toEqual({ ok: true, value: { min: 6, max: 9 } });
  });
  it('espresso gets a closer default spread', () => {
    expect(finishSpread('espresso')).toBe(3);
    expect(finishSpread('filter')).toBe(15);
    expect(finishSpread(null)).toBe(15);
  });
  it('formats and reports timer status', () => {
    expect(formatFinishWindow(165, 195)).toBe('2:45–3:15');
    expect(formatFinishWindow(180, 180)).toBe('3:00');
    expect(formatFinishWindow(null, null)).toBeNull();
    expect(finishStatus(165, 195, 125.2)).toBe('Target 2:45–3:15 · in 0:40');
    expect(finishStatus(165, 195, 170)).toBe('Target 2:45–3:15 · in the window');
    expect(finishStatus(165, 195, 207.5)).toBe('Target 2:45–3:15 · 0:12 over');
    expect(finishStatus(null, null, 10)).toBeNull();
  });
});
