import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import { nextTick, reactive } from 'vue';
import { grinderForm, parseGrinderForm, type GrinderForm } from '../lib/equipment';
import GrinderFields from './GrinderFields.vue';

function open(change: Partial<GrinderForm> = {}) {
  const form = reactive({ ...grinderForm(), name: 'G', ...change });
  const page = mount(GrinderFields, { props: { modelValue: form, idPrefix: 'g', errors: {}, showErrors: false } });
  return { form, page };
}
const JX = { dialStyle: 'numbers', numbersPerTurn: '10', clicksPerNumber: '3', numbersBackwards: true } as const;

it.each([
  ['plain', ['step']],
  ['turns', ['clicks-per-turn']],
  ['numbers', ['numbers-per-turn', 'clicks-per-number', 'numbers-backwards']],
])('GRIND-DIAL-1 to 4, 14: the boxes for %s', async (style, shown) => {
  const { page } = open();
  const select = page.find('#g-dial-style');
  expect(select.findAll('option').map((o) => o.text())).toEqual(['Plain number', 'Turns and clicks', 'Turns, numbers and clicks']);
  expect((select.element as HTMLSelectElement).value).toBe('plain');
  await select.setValue(style);
  const boxes = ['step', 'clicks-per-turn', 'numbers-per-turn', 'clicks-per-number', 'numbers-backwards'];
  expect(boxes.filter((id) => page.find(`#g-${id}`).exists())).toEqual(shown);
});

it('GRIND-DIAL-3 to 5: shows the clicks per turn, and settings from fine to coarse', async () => {
  const { page, form } = open(JX);
  const check = () => page.find('.dial-check').text();
  expect(check()).toBe('30 clicks per turn. From fine to coarse: 1.0.0, 1.0.1, 1.0.2, 1.9.0, 1.9.1');
  await page.find('#g-numbers-backwards').setValue(false);
  expect(check()).toContain('1.0.0, 1.0.1, 1.0.2, 1.1.0, 1.1.1');
  form.clicksPerNumber = '10';
  await nextTick();
  expect(check()).toBe('100 clicks per turn. From fine to coarse: 1.0.0, 1.0.1, 1.0.9, 1.1.0, 1.1.1');
  Object.assign(form, { dialStyle: 'turns', clicksPerTurn: '60' });
  await nextTick();
  expect(check()).toBe('From fine to coarse: 1.00, 1.01, 1.59, 2.00, 2.01');
  form.clicksPerTurn = '';
  await nextTick();
  expect(page.find('.dial-check').exists()).toBe(false);
});

it('GRIND-DIAL-12, 13: says what was read under each setting, or the limit', async () => {
  const { page, form } = open({ dialStyle: 'turns', clicksPerTurn: '60', startRows: [{ target: 'espresso', setting: '1.1' }] });
  const under = (id: string) => page.find(`#${id}`).element.nextElementSibling?.textContent;
  await page.find('#g-min').setValue('2.4');
  await page.find('#g-max').setValue('3,75');
  await page.find('#g-starting').setValue('2');
  expect(under('g-min')).toBe('2 turns, 4 clicks');
  expect(under('g-max')).toBe('Clicks go from 0 to 59');
  expect(under('g-starting')).toBe('2 turns, 0 clicks');
  expect(page.find('.start-row').text()).toContain('1 turn, 1 click');
  Object.assign(form, JX, { startingSetting: '1.9.1' });
  await nextTick();
  expect(under('g-starting')).toBe('1 turn, number 9, 1 click');
});

it('GRIND-DIAL-13: once Save is pressed, a limit error shows once', async () => {
  const { page, form } = open({ dialStyle: 'turns', clicksPerTurn: '60', settingMin: '1', settingMax: '2.75', startingSetting: '1.60' });
  await page.setProps({ errors: parseGrinderForm(form).errors, showErrors: true });
  expect(page.findAll('.field-error').map((e) => e.text())).toEqual(['To: Clicks go from 0 to 59', 'Clicks go from 0 to 59']);
});

it('GRIND-DIAL-15, 17: the usual adjustment is in clicks with turns, and a plain number has no reading line', async () => {
  const { page } = open({ startingSetting: '2.4' });
  const usual = () => page.find('label[for="g-usual"]').text();
  expect(usual()).toBe('Usual adjustment');
  expect(page.text()).not.toContain('2 turns, 4 clicks');
  await page.find('#g-dial-style').setValue('turns');
  expect(usual()).toBe('Usual adjustment (clicks)');
});
