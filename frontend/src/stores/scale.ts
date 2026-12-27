// The Bluetooth scale (docs/specs/features/F-BT-SCALE.md): its switch, saved
// on this device only, and its connection, kept while moving between pages.
// Not lib/scale.ts, which is about batch size.
import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { isUltra, readWeightPacket, type ScaleReading } from '../lib/btScale/bookoo';
import { bluetoothSupported, chooseScale, openScale, UnsupportedScaleError } from '../lib/btScale/connection';

const SWITCH_KEY = 'barista.btScale';

function savedSwitch(): boolean {
  try {
    return localStorage.getItem(SWITCH_KEY) === 'on';
  } catch {
    return false;
  }
}

export const useScaleStore = defineStore('btScale', () => {
  const supported = bluetoothSupported();
  const switchedOn = ref(savedSwitch());
  const enabled = computed(() => supported && switchedOn.value);
  const status = ref<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const untested = ref(false); // a scale nobody has tried with the app yet
  const reading = shallowRef<ScaleReading | null>(null); // null whenever it isn't live
  const error = ref('');
  let session: AbortController | null = null; // the connection, or the try at one
  let latest: ScaleReading | null = null; // the packet to draw in the next frame

  function disconnect(): void {
    session?.abort();
    session = null;
    status.value = 'disconnected';
    latest = null;
    reading.value = null;
  }

  function setSwitch(on: boolean): void {
    switchedOn.value = on;
    try {
      localStorage.setItem(SWITCH_KEY, on ? 'on' : 'off');
    } catch {
      // Without storage it lasts until the app is closed.
    }
    if (!on) {
      disconnect();
      error.value = '';
    }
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
  }

  async function connect(): Promise<void> {
    if (!enabled.value || status.value !== 'disconnected') return;
    const mine = new AbortController();
    session = mine;
    status.value = 'connecting';
    try {
      const device = await chooseScale();
      if (mine.signal.aborted) return;
      if (!device) return disconnect();
      error.value = '';
      await openScale(device, { bytes: onBytes, drop: disconnect }, mine.signal);
      if (mine.signal.aborted) return;
      untested.value = !isUltra(device.name);
      status.value = 'connected';
    } catch (err) {
      if (mine.signal.aborted) return;
      disconnect();
      error.value =
        err instanceof UnsupportedScaleError
          ? 'That device isn’t a supported scale.'
          : 'Couldn’t connect to the scale. Close the Bookoo app if it’s open: the scale takes one connection at a time.';
    }
  }

  return { supported, enabled, status, untested, reading, error, setSwitch, connect };
});
