// The Bluetooth connection to a scale: the only file that calls Web Bluetooth
// (docs/specs/features/F-BT-SCALE.md).
import { BOOKOO_COMMAND, BOOKOO_NAME, BOOKOO_SERVICE, BOOKOO_WEIGHT } from './bookoo';

// The parts of Web Bluetooth used here; TypeScript's DOM types leave it out.
interface GattCharacteristic extends EventTarget {
  readonly value?: DataView;
  readonly properties: { readonly write: boolean };
  startNotifications(): Promise<unknown>;
  writeValueWithResponse(bytes: Uint8Array): Promise<void>;
  writeValueWithoutResponse(bytes: Uint8Array): Promise<void>;
}
interface GattServer {
  getPrimaryService(uuid: number): Promise<{ getCharacteristic(uuid: number): Promise<GattCharacteristic> }>;
}
export interface ScaleDevice extends EventTarget {
  readonly name?: string;
  readonly gatt: { connect(): Promise<GattServer>; disconnect(): void };
}
interface WebBluetooth {
  requestDevice(options: { filters: ({ services: number[] } | { namePrefix: string })[]; optionalServices: number[] }): Promise<ScaleDevice>;
}
declare global {
  interface Navigator {
    readonly bluetooth?: WebBluetooth;
  }
}

export class UnsupportedScaleError extends Error {}
// Connected, but the browser passes no packets on; a new connection may work.
export class SilentScaleError extends Error {}

const START_MS = 2000; // a start that works answers in well under a second

// The work, or the error if it takes longer: Chrome on Android has no time
// limits of its own. The work itself carries on until it's disconnected.
export function within<T>(ms: number, work: Promise<T>, error: Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(error), ms)));
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const isNotFound = (err: unknown) => err instanceof Error && err.name === 'NotFoundError';

export const bluetoothSupported = (): boolean => navigator.bluetooth !== undefined;

// The browser's device chooser (only from a tap); null when it's closed
// without a pick. By name too: the scale may not advertise its service.
export async function chooseScale(): Promise<ScaleDevice | null> {
  try {
    return await navigator.bluetooth!.requestDevice({
      filters: [{ services: [BOOKOO_SERVICE] }, { namePrefix: BOOKOO_NAME }],
      optionalServices: [BOOKOO_SERVICE],
    });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

async function characteristics(device: ScaleDevice, signal: AbortSignal): Promise<[weight: GattCharacteristic, command: GattCharacteristic]> {
  const server = await device.gatt.connect();
  if (signal.aborted) {
    // Chrome ignores a disconnect() while connecting, so this one is still
    // open. Unless a newer try has the device: then the connection is its.
    if (newest.get(device) === signal) device.gatt.disconnect();
    throw signal.reason;
  }
  try {
    const service = await server.getPrimaryService(BOOKOO_SERVICE);
    return [await service.getCharacteristic(BOOKOO_WEIGHT), await service.getCharacteristic(BOOKOO_COMMAND)];
  } catch (err) {
    throw isNotFound(err) ? new UnsupportedScaleError() : err;
  }
}

export interface ScaleLink {
  write(bytes: Uint8Array): Promise<void>;
}

// The latest openScale() for each device, by its signal.
const newest = new WeakMap<ScaleDevice, AbortSignal>();

// Connects and starts the weight packets. Aborting the signal disconnects, or
// gives up on a connection still being made; after a failure or a drop it
// also stops the listening.
export async function openScale(device: ScaleDevice, on: { bytes: (bytes: Uint8Array) => void; drop: () => void }, signal: AbortSignal): Promise<ScaleLink> {
  newest.set(device, signal);
  signal.addEventListener('abort', () => device.gatt.disconnect(), { once: true });
  const [weight, command] = await characteristics(device, signal);
  weight.addEventListener(
    'characteristicvaluechanged',
    () => {
      const { value } = weight;
      if (value) on.bytes(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    },
    { signal },
  );
  await within(START_MS, weight.startNotifications(), new SilentScaleError());
  device.addEventListener('gattserverdisconnected', on.drop, { signal });

  // One write at a time: Chrome refuses one while another is running.
  let last: Promise<unknown> = Promise.resolve();
  return {
    write(bytes) {
      const next = last.then(() => (command.properties.write ? command.writeValueWithResponse(bytes) : command.writeValueWithoutResponse(bytes)));
      last = next.catch(() => undefined);
      return next;
    },
  };
}
