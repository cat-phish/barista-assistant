import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import { reactive } from 'vue';
import type { TypicalRow } from '../lib/equipment';
import { type Dial, PLAIN_DIAL } from '../lib/grindDial';
import { START_TARGETS } from '../lib/grinderStart';
import TypicalSettings from './TypicalSettings.vue';

const url = 'https://www.example.com/c40/';
const row = (change: Partial<TypicalRow> = {}): TypicalRow => ({ target: 'filter', from: '22', to: '28', url: null, ...change });
function show(rows: TypicalRow[], dial: Dial | null = PLAIN_DIAL, errors: Record<number, string> = {}) {
  const list = reactive(rows);
  return { list, page: mount(TypicalSettings, { props: { modelValue: list, dial, errors, showErrors: true } }) };
}

// Nothing here asks for a model: there is no store to ask.
it('GRINDER-DATA-16: rows are added and removed, each method and style once', async () => {
  const { list, page } = show([row()]);
  await page.findAll('button').at(-1)!.trigger('click');
  expect(list).toEqual([row(), row({ target: 'filter/pour_over', from: '', to: '' })]);
  const options = page.findAll('.typical-row')[1]!.findAll('option');
  expect(options.filter((o) => o.attributes('disabled') !== undefined).map((o) => o.text())).toEqual(['Filter (all styles)']);
  await page.find('[aria-label="Remove typical setting 1"]').trigger('click');
  expect(list.map((r) => r.target)).toEqual(['filter/pour_over']);
});

it('no row can be added once every method and style has one', () => {
  const { page } = show(START_TARGETS.flatMap((m) => m.targets).map((t) => row({ target: t.key })));
  expect(page.findAll('button').at(-1)!.attributes('disabled')).toBeDefined();
});

it('GRINDER-DATA-17: a row keeps its link until its numbers are changed', async () => {
  const { list, page } = show([row({ url })]);
  const link = () => page.find('a');
  expect(link().attributes()).toMatchObject({ href: url, target: '_blank', rel: 'noopener noreferrer' });
  expect(link().text()).toBe('example.com/c40');
  await page.find('select').setValue('filter/immersion');
  expect(list[0]!.url).toBe(url);
  await page.findAll('input')[1]!.setValue('29');
  expect(list[0]).toEqual(row({ target: 'filter/immersion', to: '29' }));
  expect(link().exists()).toBe(false);
});

it('GRINDER-DATA-17: on a dial with turns it says what was read, or the error once there is one', () => {
  const K6: Dial = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 };
  const { page } = show([row({ from: '2.4', to: '2.42' }), row({ target: 'espresso', from: '1.10', to: '1.5' })], K6, { 1: 'Too low' });
  const [filter, espresso] = page.findAll('.typical-row').map((r) => r.text());
  expect(filter).toContain('2 turns, 4 clicks');
  expect(filter).toContain('2 turns, 42 clicks');
  expect(espresso).toContain('Too low');
  expect(espresso).not.toContain('1 turn');
});
