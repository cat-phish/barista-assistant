// The Bluetooth scale (docs/specs/features/F-BT-SCALE.md): its settings, saved
// on this device only, and its connection, kept while moving between pages.
// Not lib/scale.ts, which is about batch size.
import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { isUltra, KEEP_AWAKE, RESET_TIMER, readWeightPacket, type ScaleReading, START_TIMER, STOP_TIMER, TARE } from '../lib/btScale/bookoo';
import { bluetoothSupported, chooseScale, openScale, type ScaleDevice, type ScaleLink, SilentScaleError, UnsupportedScaleError, within } from '../lib/btScale/connection';
import { flowAverage, liftWatch, type RoundTo, roundWeight, steadyPeak, steadyWindow, toleranceG, ZERO_G } from '../lib/btScale/steady';

const SWITCH_KEY = 'barista.btScale';
const COLOUR_KEY = 'barista.btScaleColour';
const FIRST_POUR_KEY = 'barista.btScaleFirstPour';
const RETRY_MS = [1000, 2000, 5000]; // after a drop; then RETRY_LATER_MS each time
const RETRY_LATER_MS = 10_000;
const TRY_MS = 15_000; // how long one try to connect gets
const SILENT_RETRY_MS = 1000; // after a connection without packets: the scale is there, so soon
const SILENT_TRIES = 10; // for Connect: on a phone where 4 in 5 were silent, about 9 in 10 get through
const OVERDUE_MS = 8000; // after a drop: from here it's waiting for the scale, not reconnecting
const KEEP_AWAKE_MS = 60_000;
const TARE_MS = 2000; // how long the scale gets to reach zero
const QUIET_MS = 1000; // a scale sends about 10 packets a second: after this its last one is old
const TIMER_MS = 2000; // how long the scale's own timer gets to start moving

