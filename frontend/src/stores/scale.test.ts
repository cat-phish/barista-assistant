import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRIPPER_OFF, fakeBluetooth, fakeScale, POURING } from '../lib/btScale/fakeScale.testing';
import { useScaleStore } from './scale';

// The tests run without a browser: these stand in for it.
const saved = new Map<string, string>();
let frames: (() => void)[] = [];
const paint = () => frames.splice(0).forEach((draw) => draw());

function setup(scale: ReturnType<typeof fakeScale> | null = fakeScale(), { on = true } = {}) {
  const bluetooth = fakeBluetooth(scale);
  vi.stubGlobal('navigator', { bluetooth });
  const store = useScaleStore();
  if (on) store.setSwitch(true);
  return { store, bluetooth };
}

beforeEach(() => {
  setActivePinia(createPinia());
  saved.clear();
  frames = [];
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
  vi.stubGlobal('requestAnimationFrame', (draw: () => void) => frames.push(draw));
});
afterEach(() => vi.unstubAllGlobals());

describe('the Bluetooth scale switch (F-BT-SCALE)', () => {
  it('BT-SCALE-1: is off until turned on, and remembered on this device', () => {
    expect(setup(null, { on: false }).store.enabled).toBe(false);
    useScaleStore().setSwitch(true);
    setActivePinia(createPinia());
    expect(useScaleStore().enabled).toBe(true);
    useScaleStore().setSwitch(false);
    setActivePinia(createPinia());
    expect(useScaleStore().enabled).toBe(false);
  });
  it('BT-SCALE-1: works without storage until the app is closed', () => {
    vi.stubGlobal('localStorage', undefined);
    const { store } = setup();
    expect(store.enabled).toBe(true);
  });
  it('BT-SCALE-2: stays off without Web Bluetooth, even if saved as on', () => {
    setup();
    vi.stubGlobal('navigator', {});
    setActivePinia(createPinia());
    expect(useScaleStore()).toMatchObject({ supported: false, enabled: false });
  });
  it('BT-SCALE-3: turning it off disconnects', async () => {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    scale.send(POURING);
    paint();
    store.setSwitch(false);
    expect(scale.gatt.disconnect).toHaveBeenCalledOnce();
    expect(store).toMatchObject({ enabled: false, status: 'disconnected', reading: null });
  });
  it('BT-SCALE-3: turning it off while connecting leaves nothing connected', async () => {
    const scale = fakeScale();
    let answer: () => void = () => undefined;
    const connect = scale.gatt.connect.getMockImplementation()!;
    scale.gatt.connect.mockImplementation(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return connect();
    });
    const { store } = setup(scale);
    const going = store.connect();
    await vi.waitFor(() => expect(scale.gatt.connect).toHaveBeenCalled());
    store.setSwitch(false);
    answer();
    await going;
    expect(scale.gatt.disconnect).toHaveBeenCalled();
    expect(store).toMatchObject({ status: 'disconnected', error: '' });
  });
});

describe('connecting (F-BT-SCALE)', () => {
  it('BT-SCALE-6: the chooser lists the Bookoo service or name', async () => {
    const { store, bluetooth } = setup();
    await store.connect();
    expect(bluetooth.requestDevice).toHaveBeenCalledExactlyOnceWith({
      filters: [{ services: [0x0ffe] }, { namePrefix: 'BOOKOO_SC' }],
      optionalServices: [0x0ffe],
    });
    expect(store.status).toBe('connected');
  });
  it('BT-SCALE-6: closing the chooser changes nothing', async () => {
    const { store } = setup(null);
    await store.connect();
    expect(store).toMatchObject({ status: 'disconnected', error: '' });
  });
  it.each([
    ['BOOKOO_SC U 1', false],
    ['BOOKOO_SC 1', true],
    ['Kitchen scale', true],
  ])('BT-SCALE-7: %s, untested %s', async (name, untested) => {
    const { store } = setup(fakeScale(name));
    await store.connect();
    expect(store).toMatchObject({ status: 'connected', untested });
  });
  it('BT-SCALE-7: a device without the Bookoo service is disconnected and named unsupported', async () => {
    const scale = fakeScale('Heart monitor', { service: false });
    const { store } = setup(scale);
    await store.connect();
    expect(scale.gatt.disconnect).toHaveBeenCalled();
    expect(store.status).toBe('disconnected');
    expect(store.error).toMatch(/isn’t a supported scale/);
  });
  it('BT-SCALE-9: a failed connection says to close the Bookoo app, and Connect works again', async () => {
    const scale = fakeScale();
    scale.gatt.connect.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NetworkError' }));
    const { store } = setup(scale);
    await store.connect();
    expect(store.status).toBe('disconnected');
    expect(store.error).toMatch(/Couldn’t connect.*Bookoo app/);
    await store.connect();
    expect(store).toMatchObject({ status: 'connected', error: '' });
  });
});

describe('the live weight (F-BT-SCALE)', () => {
  it('BT-SCALE-15: updates once per frame, with the latest packet', async () => {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    scale.send(POURING);
    scale.send(DRIPPER_OFF);
    expect(store.reading).toBeNull();
    expect(frames).toHaveLength(1);
    paint();
    expect(store.reading?.weightG).toBe(-312.5);
    scale.send(POURING);
    paint();
    expect(store.reading?.weightG).toBe(152.4);
  });
  it('BT-SCALE-13: a bad packet leaves the weight as it was', async () => {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    scale.send(POURING);
    paint();
    scale.send(DRIPPER_OFF.replace(/56$/, '57'));
    paint();
    expect(store).toMatchObject({ reading: { weightG: 152.4 }, error: '' });
  });
  it('BT-SCALE-11: a dropped connection clears it, a packet still waiting to be drawn too', async () => {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    scale.send(POURING);
    paint();
    scale.send(DRIPPER_OFF);
    scale.drop();
    paint();
    expect(store).toMatchObject({ status: 'disconnected', reading: null });
  });
});
