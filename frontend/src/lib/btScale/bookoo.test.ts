import { describe, expect, it } from 'vitest';
import { isUltra, KEEP_AWAKE, RESET_TIMER, readWeightPacket, START_TIMER, STOP_TIMER, TARE } from './bookoo';
import { DRIPPER_OFF, hex, POURING } from './fakeScale.testing';

describe('Bookoo weight packets (F-BT-SCALE)', () => {
  it('BT-SCALE-13: reads the timer, weight, flow and battery', () => {
    expect(readWeightPacket(hex(POURING))).toEqual({ timerMs: 83_500, weightG: 152.4, flowGs: 4.3, batteryPct: 85 });
  });
  it('BT-SCALE-13: reads a negative weight', () => {
    expect(readWeightPacket(hex(DRIPPER_OFF))).toEqual({ timerMs: 0, weightG: -312.5, flowGs: 0, batteryPct: 85 });
  });
  it('BT-SCALE-13: ignores a bad checksum, a short or long packet and another type', () => {
    const good = hex(POURING);
    const wrongSum = hex(POURING);
    wrongSum[19] = 0x4e;
    expect(readWeightPacket(wrongSum)).toBeNull();
    expect(readWeightPacket(good.slice(0, 19))).toBeNull();
    expect(readWeightPacket(new Uint8Array([...good, 0]))).toBeNull();
    expect(readWeightPacket(new Uint8Array())).toBeNull();
    // An automatic-mode event (type 0D) with a right checksum: 0B ^ 0D = 06.
    const event = hex(POURING);
    event[1] = 0x0d;
    event[19] = good[19]! ^ 0x06;
    expect(readWeightPacket(event)).toBeNull();
  });
  it('BT-SCALE-14: reads grams whatever the display unit is', () => {
    const ounces = hex(POURING);
    ounces[5] = 0x02;
    ounces[19] = ounces[19]! ^ 0x01 ^ 0x02;
    expect(readWeightPacket(ounces)?.weightG).toBe(152.4);
  });
});

it('BT-SCALE-12, 16, 29: the commands are the published bytes', () => {
  expect(TARE).toEqual(hex('03 0A 01 00 00 08'));
  expect(START_TIMER).toEqual(hex('03 0A 04 00 00 0D'));
  expect(STOP_TIMER).toEqual(hex('03 0A 05 00 00 0C'));
  expect(RESET_TIMER).toEqual(hex('03 0A 06 00 00 0F'));
  expect(KEEP_AWAKE).toEqual(hex('03 0A 25 00 00 2C'));
});

it('BT-SCALE-7: only the Ultra names are the Ultra', () => {
  expect(isUltra('BOOKOO_SC U 123456')).toBe(true);
  expect(isUltra('BOOKOO_SC_U123456')).toBe(true);
  expect(isUltra('BOOKOO_SC 123456')).toBe(false);
  expect(isUltra('My scale')).toBe(false);
  expect(isUltra(undefined)).toBe(false);
});
