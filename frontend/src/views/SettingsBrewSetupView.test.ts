import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { fakeBluetooth, fakeScale } from '../lib/btScale/fakeScale.testing';
import { useScaleStore } from '../stores/scale';
import SettingsBrewSetupView from './SettingsBrewSetupView.vue';

// The Bluetooth scale card.
beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, 'bluetooth', { value: fakeBluetooth(fakeScale()), configurable: true });
});
afterEach(() => {
  useScaleStore().setSwitch(false);
  Reflect.deleteProperty(navigator, 'bluetooth');
});

// As after a reload: the settings come from this device's storage.
function open() {
  setActivePinia(createPinia());
  const card = mount(SettingsBrewSetupView, { global: { stubs: { RouterLink: true } } }).get('section[aria-labelledby="bt-scale"]');
  const box = (label: string) => card.findAll('label').find((l) => l.text().startsWith(label))?.get('input');
  const ticked = (label: string) => (box(label)?.element as HTMLInputElement | undefined)?.checked;
  return { card, box, ticked };
}
const SWITCH = 'Use a Bluetooth scale';
const COLOUR = 'Colour the weight near the target';
const FIRST_POUR = 'Start on first pour';

it('BT-SCALE-1, 4: the switch is off to start, shows the two other settings, and all three are kept', async () => {
  const first = open();
  expect([SWITCH, COLOUR, FIRST_POUR].map(first.ticked)).toEqual([false, undefined, undefined]);
  await first.box(SWITCH)!.setValue(true);
  expect([COLOUR, FIRST_POUR].map(first.ticked)).toEqual([true, false]);
  await first.box(COLOUR)!.setValue(false);
  await first.box(FIRST_POUR)!.setValue(true);
  const later = open();
  expect([SWITCH, COLOUR, FIRST_POUR].map(later.ticked)).toEqual([true, false, true]);
  await later.box(SWITCH)!.setValue(false);
  expect([SWITCH, COLOUR, FIRST_POUR].map(later.ticked)).toEqual([false, undefined, undefined]);
});

it('SCALE-START-9: Start on first pour says it is only the default', async () => {
  const { card, box } = open();
  await box(SWITCH)!.setValue(true);
  expect(card.text()).toContain("the default for brewers and recipes without a start trigger of their own; it doesn't turn their choices on or off");
});

it('BT-SCALE-2: without Web Bluetooth the switch is off and greyed out, even if saved as on', async () => {
  await open().box(SWITCH)!.setValue(true);
  Reflect.deleteProperty(navigator, 'bluetooth');
  const { card, box, ticked } = open();
  expect([SWITCH, COLOUR, FIRST_POUR].map(ticked)).toEqual([false, undefined, undefined]);
  expect(box(SWITCH)!.attributes('disabled')).toBeDefined();
  expect(card.text()).toContain('Not available on this device');
});