function savedSetting(key: string, fallback: boolean): boolean {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? fallback : saved === 'on';
  } catch {
    return fallback;
  }
}
function saveSetting(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? 'on' : 'off');
  } catch {
    // Without storage it lasts until the app is closed.
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Resolves once the app is on screen; never if the signal is aborted first.
function onScreen(signal: AbortSignal): Promise<void> {
  if (document.visibilityState === 'visible') return Promise.resolve();
  return new Promise((resolve) => document.addEventListener('visibilitychange', () => resolve(), { once: true, signal }));
}

export const useScaleStore = defineStore('btScale', () => {
  const supported = bluetoothSupported();
  const switchedOn = ref(savedSetting(SWITCH_KEY, false));
  const enabled = computed(() => supported && switchedOn.value);
  const colour = ref(savedSetting(COLOUR_KEY, true)); // on the timer: the weight near and over its target, and the pour rate
  const firstPour = ref(savedSetting(FIRST_POUR_KEY, false)); // the start trigger of brewers and recipes without their own
  const status = ref<'disconnected' | 'connecting' | 'connected' | 'reconnecting'>('disconnected');
  const missing = ref(false); // off when the brew clock started, and not back since
  // While reconnecting too, so what shows with a scale stays and nothing moves.
  const attached = computed(() => status.value === 'connected' || (status.value === 'reconnecting' && !missing.value));
  const dropIsOld = ref(false); // the last drop was over 8 seconds ago
  const overdue = computed(() => status.value === 'reconnecting' && dropIsOld.value);
  const untested = ref(false); // a scale nobody has tried with the app yet
  const reading = shallowRef<ScaleReading | null>(null); // null whenever it isn't live
  const pourRate = ref<number | null>(null); // g/s over the last second, drawn with the reading
  const error = ref('');
  const taring = ref(false);
  const timerStuck = ref(false); // its own timer didn't start: the scale is in another mode
  const tareFailed = ref(false); // the last tare on this timer page didn't get to zero
  const waiting = ref(false); // tared by tareAndWait: the next reading that meets its trigger starts the clock
  let choosing = false; // the browser's device chooser is open
  let link: ScaleLink | null = null; // set while connected
  let zeroed: (() => void) | null = null; // a tare waiting for zero
  let session: AbortController | null = null; // the connection, or the try at one
  const timerRun = shallowRef<{ moved: boolean } | null>(null); // the brew clock's run, timed on the scale too
  // To check that the scale is on: only worth the space during a brew.
  const advise = computed(() => overdue.value && timerRun.value !== null);
  let dropTimer: ReturnType<typeof setTimeout> | undefined;
  let timerMs = Number.POSITIVE_INFINITY; // the scale's timer in the last packet
  let latest: ScaleReading | null = null; // the packet to draw in the next frame
  let zeroSeen = false; // at zero on the timer page before the clock, or tared while it ran
  let trigger: { meets: (weightG: number) => boolean; start: () => void } | null = null; // set while taring for it too
  const recent = steadyWindow();
  const flow = flowAverage();
  let finalRoundTo: RoundTo = 0.1; // of the brew on the clock
  let peak = steadyPeak(toleranceG(finalRoundTo)); // the highest steady weight while the clock runs
  const lift = liftWatch();
  const lifted = ref(false); // the brewer is off the scale while the clock runs

  function endWait(): void {
    trigger = null;
    waiting.value = false;
  }

  function disconnect(): void {
    session?.abort();
    session = null;
    link = null;
    status.value = 'disconnected';
    latest = null;
    recent.clear();
    flow.clear();
    peak.gap();
    lift.gap(timerRun.value !== null);
    lifted.value = false;
    reading.value = null;
    pourRate.value = null;
    error.value = '';
    timerMs = Number.POSITIVE_INFINITY;
    timerStuck.value = false;
    endWait();
  }

  // Ends the connection or try before it, so there's never more than one.
  function begin(next: 'connecting' | 'reconnecting'): AbortSignal {
    disconnect();
    session = new AbortController();
    status.value = next;
    return session.signal;
  }

  function setSwitch(on: boolean): void {
    switchedOn.value = on;
    saveSetting(SWITCH_KEY, on);
    if (!on) disconnect();
  }
  function setColour(on: boolean): void {
    colour.value = on;
    saveSetting(COLOUR_KEY, on);
  }
  function setFirstPour(on: boolean): void {
    firstPour.value = on;
    saveSetting(FIRST_POUR_KEY, on);
  }

  // Many packets can arrive between two frames; only the latest is drawn.
  function onBytes(bytes: Uint8Array): void {
    const packet = readWeightPacket(bytes);
    if (!packet) return;
    if (!latest) {
      requestAnimationFrame(() => {
        if (latest) {
          reading.value = latest;
          pourRate.value = flow.average();
        }
        latest = null;
      });
    }
    latest = packet;
    recent.add(packet.weightG, performance.now());
    flow.add(packet.flowGs, performance.now());
    const atZero = Math.abs(packet.weightG) <= ZERO_G;
    if (atZero) zeroed?.();
    if (waiting.value && trigger?.meets(packet.weightG)) {
      const { start } = trigger;
      endWait();
      start();
    }
    lifted.value = lift.add(packet.weightG, performance.now(), timerRun.value !== null);
    if (timerRun.value) peak.add(packet.weightG, performance.now());
    else if (atZero) zeroSeen = true;
    if (packet.timerMs > timerMs) {
      if (timerRun.value) timerRun.value.moved = true;
      timerStuck.value = false;
    }
    timerMs = packet.timerMs;
  }

  async function open(device: ScaleDevice, signal: AbortSignal): Promise<void> {
    // The callers end a failed try: that disconnects it, or the scale would
    // stay taken and out of the chooser.
    const opening = openScale(device, { bytes: onBytes, drop: () => void reconnect(device) }, signal);
    const opened = await within(TRY_MS, opening, new Error('The scale took too long to answer'));
    if (signal.aborted) return;
    link = opened;
    untested.value = !isUltra(device.name);
    status.value = 'connected';
    missing.value = false;
    if (untested.value) return; // the Mini's keep-awake hasn't been tried
    const timer = setInterval(() => void opened.write(KEEP_AWAKE).catch(() => undefined), KEEP_AWAKE_MS);
    signal.addEventListener('abort', () => clearInterval(timer), { once: true });
  }

  async function reconnect(device: ScaleDevice): Promise<void> {
    let silent = false;
    dropIsOld.value = false;
    clearTimeout(dropTimer);
    dropTimer = setTimeout(() => (dropIsOld.value = true), OVERDUE_MS);
    for (let tries = 0; ; tries++) {
      const signal = begin('reconnecting');
      await pause(silent ? SILENT_RETRY_MS : (RETRY_MS[tries] ?? RETRY_LATER_MS));
      if (tries >= RETRY_MS.length) await onScreen(signal);
      if (signal.aborted) return;
      try {
        return await open(device, signal);
      } catch (err) {
        if (signal.aborted) return;
        silent = err instanceof SilentScaleError;
      }
    }
  }

  // Whether the scale got to zero. It doesn't answer commands, so the weight tells.
  async function tare(): Promise<boolean> {
    if (!link || !session || taring.value) return false;
    const { signal } = session;
    endWait();
    taring.value = true;
    error.value = '';
    link.write(TARE).catch(() => undefined); // a refused one shows as a weight that stays
    const tared = await new Promise<boolean>((resolve) => {
      zeroed = () => resolve(true);
      setTimeout(resolve, TARE_MS, false);
      signal.addEventListener('abort', () => resolve(false), { once: true });
    });
    zeroed = null;
    taring.value = false;
    if (tared) {
      zeroSeen = true;
      recent.clear();
      flow.clear();
      peak.restart();
      lift.restart();
      lifted.value = false;
      tareFailed.value = false;
    }
    if (!tared && !signal.aborted) {
      tareFailed.value = true;
      error.value = 'The scale didn’t tare. It can’t while its automatic mode is running or done.';
    }
    return tared;
  }

  // The weight to fill in a box with, not rounded yet: null while it isn't
  // steady enough for that rounding (SCALE-WEIGH-1, 2). Counts every packet;
  // watch `reading` to know when to ask again.
  function steady(roundTo: RoundTo): number | null {
    if (taring.value || performance.now() - recent.lastMs() > QUIET_MS) return null;
    return recent.steady(toleranceG(roundTo));
  }

  // The timer's main button (F-SCALE-START): once tared, the first reading that
  // meets the trigger calls start. Another tare, the clock starting, leaving the
  // timer and a lost connection all end it, while taring too.
  async function tareAndWait(meets: (weightG: number) => boolean, start: () => void): Promise<void> {
    if (taring.value) return;
    const going = tare();
    const mine = { meets, start };
    trigger = mine;
    const tared = await going;
    if (trigger !== mine) return;
    if (tared) waiting.value = true;
    else endWait();
  }

  // The timer page opened: only a zero from here on counts (BT-SCALE-27).
  function openTimer(): void {
    zeroSeen = false;
    tareFailed.value = false;
  }
  // The scale's own timer, run beside the brew clock. A refused command is left
  // at that: the clock that counts is the app's. roundTo: of the final weight.
  async function startTimer(roundTo: RoundTo = 0.1): Promise<void> {
    const run = { moved: false };
    timerRun.value = run;
    missing.value = status.value !== 'connected';
    endWait();
    finalRoundTo = roundTo;
    peak = steadyPeak(toleranceG(roundTo));
    timerStuck.value = false;
    if (!link || !session) return;
    const { signal } = session;
    // Stop first: the Mini ignores a reset while its timer runs.
    const sent = [STOP_TIMER, RESET_TIMER, START_TIMER].map((command) => link?.write(command).catch(() => undefined));
    await Promise.all(sent);
    run.moved = false; // it may have been running before the stop
    await pause(TIMER_MS);
    if (timerRun.value === run && !signal.aborted) timerStuck.value = !run.moved;
  }
  // Once per run, though both Finish & Save and leaving the timer call it.
  // Gives the brew's final weight, rounded (BT-SCALE-24, 27), or null without one.
  function stopTimer(): number | null {
    endWait();
    if (!timerRun.value) return null;
    timerRun.value = null;
    timerStuck.value = false;
    lifted.value = false;
    link?.write(STOP_TIMER).catch(() => undefined);
    return zeroSeen && peak.highest() > ZERO_G ? roundWeight(peak.highest(), finalRoundTo) : null;
  }

  // While reconnecting too, for another scale; closing the chooser then
  // changes nothing, so the tries go on until one is picked.
  async function connect(): Promise<void> {
    if (!enabled.value || choosing || status.value === 'connecting' || status.value === 'connected') return;
    let signal: AbortSignal | undefined;
    try {
      choosing = true;
      const device = await chooseScale().finally(() => (choosing = false));
      if (!device || !enabled.value) return;
      for (let tries = 1; ; tries++) {
        signal = begin('connecting');
        if (tries > 1) await pause(SILENT_RETRY_MS);
        if (signal.aborted) return;
        try {
          return await open(device, signal);
        } catch (err) {
          if (!(err instanceof SilentScaleError) || signal.aborted || tries === SILENT_TRIES) throw err;
        }
      }
    } catch (err) {
      if (!enabled.value || signal?.aborted) return;
      if (signal) disconnect();
      error.value =
        err instanceof UnsupportedScaleError
          ? 'That device isn’t a supported scale.'
          : 'Couldn’t connect to the scale. Close the Bookoo app if it’s open: the scale takes one connection at a time.';
    }
  }

  return { supported, enabled, colour, firstPour, status, attached, overdue, advise, untested, reading, pourRate, error, taring, timerStuck, tareFailed, waiting, lifted, setSwitch, setColour, setFirstPour, connect, tare, steady, tareAndWait, openTimer, startTimer, stopTimer };
});
