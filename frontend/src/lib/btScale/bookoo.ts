// The Bookoo scale adapter (docs/specs/features/F-BT-SCALE.md): plain
// functions over bytes with no browser calls, so other apps can reuse them.
// Written from the published protocol, https://github.com/BooKooCode/OpenSource (MIT).

export const BOOKOO_NAME = 'BOOKOO_SC';
export const BOOKOO_SERVICE = 0x0ffe;
export const BOOKOO_WEIGHT = 0xff11; // notifies with weight packets
export const BOOKOO_COMMAND = 0xff12; // takes commands

export const TARE = new Uint8Array([0x03, 0x0a, 0x01, 0x00, 0x00, 0x08]);
export const START_TIMER = new Uint8Array([0x03, 0x0a, 0x04, 0x00, 0x00, 0x0d]);
export const STOP_TIMER = new Uint8Array([0x03, 0x0a, 0x05, 0x00, 0x00, 0x0c]);
export const RESET_TIMER = new Uint8Array([0x03, 0x0a, 0x06, 0x00, 0x00, 0x0f]);
export const KEEP_AWAKE = new Uint8Array([0x03, 0x0a, 0x25, 0x00, 0x00, 0x2c]); // the Ultra, from firmware 4.0.1

export interface ScaleReading {
  timerMs: number; // the scale's own timer
  weightG: number;
  flowGs: number;
  batteryPct: number;
}

const MINUS = 0x2d;
const signed = (sign: number, hundredths: number) => (sign === MINUS ? -hundredths : hundredths) / 100;

// A weight packet, or null for anything else (BT-SCALE-13). The weight is in
// grams whatever unit the scale displays, so byte 5 is ignored (BT-SCALE-14).
export function readWeightPacket(b: Uint8Array): ScaleReading | null {
  if (b.length !== 20 || b[0] !== 0x03 || b[1] !== 0x0b) return null;
  if (b.reduce((sum, byte) => sum ^ byte, 0) !== 0) return null; // the checksum cancels out the rest
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const uint24 = (at: number) => (view.getUint8(at) << 16) | view.getUint16(at + 1);
  return {
    timerMs: uint24(2),
    weightG: signed(view.getUint8(6), uint24(7)),
    flowGs: signed(view.getUint8(10), view.getUint16(11)),
    batteryPct: view.getUint8(13),
  };
}

// The Themis Ultra by its name; every other one is taken for the Mini (BT-SCALE-7).
export const isUltra = (name: string | undefined): boolean => /^BOOKOO_SC[ _]U/.test(name ?? '');
