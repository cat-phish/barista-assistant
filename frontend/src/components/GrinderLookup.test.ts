import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { ApiError } from '../api/client';
import type { GrinderLookup as Result } from '../api/grinders';
import type { Grinder } from '../api/types';
import { grinderForm } from '../lib/equipment';
import { PLAIN_DIAL } from '../lib/grindDial';
import GrinderLookup from './GrinderLookup.vue';

const url = 'https://www.example.com/k6/';
const nothing: Result = { specs: {}, typical: [], sources: [url], error: null };
const turns = (n: number, clicks: number | null = null) => ({ turns: n, numbers: null, clicks, number: null });
const K6: Result = {
  ...nothing,
  specs: { burrSizeMm: { value: 48, url } },
  typical: [{ method: 'filter', style: null, published: { from: turns(1, 30), to: turns(2) }, url }],
};
const run = vi.fn<() => Promise<Result>>();
beforeEach(() => run.mockReset().mockResolvedValue(K6));

function show() {
  const form = reactive(grinderForm({ name: 'K6', ...PLAIN_DIAL } as Grinder));
  const page = mount(GrinderLookup, { props: { modelValue: form, name: 'K6', run } });
  const button = () => page.find<HTMLButtonElement>('button');
  const lookUp = async () => {
    await button().trigger('click');
    await flushPromises();
  };
  const uses = () => page.findAll('li button');
  return { form, page, button, lookUp, uses };
}

it('GRINDER-DATA-1, 12: runs only when asked, and says so while it does', async () => {
  let answer: (result: Result) => void = () => {};
  run.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { page, button } = show();
  expect(run).not.toHaveBeenCalled();
  expect(button().text()).toBe('Look up this grinder');
  await button().trigger('click');
  expect(button().text()).toBe('Looking it up…');
  expect(button().element.disabled).toBe(true);
  answer(K6);
  await flushPromises();
  expect(button().text()).toBe('Look up this grinder');
  expect(page.findAll('li button')).toHaveLength(1);
});

it('GRINDER-DATA-7, 10: Use fills in the form, and a range gets it once the clicks per turn are there', async () => {
  const { form, page, lookUp, uses } = show();
  await lookUp();
  expect(form).toEqual(grinderForm({ name: 'K6', ...PLAIN_DIAL } as Grinder));
  expect(uses().map((b) => b.attributes('aria-label'))).toEqual(['Use Burr size: 48 mm']);
  expect(page.text()).toContain('Set the clicks per turn first.');
  expect(page.find('li a').attributes()).toMatchObject({ href: url, target: '_blank', rel: 'noopener noreferrer' });
  await uses()[0]!.trigger('click');
  expect(form.burrSizeMm).toBe('48');
  expect(uses()).toHaveLength(0);
  Object.assign(form, { dialStyle: 'turns', clicksPerTurn: '60' });
  await nextTick();
  await uses()[0]!.trigger('click');
  expect(form.typicalRows).toEqual([{ target: 'filter', from: '1.30', to: '2.00', url }]);
  expect(page.text()).toContain('Nothing to add');
  // The dial changes afterwards: still the same place on it.
  form.clicksPerTurn = '100';
  await nextTick();
  expect(form.typicalRows[0]).toMatchObject({ from: '1.30', to: '2.00' });
  form.dialStyle = 'plain';
  await nextTick();
  expect(form.typicalRows).toEqual([]);
  expect(page.text()).toContain('Set the clicks per turn first.');
});

it('GRINDER-DATA-14: nothing found says so, with the pages it looked at', async () => {
  run.mockResolvedValue(nothing);
  const { page, lookUp } = show();
  await lookUp();
  expect(page.text()).toContain('Nothing found for this grinder. You can type its settings yourself.');
  expect(page.find('.sources a').text()).toBe('example.com/k6');
});

it.each([
  [403, 'Looking grinders up on the web is turned off for this workspace (Settings → AI)'],
  [429, "You've reached today's AI limit"],
  [502, "The web lookup didn't work. Try again shortly."],
  [503, 'The web lookup is temporarily unavailable. Try again shortly.'],
  [504, 'This took too long. Try again.'],
])('GRINDER-DATA-12, 13: a %i shows its message and leaves the form alone', async (status, message) => {
  run.mockRejectedValue(new ApiError(status, message));
  const { form, page, button, lookUp } = show();
  await lookUp();
  expect(page.find('[role="alert"]').text()).toBe(message);
  expect(button().element.disabled).toBe(false);
  expect(form).toEqual(grinderForm({ name: 'K6', ...PLAIN_DIAL } as Grinder));
  // Gone at the next try.
  run.mockResolvedValue(K6);
  await lookUp();
  expect(page.find('[role="alert"]').exists()).toBe(false);
});

it('GRINDER-DATA-13: a failed search says why, not that nothing was found', async () => {
  const error = "The web lookup didn't work: the AI provider or model may not support web search.";
  run.mockResolvedValue({ ...nothing, sources: [], error });
  const { page, lookUp } = show();
  await lookUp();
  expect(page.find('[role="alert"]').text()).toBe(error);
  expect(page.text()).not.toContain('Nothing found');
});
