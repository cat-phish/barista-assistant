// A stand-in for the browser's Bluetooth and a Bookoo scale, for tests.
import { vi } from 'vitest';

export const hex = (text: string) => new Uint8Array(text.split(' ').map((b) => Number.parseInt(b, 16)));
// The spec's example packets (docs/specs/features/F-BT-SCALE.md, "Examples").
export const POURING = '03 0B 01 46 2C 01 2B 00 3B 88 2B 01 AE 55 00 64 01 01 00 4F'; // 152.4 g
export const DRIPPER_OFF = '03 0B 00 00 00 01 2D 00 7A 12 2B 00 00 55 00 64 01 01 00 56'; // −312.5 g

// A packet at that weight, with the scale's own timer at that time and that flow.
export function weighing(grams: number, timerMs = 83_500, flowGs = 4.3): string {
  const hundredths = Math.round(Math.abs(grams) * 100);
  const bytes = hex(POURING);
  bytes.set([timerMs >> 16, (timerMs >> 8) & 0xff, timerMs & 0xff], 2);
  bytes.set([grams < 0 ? 0x2d : 0x2b, hundredths >> 16, (hundredths >> 8) & 0xff, hundredths & 0xff], 6);
  const flow = Math.round(Math.abs(flowGs) * 100);
  bytes.set([flowGs < 0 ? 0x2d : 0x2b, flow >> 8, flow & 0xff], 10);
  bytes[19] = bytes.slice(0, 19).reduce((sum, byte) => sum ^ byte, 0);
  return [...bytes].map((byte) => byte.toString(16)).join(' ');
}

const named = (name: string) => Object.assign(new Error(name), { name });

const characteristic = () =>
  Object.assign(new EventTarget(), {
    value: undefined as DataView | undefined,
    properties: { write: true },
    startNotifications: vi.fn(async () => undefined),
    writeValueWithResponse: vi.fn(async (_bytes: Uint8Array) => undefined),
    writeValueWithoutResponse: vi.fn(async (_bytes: Uint8Array) => undefined),
  });

export function fakeScale(name: string | undefined = 'BOOKOO_SC U 1', { service = true } = {}) {
  const weight = characteristic();
  const command = characteristic();
  const server = {
    getPrimaryService: vi.fn(async () => {
      if (!service) throw named('NotFoundError');
      return { getCharacteristic: async (uuid: number) => (uuid === 0xff11 ? weight : command) };
    }),
  };
  const gatt = { connect: vi.fn(async () => server), disconnect: vi.fn() };
  const device = Object.assign(new EventTarget(), { name, gatt });
  return {
    device,
    gatt,
    weight,
    command,
    send(packet: string): void {
      weight.value = new DataView(hex(packet).buffer);
      weight.dispatchEvent(new Event('characteristicvaluechanged'));
    },
    drop: () => device.dispatchEvent(new Event('gattserverdisconnected')),
  };
}

// The chooser answers with the scale, or as if it was closed without a pick.
export const fakeBluetooth = (scale: ReturnType<typeof fakeScale> | null) => ({
  requestDevice: vi.fn(async () => {
    if (!scale) throw named('NotFoundError');
    return scale.device;
  }),
});
