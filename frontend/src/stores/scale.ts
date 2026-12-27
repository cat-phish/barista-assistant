// The Bluetooth scale (docs/specs/features/F-BT-SCALE.md): its switch, saved
// on this device only, and its connection, kept while moving between pages.
// Not lib/scale.ts, which is about batch size.
import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { isUltra, KEEP_AWAKE, readWeightPacket, type ScaleReading, TARE } from '../lib/btScale/bookoo';
import { bluetoothSupported, chooseScale, openScale, type ScaleDevice, type ScaleLink, UnsupportedScaleError } from '../lib/btScale/connection';

const SWITCH_KEY = 'barista.btScale';
const RETRY_MS = [1000, 2000, 5000]; // after a drop; then RETRY_LATER_MS each time
const RETRY_LATER_MS = 10_000;
const KEEP_AWAKE_MS = 60_000;
const TARE_MS = 2000; // how long the scale gets to reach zero
const ZERO_G = 0.5; // this close to zero counts as zero

function savedSwitch(): boolean {
  try {
    return localStorage.getItem(SWITCH_KEY) === 'on';
  } catch {
    return false;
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
  const switchedOn = ref(savedSwitch());
  const enabled = computed(() => supported && switchedOn.value);
  const status = ref<'disconnected' | 'connecting' | 'connected' | 'reconnecting'>('disconnected');
  const untested = ref(false); // a scale nobody has tried with the app yet
  const reading = shallowRef<ScaleReading | null>(null); // null whenever it isn't live
  const error = ref('');
  const taring = ref(false);
  let choosing = false; // the browser's device chooser is open
  let link: ScaleLink | null = null; // set while connected
  let zeroed: (() => void) | null = null; // a tare waiting for zero
  let session: AbortController | null = null; // the connection, or the try at one
  let latest: ScaleReading | null = null; // the packet to draw in the next frame

  function disconnect(): void {
    session?.abort();
    session = null;
    link = null;
    status.value = 'disconnected';
    latest = null;
    reading.value = null;
    error.value = '';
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
    try {
      localStorage.setItem(SWITCH_KEY, on ? 'on' : 'off');
    } catch {
      // Without storage it lasts until the app is closed.
    }
    if (!on) disconnect();
  }

  // Many packets can arrive between two frames; only the latest is drawn.
  function onBytes(bytes: Uint8Array): void {
    const packet = readWeightPacket(bytes);
    if (!packet) return;
    if (!latest) {
      requestAnimationFrame(() => {
        if (latest) reading.value = latest;
        latest = null;
      });
    }
    latest = packet;
    if (Math.abs(packet.weightG) <= ZERO_G) zeroed?.();
  }

  async function open(device: ScaleDevice, signal: AbortSignal): Promise<void> {
    const opened = await openScale(device, { bytes: onBytes, drop: () => void reconnect(device) }, signal);
    if (signal.aborted) return;
    link = opened;
    untested.value = !isUltra(device.name);
    status.value = 'connected';
    if (untested.value) return; // the Mini's keep-awake hasn't been tried
    const timer = setInterval(() => void opened.write(KEEP_AWAKE).catch(() => undefined), KEEP_AWAKE_MS);
    signal.addEventListener('abort', () => clearInterval(timer), { once: true });
  }

  async function reconnect(device: ScaleDevice): Promise<void> {
    for (let tries = 0; ; tries++) {
      const signal = begin('reconnecting');
      await pause(RETRY_MS[tries] ?? RETRY_LATER_MS);
      if (tries >= RETRY_MS.length) await onScreen(signal);
      if (signal.aborted) return;
      try {
        return await open(device, signal);
      } catch {
        if (signal.aborted) return;
      }
    }
  }

  // Whether the scale got to zero. It doesn't answer commands, so the weight tells.
  async function tare(): Promise<boolean> {
    if (!link || !session || taring.value) return false;
    const { signal } = session;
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
    if (!tared && !signal.aborted) error.value = 'The scale didn’t tare. It can’t while its automatic mode is running or done.';
    return tared;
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
      signal = begin('connecting');
      await open(device, signal);
    } catch (err) {
      if (!enabled.value || signal?.aborted) return;
      if (signal) disconnect();
      error.value =
        err instanceof UnsupportedScaleError
          ? 'That device isn’t a supported scale.'
          : 'Couldn’t connect to the scale. Close the Bookoo app if it’s open: the scale takes one connection at a time.';
    }
  }

  return { supported, enabled, status, untested, reading, error, taring, setSwitch, connect, tare };
});
