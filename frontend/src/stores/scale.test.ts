import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRIPPER_OFF, fakeBluetooth, fakeScale, hex, POURING, weighing } from '../lib/btScale/fakeScale.testing';
import { isFirstPour } from '../lib/btScale/steady';
import { useScaleStore } from './scale';

// The tests run without a browser: these stand in for it.
const saved = new Map<string, string>();
let frames: (() => void)[] = [];
let page: EventTarget & { visibilityState: string };
const paint = () => frames.splice(0).forEach((draw) => draw());

function setup(scale: ReturnType<typeof fakeScale> | null = fakeScale(), { on = true } = {}) {
  const bluetooth = fakeBluetooth(scale);
  vi.stubGlobal('navigator', { bluetooth });
  const store = useScaleStore();
  if (on) store.setSwitch(true);
  return { store, bluetooth };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', page);
  setActivePinia(createPinia());
  saved.clear();
  frames = [];
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
  vi.stubGlobal('requestAnimationFrame', (draw: () => void) => frames.push(draw));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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

describe('the colour setting (F-BT-SCALE)', () => {
  it('BT-SCALE-4: is on until turned off, and remembered on this device', () => {
    expect(setup().store.colour).toBe(true);
    useScaleStore().setColour(false);
    setActivePinia(createPinia());
    expect(useScaleStore().colour).toBe(false);
    useScaleStore().setColour(true);
    setActivePinia(createPinia());
    expect(useScaleStore().colour).toBe(true);
  });
  it('BT-SCALE-4: works without storage until the app is closed', () => {
    vi.stubGlobal('localStorage', undefined);
    const { store } = setup();
    expect(store.colour).toBe(true);
    store.setColour(false);
    expect(store.colour).toBe(false);
  });
});

describe('the first-pour setting (F-BT-SCALE)', () => {
  it('BT-SCALE-4: is off until turned on, and remembered on this device', () => {
    expect(setup().store.firstPour).toBe(false);
    useScaleStore().setFirstPour(true);
    setActivePinia(createPinia());
    expect(useScaleStore().firstPour).toBe(true);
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
  it('BT-SCALE-9: a connection that never answers fails after 15 s, and Connect works again', async () => {
    const scale = fakeScale();
    scale.gatt.connect.mockImplementationOnce(() => new Promise(() => undefined));
    const { store } = setup(scale);
    const going = store.connect();
    await vi.advanceTimersByTimeAsync(15_000);
    await going;
    expect(store.status).toBe('disconnected');
    expect(store.error).toMatch(/Couldn’t connect/);
    await store.connect();
    expect(store).toMatchObject({ status: 'connected', error: '' });
  });
});

describe('a connection without packets (F-BT-SCALE)', () => {
  it('BT-SCALE-9: Connect tries again by itself', async () => {
    const scale = fakeScale();
    scale.weight.startNotifications.mockImplementationOnce(silent).mockImplementationOnce(silent);
    const { store, bluetooth } = setup(scale);
    const going = store.connect();
    await seconds(5);
    expect(store).toMatchObject({ status: 'connecting', error: '' });
    await seconds(1);
    await going;
    expect(store.status).toBe('connected');
    expect(bluetooth.requestDevice).toHaveBeenCalledOnce();
  });
  it('BT-SCALE-9: Connect gives up after 10 tries', async () => {
    const scale = fakeScale();
    scale.weight.startNotifications.mockImplementation(silent);
    const { store } = setup(scale);
    const going = store.connect();
    await seconds(60);
    await going;
    expect(scale.gatt.connect).toHaveBeenCalledTimes(10);
    expect(store.status).toBe('disconnected');
    expect(store.error).toMatch(/Couldn’t connect/);
  });
  it('BT-SCALE-3: turning the switch off between the tries ends them', async () => {
    const scale = fakeScale();
    scale.weight.startNotifications.mockImplementation(silent);
    const { store } = setup(scale);
    const going = store.connect();
    await seconds(2.5);
    store.setSwitch(false);
    await seconds(60);
    await going;
    expect(scale.gatt.connect).toHaveBeenCalledOnce();
    expect(store).toMatchObject({ status: 'disconnected', error: '' });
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
    expect(store).toMatchObject({ status: 'reconnecting', reading: null });
  });
});

const silent = () => new Promise<undefined>(() => undefined);
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
const show = (visibilityState: string) => {
  page.visibilityState = visibilityState;
  page.dispatchEvent(new Event('visibilitychange'));
};

describe('reconnecting (F-BT-SCALE)', () => {
  // Connected, then out of range: every try fails until inRange().
  async function dropped() {
    const scale = fakeScale();
    const { store, bluetooth } = setup(scale);
    await store.connect();
    const inRange = scale.gatt.connect.getMockImplementation()!;
    scale.gatt.connect.mockClear().mockRejectedValue(new Error('out of range'));
    scale.drop();
    return { scale, store, bluetooth, tries: scale.gatt.connect, inRange: () => scale.gatt.connect.mockImplementation(inRange) };
  }

  it('BT-SCALE-10: tries after 1, 2 and 5 s, then every 10 s', async () => {
    const { store, tries } = await dropped();
    let count = 0;
    for (const wait of [1, 2, 5, 10, 10]) {
      await seconds(wait - 0.1);
      expect(tries).toHaveBeenCalledTimes(count);
      await seconds(0.1);
      expect(tries).toHaveBeenCalledTimes(++count);
      expect(store.status).toBe('reconnecting');
    }
  });
  it('BT-SCALE-10: connects again without a tap, and starts over at 1 s after the next drop', async () => {
    const { scale, store, bluetooth, tries, inRange } = await dropped();
    await seconds(3);
    inRange();
    await seconds(5);
    expect(store.status).toBe('connected');
    expect(bluetooth.requestDevice).toHaveBeenCalledOnce();
    scale.send(POURING);
    paint();
    expect(store.reading?.weightG).toBe(152.4);
    await seconds(30);
    expect(tries).toHaveBeenCalledTimes(3);
    scale.drop();
    await seconds(1);
    expect(tries).toHaveBeenCalledTimes(4);
    expect(store.status).toBe('connected');
  });
  it('BT-SCALE-10: the 10 s tries wait while the app is hidden, and one runs once it is back', async () => {
    const { tries } = await dropped();
    show('hidden');
    await seconds(60);
    expect(tries).toHaveBeenCalledTimes(3);
    show('visible');
    await seconds(0);
    expect(tries).toHaveBeenCalledTimes(4);
  });
  it('BT-SCALE-3, 10: turning the switch off ends the tries', async () => {
    const { store, tries } = await dropped();
    store.setSwitch(false);
    await seconds(60);
    expect(tries).not.toHaveBeenCalled();
    expect(store.status).toBe('disconnected');
  });
  it('BT-SCALE-10: turning the switch off during a try leaves nothing connected', async () => {
    const { scale, store, tries, inRange } = await dropped();
    let answer: () => void = () => undefined;
    inRange();
    const connect = tries.getMockImplementation()!;
    tries.mockImplementation(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return connect();
    });
    await seconds(1);
    store.setSwitch(false);
    scale.gatt.disconnect.mockClear();
    answer();
    await seconds(60);
    expect(scale.gatt.disconnect).toHaveBeenCalledOnce();
    expect(tries).toHaveBeenCalledOnce();
    expect(store.status).toBe('disconnected');
  });
  // On a phone, coming back into range left a try that never answered.
  it('BT-SCALE-10: a try stuck on connecting is given up after 15 s, and the next one connects', async () => {
    const { scale, store, inRange } = await dropped();
    inRange();
    scale.gatt.connect.mockImplementationOnce(() => new Promise(() => undefined));
    scale.gatt.disconnect.mockClear();
    await seconds(1 + 14.9);
    expect(store.status).toBe('reconnecting');
    expect(scale.gatt.disconnect).not.toHaveBeenCalled();
    await seconds(0.1);
    expect(scale.gatt.disconnect).toHaveBeenCalledOnce(); // frees a scale that is half connected
    await seconds(2);
    expect(store.status).toBe('connected');
    scale.send(POURING);
    paint();
    expect(store.reading?.weightG).toBe(152.4);
    await seconds(60);
    expect(store.status).toBe('connected');
  });
  // Vanadium 159 dropped the packets of most connections: the start never answers.
  it('BT-SCALE-10: a connection without packets is ended after 2 s and tried again 1 s later', async () => {
    const { scale, store, tries, inRange } = await dropped();
    await seconds(8); // the quick tries are over
    inRange();
    tries.mockClear();
    scale.weight.startNotifications.mockImplementationOnce(silent).mockImplementationOnce(silent);
    await seconds(10);
    expect(tries).toHaveBeenCalledTimes(1);
    scale.gatt.disconnect.mockClear();
    await seconds(2);
    expect(scale.gatt.disconnect).toHaveBeenCalledOnce();
    await seconds(1);
    expect(tries).toHaveBeenCalledTimes(2);
    await seconds(3);
    expect(tries).toHaveBeenCalledTimes(3);
    expect(store).toMatchObject({ status: 'connected', error: '' });
  });
  it('SCALE-START-1: is overdue 8 seconds after the drop, until it connects, and never an error', async () => {
    const { scale, store, inRange } = await dropped();
    await seconds(7.9);
    expect(store.overdue).toBe(false);
    await seconds(0.1);
    expect(store).toMatchObject({ status: 'reconnecting', overdue: true, error: '' });
    inRange();
    await seconds(10);
    expect(store).toMatchObject({ status: 'connected', overdue: false, error: '' });
    scale.gatt.connect.mockRejectedValue(new Error('out of range'));
    scale.drop();
    await seconds(7.9);
    expect(store.overdue).toBe(false); // each drop gets its own 8 seconds
    await seconds(0.1);
    expect(store.overdue).toBe(true);
  });
  it('SCALE-START-1: the 8 seconds count from the drop, however long a try takes', async () => {
    const { store, tries } = await dropped();
    tries.mockImplementation(() => new Promise(() => undefined));
    await seconds(8);
    expect(tries).toHaveBeenCalledOnce();
    expect(store.overdue).toBe(true);
  });
  it('SCALE-START-2: advises to check it only when overdue and while the clock runs', async () => {
    const { store, inRange } = await dropped();
    await seconds(8);
    expect(store.advise).toBe(false);
    void store.startTimer();
    expect(store.advise).toBe(true);
    store.stopTimer();
    expect(store.advise).toBe(false);
    void store.startTimer();
    inRange();
    await seconds(10);
    expect(store.advise).toBe(false);
  });
  it('SCALE-START-4 to 6: off when the clock starts, it counts as no scale until it is back', async () => {
    const { scale, store, inRange } = await dropped();
    expect(store.attached).toBe(true); // before the clock its place is kept
    void store.startTimer();
    expect(store.attached).toBe(false);
    store.stopTimer();
    expect(store.attached).toBe(false); // the log form too
    inRange();
    await seconds(10);
    expect(store.attached).toBe(true);
    void store.startTimer();
    scale.drop();
    expect(store).toMatchObject({ status: 'reconnecting', attached: true });
  });
  it('BT-SCALE-10: picking another scale ends the tries', async () => {
    const { store, bluetooth, tries } = await dropped();
    const other = fakeScale('BOOKOO_SC 2');
    bluetooth.requestDevice.mockResolvedValue(other.device);
    await store.connect();
    expect(store).toMatchObject({ status: 'connected', untested: true });
    await seconds(60);
    expect(tries).not.toHaveBeenCalled();
    expect(other.gatt.connect).toHaveBeenCalledOnce();
  });
  it('BT-SCALE-6, 10: closing the chooser keeps the tries going', async () => {
    const { store, bluetooth, inRange } = await dropped();
    bluetooth.requestDevice.mockRejectedValue(Object.assign(new Error('x'), { name: 'NotFoundError' }));
    await store.connect();
    expect(store).toMatchObject({ status: 'reconnecting', error: '' });
    inRange();
    await seconds(1);
    expect(store.status).toBe('connected');
  });
});

describe('tare (F-BT-SCALE)', () => {
  async function connected(name?: string) {
    const scale = fakeScale(name);
    const { store } = setup(scale);
    await store.connect();
    scale.send(POURING);
    return { scale, store };
  }
  const NOT_TARED = /didn’t tare.*automatic mode/;

  it.each([0, 0.5, -0.5])('BT-SCALE-16: sends the command, and %s g within 2 s is a success', async (grams) => {
    const { scale, store } = await connected();
    const tared = store.tare();
    expect(store.taring).toBe(true);
    await seconds(1.9);
    expect(scale.command.writeValueWithResponse.mock.calls).toEqual([[hex('03 0A 01 00 00 08')]]);
    scale.send(weighing(grams));
    await expect(tared).resolves.toBe(true);
    expect(store).toMatchObject({ taring: false, error: '' });
  });
  it('BT-SCALE-16: says so when it is not at zero after 2 s, until the next tare', async () => {
    const { scale, store } = await connected();
    const tared = store.tare();
    scale.send(weighing(0.51));
    await seconds(2);
    await expect(tared).resolves.toBe(false);
    expect(store.taring).toBe(false);
    expect(store.error).toMatch(NOT_TARED);
    const again = store.tare();
    expect(store.error).toBe('');
    scale.send(weighing(0));
    await expect(again).resolves.toBe(true);
  });
  it('BT-SCALE-16: a refused command is a failed tare', async () => {
    const { scale, store } = await connected();
    scale.command.writeValueWithResponse.mockRejectedValueOnce(new Error('refused'));
    const tared = store.tare();
    await seconds(2);
    await expect(tared).resolves.toBe(false);
    expect(store.error).toMatch(NOT_TARED);
  });
  it('BT-SCALE-16: a connection lost during the check is not a tare, and is not blamed on the mode', async () => {
    const { scale, store } = await connected();
    const tared = store.tare();
    scale.drop();
    await expect(tared).resolves.toBe(false);
    expect(store).toMatchObject({ status: 'reconnecting', taring: false, error: '' });
    await expect(store.tare()).resolves.toBe(false);
    expect(scale.command.writeValueWithResponse).toHaveBeenCalledOnce();
  });
});

describe('keep awake (F-BT-SCALE)', () => {
  const awake = [hex('03 0A 25 00 00 2C')];

  it('BT-SCALE-12: goes to the Ultra every 60 s, until it disconnects', async () => {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    const { calls } = scale.command.writeValueWithResponse.mock;
    await seconds(59);
    expect(calls).toEqual([]);
    await seconds(61);
    expect(calls).toEqual([awake, awake]);
    scale.drop();
    await seconds(1);
    await seconds(60);
    expect(calls).toHaveLength(3); // reconnected: one timer, not two
    store.setSwitch(false);
    await seconds(180);
    expect(calls).toHaveLength(3);
  });
  it('BT-SCALE-12: is not sent to the Mini', async () => {
    const scale = fakeScale('BOOKOO_SC 1');
    await setup(scale).store.connect();
    await seconds(180);
    expect(scale.command.writeValueWithResponse).not.toHaveBeenCalled();
  });
});

describe("the scale's own timer (F-BT-SCALE)", () => {
  const START = hex('03 0A 04 00 00 0D');
  const STOP = hex('03 0A 05 00 00 0C');
  const RESET = hex('03 0A 06 00 00 0F');
  async function connected() {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    const sent = () => scale.command.writeValueWithResponse.mock.calls.map(([bytes]) => bytes);
    return { scale, store, sent };
  }

  it('BT-SCALE-29: sends stop, reset, start, then stop once', async () => {
    const { store, sent } = await connected();
    store.startTimer();
    await seconds(0);
    expect(sent()).toEqual([STOP, RESET, START]);
    store.stopTimer();
    store.stopTimer();
    await seconds(0);
    expect(sent()).toEqual([STOP, RESET, START, STOP]);
  });
  it('BT-SCALE-29: sends no stop when the clock never started', async () => {
    const { store, sent } = await connected();
    store.stopTimer();
    await seconds(0);
    expect(sent()).toEqual([]);
  });
  it('BT-SCALE-29: a refused command throws nothing and the next ones still go', async () => {
    const { scale, store, sent } = await connected();
    scale.command.writeValueWithResponse.mockRejectedValue(new Error('refused'));
    store.startTimer();
    await seconds(0);
    store.stopTimer();
    await seconds(0);
    expect(sent()).toEqual([STOP, RESET, START, STOP]);
  });
  it('BT-SCALE-29: works without a scale, and stops one that comes back later', async () => {
    const { scale, store, sent } = await connected();
    scale.drop();
    store.startTimer();
    await seconds(5);
    expect(store).toMatchObject({ status: 'connected', timerStuck: false });
    expect(sent()).toEqual([]);
    store.stopTimer();
    await seconds(0);
    expect(sent()).toEqual([STOP]);
  });

  it('BT-SCALE-30: says so when the time has not moved 2 s after start, until it does', async () => {
    const { scale, store } = await connected();
    scale.send(weighing(0, 5000));
    store.startTimer();
    await seconds(1);
    scale.send(weighing(1, 5000));
    await seconds(0.9);
    expect(store.timerStuck).toBe(false);
    await seconds(0.1);
    expect(store.timerStuck).toBe(true);
    scale.send(weighing(1, 5100));
    expect(store.timerStuck).toBe(false);
  });
  it('BT-SCALE-30: says nothing when the time runs from zero', async () => {
    const { scale, store } = await connected();
    scale.send(weighing(0, 5000));
    store.startTimer();
    await seconds(0);
    scale.send(weighing(0, 0));
    scale.send(weighing(0, 100));
    await seconds(5);
    expect(store.timerStuck).toBe(false);
  });
  it.each([
    ['finishing', (store: ReturnType<typeof useScaleStore>) => store.stopTimer()],
    ['a drop', (_: unknown, scale: ReturnType<typeof fakeScale>) => scale.drop()],
  ])('BT-SCALE-30: %s ends the check, and clears what it said', async (_name, end) => {
    const first = await connected();
    first.store.startTimer();
    await seconds(1);
    end(first.store, first.scale);
    await seconds(1);
    expect(first.store.timerStuck).toBe(false);
    first.store.stopTimer();

    setActivePinia(createPinia());
    const second = await connected();
    second.store.startTimer();
    await seconds(2);
    expect(second.store.timerStuck).toBe(true);
    end(second.store, second.scale);
    expect(second.store.timerStuck).toBe(false);
  });
});

describe('the final weight (F-BT-SCALE)', () => {
  async function onTimerPage(atStart: number | null = 0) {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    store.openTimer();
    if (atStart !== null) scale.send(weighing(atStart));
    const hold = async (grams: number, secs = 2) => {
      for (let i = 0; i < secs * 10; i++) {
        scale.send(weighing(grams));
        await seconds(0.1);
      }
    };
    return { scale, store, hold };
  }

  it('BT-SCALE-15, 24, 25: stopping gives the highest steady weight, from packets never drawn', async () => {
    const { store, hold } = await onTimerPage();
    void store.startTimer();
    await hold(251.24);
    await hold(-312.5);
    expect(store.reading).toBeNull(); // no frame was painted
    expect(store.stopTimer()).toBe(251.2);
    expect(store.stopTimer()).toBeNull();
  });
  it('BT-SCALE-24: what was on the scale before the clock started does not count', async () => {
    const { store, hold } = await onTimerPage();
    await hold(300);
    void store.startTimer();
    await hold(250);
    expect(store.stopTimer()).toBe(250);
  });
  it.each([
    [0.5, 250],
    [-0.5, 250],
    [0.51, null],
    [312.5, null],
  ])('BT-SCALE-27: %s g before the clock gives %s', async (atStart, final) => {
    const { store, hold } = await onTimerPage(atStart);
    void store.startTimer();
    await hold(250);
    expect(store.stopTimer()).toBe(final);
  });
  it('BT-SCALE-27: a zero before the timer page, or while the clock runs, is not enough', async () => {
    const { scale, store, hold } = await onTimerPage();
    store.openTimer();
    scale.send(weighing(300));
    void store.startTimer();
    await hold(0);
    await hold(250);
    expect(store.stopTimer()).toBeNull();
  });
  it('BT-SCALE-24, 27: a tare while the clock runs starts from zero, and is enough', async () => {
    const { scale, store, hold } = await onTimerPage(312.5);
    void store.startTimer();
    await hold(612.5);
    const tared = store.tare();
    scale.send(weighing(0));
    await tared;
    await hold(36.4);
    expect(store.stopTimer()).toBe(36.4);
  });
  it('BT-SCALE-24, 27: a tare that failed changes nothing', async () => {
    const { store, hold } = await onTimerPage();
    void store.startTimer();
    await hold(100);
    const tared = store.tare();
    await hold(100, 2.1);
    await expect(tared).resolves.toBe(false);
    expect(store.stopTimer()).toBe(100);
  });
  it('BT-SCALE-24: a dropped connection in the middle keeps it, and it goes on afterwards', async () => {
    const { scale, store, hold } = await onTimerPage();
    void store.startTimer();
    await hold(150);
    scale.drop();
    await seconds(2);
    expect(store.status).toBe('connected');
    await hold(140);
    await hold(250);
    expect(store.stopTimer()).toBe(250);
  });
  it('BT-SCALE-27: gives nothing without a steady weight, or with nothing on the scale', async () => {
    const { store, hold } = await onTimerPage();
    void store.startTimer();
    await hold(250, 0.5);
    expect(store.stopTimer()).toBeNull();
    store.openTimer();
    await hold(0);
    void store.startTimer();
    await hold(0.3);
    expect(store.stopTimer()).toBeNull();
  });
});

describe('the steady weight (F-SCALE-WEIGH)', () => {
  async function weighed(grams: number) {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    const hold = async (weight: number, secs = 1.1) => {
      for (let i = 0; i < Math.round(secs * 10); i++) {
        scale.send(weighing(weight));
        await seconds(0.1);
      }
    };
    await hold(grams);
    return { scale, store, hold };
  }

  it('SCALE-WEIGH-1: is the middle reading, counting packets never drawn, with the tolerance of the rounding', async () => {
    const { scale, store } = await weighed(15);
    expect(store.reading).toBeNull(); // no frame was painted
    expect(store.steady(0.1)).toBe(15);
    scale.send(weighing(15.4));
    expect(store.steady(0.1)).toBeNull();
    expect(store.steady(1)).toBe(15);
  });
  it('SCALE-WEIGH-2: starts again after a tare, and gives nothing while taring', async () => {
    const { scale, store, hold } = await weighed(15);
    const going = store.tare();
    expect(store.steady(1)).toBeNull();
    scale.send(weighing(0.4));
    await going;
    await hold(0.4, 1);
    expect(store.steady(1)).toBeNull();
    await hold(0.4, 0.1);
    expect(store.steady(1)).toBe(0.4);
  });
  it('SCALE-WEIGH-2: starts again after a lost connection', async () => {
    const { scale, store, hold } = await weighed(15);
    scale.drop();
    expect(store.steady(1)).toBeNull();
    await seconds(2);
    expect(store.status).toBe('connected');
    await hold(15, 1);
    expect(store.steady(1)).toBeNull();
    await hold(15, 0.1);
    expect(store.steady(1)).toBe(15);
  });
  it('SCALE-WEIGH-1: a weight from a scale that went quiet is not a current one', async () => {
    const { store } = await weighed(15);
    await seconds(2);
    expect(store.steady(1)).toBeNull();
  });
  it.each([
    [1, 251],
    [0.1, null], // 0.4 g apart
  ] as const)('SCALE-WEIGH-6: the final weight to %s g, with its tolerance: %s', async (roundTo, final) => {
    const { scale, store } = await weighed(0);
    store.openTimer();
    scale.send(weighing(0));
    void store.startTimer(roundTo);
    for (let i = 0; i < 20; i++) {
      scale.send(weighing(i % 2 ? 251.2 : 250.8));
      await seconds(0.1);
    }
    expect(store.stopTimer()).toBe(final);
  });
});

describe('lifting the brewer (F-SCALE-START)', () => {
  it('SCALE-START-22, 25: lifted only while the clock runs, and the highest steady weight goes on', async () => {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    const hold = async (grams: number) => {
      for (let i = 0; i < 20; i++) {
        scale.send(weighing(grams));
        await vi.advanceTimersByTimeAsync(100);
      }
    };
    store.openTimer();
    await hold(412);
    await hold(0);
    expect(store.lifted).toBe(false);
    void store.startTimer();
    scale.send(weighing(-412));
    expect(store.lifted).toBe(true);
    await hold(-412);
    await hold(125);
    expect(store.lifted).toBe(false);
    await hold(-287);
    expect(store.lifted).toBe(true);
    await hold(110); // set down lighter: the 125 g before the lift still counts
    expect(store.lifted).toBe(false);
    await hold(-287);
    expect(store.stopTimer()).toBe(125);
    expect(store.lifted).toBe(false);
  });
  it('SCALE-START-22: a tare while lifted starts over from zero', async () => {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    void store.startTimer();
    for (let i = 0; i < 20; i++) {
      scale.send(weighing(150));
      await vi.advanceTimersByTimeAsync(100);
    }
    scale.send(weighing(-262));
    expect(store.lifted).toBe(true);
    const going = store.tare();
    scale.send(weighing(0));
    await going;
    expect(store.lifted).toBe(false);
    scale.send(weighing(0));
    expect(store.lifted).toBe(false);
  });
  it('SCALE-START-6, 22: a lost connection is not a lift', async () => {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    scale.send(weighing(0));
    await vi.advanceTimersByTimeAsync(1000);
    scale.send(weighing(0));
    void store.startTimer();
    scale.send(weighing(-412));
    expect(store.lifted).toBe(true);
    scale.drop();
    expect(store.lifted).toBe(false);
  });
});

describe('tare and wait (F-SCALE-START)', () => {
  async function onTimerPage() {
    const scale = fakeScale();
    const { store } = setup(scale);
    await store.connect();
    const start = vi.fn();
    store.openTimer();
    const settle = async (going: Promise<unknown>, to: number) => {
      scale.send(weighing(to));
      await seconds(2);
      await going;
    };
    const tare = (to = 0) => settle(store.tare(), to);
    const wait = (to = 0) => settle(store.tareAndWait(isFirstPour, start), to);
    return { scale, store, start, tare, wait };
  }

  it('SCALE-START-12, 13: waits once at zero, and starts the clock once, at the first reading that meets the trigger', async () => {
    const { scale, store, start } = await onTimerPage();
    const going = store.tareAndWait(isFirstPour, start);
    scale.send(weighing(312.5)); // the dripper, before the scale has tared
    scale.send(weighing(0.51));
    await seconds(0.1);
    expect(store.waiting).toBe(false);
    scale.send(weighing(0.5));
    await going;
    expect(store.waiting).toBe(true);
    scale.send(weighing(2));
    expect(start).not.toHaveBeenCalled();
    scale.send(weighing(2.1));
    scale.send(weighing(5));
    expect(start).toHaveBeenCalledOnce();
    expect(store.waiting).toBe(false);
  });
  it('SCALE-START-12: the trigger is the caller’s', async () => {
    const { scale, store, start } = await onTimerPage();
    const going = store.tareAndWait((grams) => grams < -20, start);
    scale.send(weighing(0));
    await going;
    scale.send(weighing(50));
    expect(start).not.toHaveBeenCalled();
    scale.send(weighing(-412));
    expect(start).toHaveBeenCalledOnce();
  });
  it('SCALE-START-15: Tare alone never waits, also with the setting on', async () => {
    const { scale, store, tare } = await onTimerPage();
    store.setFirstPour(true);
    await tare();
    scale.send(weighing(50));
    expect(store.waiting).toBe(false);
  });
  it.each([
    ['works', 0, false],
    ['fails', 312.5, true],
  ])('SCALE-START-15: a Tare that %s ends the waiting', async (_name, to, failed) => {
    const { scale, store, start, tare, wait } = await onTimerPage();
    await wait();
    const going = tare(to);
    expect(store.waiting).toBe(false);
    await going;
    scale.send(weighing(50));
    expect(store).toMatchObject({ waiting: false, tareFailed: failed });
    expect(start).not.toHaveBeenCalled();
  });
  it('SCALE-START-16: a failed tare is remembered until one works, or the next timer page', async () => {
    const { scale, store, start, tare, wait } = await onTimerPage();
    await wait(312.5);
    expect(store).toMatchObject({ waiting: false, tareFailed: true, error: expect.stringMatching(/didn’t tare/) });
    scale.send(weighing(0));
    scale.send(weighing(50));
    expect(start).not.toHaveBeenCalled();
    await tare();
    expect(store.tareFailed).toBe(false);
    await wait(312.5);
    store.openTimer();
    expect(store.tareFailed).toBe(false);
  });
  it.each(['taring', 'waiting'])('SCALE-START-17: a connection lost while %s ends it, and it never waits again by itself', async (when) => {
    const { scale, store, start, wait } = await onTimerPage();
    const going = when === 'waiting' ? wait() : store.tareAndWait(isFirstPour, start);
    if (when === 'waiting') await going;
    scale.drop();
    await going;
    expect(store).toMatchObject({ waiting: false, tareFailed: false });
    await seconds(2);
    expect(store.status).toBe('connected');
    scale.send(weighing(0));
    scale.send(weighing(50));
    expect(store.waiting).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });
  it.each([
    ['the clock starting', (store: ReturnType<typeof useScaleStore>) => void store.startTimer()],
    ['leaving the timer page', (store: ReturnType<typeof useScaleStore>) => void store.stopTimer()],
  ])('SCALE-START-18: %s ends it, while taring too', async (_name, end) => {
    for (const taring of [false, true]) {
      setActivePinia(createPinia());
      const { scale, store, start, wait } = await onTimerPage();
      const going = taring ? store.tareAndWait(isFirstPour, start) : wait();
      if (!taring) await going;
      end(store);
      scale.send(weighing(0));
      await going;
      scale.send(weighing(50));
      expect(store.waiting, `taring: ${taring}`).toBe(false);
      expect(start).not.toHaveBeenCalled();
    }
  });
});
