import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBluetooth, fakeScale, POURING, weighing } from '../lib/btScale/fakeScale.testing';
import { useScaleStore } from '../stores/scale';
import ScaleBar from './ScaleBar.vue';

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'bluetooth');
});

it('BT-SCALE-3: shows nothing with the switch off', () => {
  expect(mount(ScaleBar).find('section').exists()).toBe(false);
});

it('BT-SCALE-5: Connect, then the live weight, Tare, battery and "untested" for a Mini', async () => {
  const scale = fakeScale('BOOKOO_SC 1');
  Object.defineProperty(navigator, 'bluetooth', { value: fakeBluetooth(scale), configurable: true });
  useScaleStore().setSwitch(true);
  const bar = mount(ScaleBar);
  await bar.get('button').trigger('click');
  await vi.waitFor(() => expect(bar.get('button').text()).toBe('Tare'));
  expect(bar.text()).not.toMatch(/\d/); // no weight until the scale sends one
  scale.send(POURING);
  await vi.waitFor(() => expect(bar.text()).toContain('152.4 g'));
  expect(bar.text()).toContain('85%');
  expect(bar.text()).toContain('untested');
  scale.drop();
  await vi.waitFor(() => expect(bar.text()).toContain('Reconnecting…')); // BT-SCALE-10
  expect(bar.get('button').text()).toBe('Connect');
  expect(bar.text()).not.toContain('152.4');
});

it('SCALE-START-1, 2: a lost scale is never an alert, and the advice shows only while the clock runs', async () => {
  vi.useFakeTimers();
  const scale = fakeScale();
  Object.defineProperty(navigator, 'bluetooth', { value: fakeBluetooth(scale), configurable: true });
  const store = useScaleStore();
  store.setSwitch(true);
  await store.connect();
  const bar = mount(ScaleBar);
  scale.gatt.connect.mockRejectedValue(new Error('out of range'));
  scale.drop();
  const shows = (text: string) => {
    expect(bar.text()).toContain(text);
    expect(bar.get('button').text()).toBe('Connect');
    expect(bar.get('button').attributes('disabled')).toBeUndefined();
    expect(bar.find('[role="alert"], .form-error').exists()).toBe(false);
  };
  await vi.advanceTimersByTimeAsync(7900);
  shows('Reconnecting…');
  await vi.advanceTimersByTimeAsync(100);
  shows('Waiting for scale…');
  expect(bar.text()).not.toContain('Bluetooth are on');
  void store.startTimer();
  await vi.advanceTimersByTimeAsync(0);
  shows('Bluetooth are on');
  store.setSwitch(false);
  vi.useRealTimers();
});

it('BT-SCALE-16: Tare waits for zero, and can be tapped again after', async () => {
  const scale = fakeScale();
  Object.defineProperty(navigator, 'bluetooth', { value: fakeBluetooth(scale), configurable: true });
  const store = useScaleStore();
  store.setSwitch(true);
  await store.connect();
  const bar = mount(ScaleBar);
  await bar.get('button').trigger('click');
  expect(scale.command.writeValueWithResponse).toHaveBeenCalledOnce();
  expect(bar.get('button').attributes('disabled')).toBeDefined();
  scale.send(weighing(0));
  await vi.waitFor(() => expect(bar.get('button').attributes('disabled')).toBeUndefined());
  expect(bar.find('[role="alert"]').exists()).toBe(false);
});
