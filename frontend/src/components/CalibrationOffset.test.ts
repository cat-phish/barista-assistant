import { mount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import { reactive, ref } from 'vue';
import type { LearnedOffset } from '../api/grinders';
import type { GrinderForm } from '../lib/equipment';
import CalibrationOffset from './CalibrationOffset.vue';

const ai = ref(true);
vi.mock('../composables/useAiAvailable', () => ({ useAiAvailable: () => ai }));
beforeEach(() => {
  ai.value = true;
});

type Offset = Pick<GrinderForm, 'offsetMode' | 'offsetValue'>;
const learned = (offset: number | null, brews = 3): LearnedOffset => ({ offset, brews, rows: [] });
const NOTICE = 'This changes suggestions for everyone in this workspace who uses this grinder.';
function show(found: LearnedOffset | null = learned(6), start: Offset = { offsetMode: 'learned', offsetValue: '' }, more: { turns?: boolean; error?: string } = {}) {
  const form = reactive({ ...start });
  const page = mount(CalibrationOffset, { props: { modelValue: form, learned: found, turns: true, showErrors: true, ...more } });
  const button = (name: string) => page.findAll('button').find((b) => b.text() === name);
  return { form, page, button };
}

it('GRINDER-DATA-26: says how far the grinder is from typical', () => {
  const said = (found: LearnedOffset | null, turns = true) => {
    const line = show(found, undefined, { turns }).page.find('.learned');
    return line.exists() ? line.text() : null;
  };
  const from = 'well-rated brews by everyone in this workspace.';
  expect(said(learned(6))).toBe(`Your grinder runs about 6 clicks coarser than typical, from 3 ${from}`);
  expect(said(learned(-1, 12))).toBe(`Your grinder runs about 1 click finer than typical, from 12 ${from}`);
  expect(said(learned(-2.5), false)).toBe(`Your grinder runs about 2.5 finer than typical, from 3 ${from}`);
  expect(said(learned(0))).toBe(`Your grinder runs about the same as typical, from 3 ${from}`);
  expect(said(learned(null, 0))).toMatch(/^Not learned yet/);
  expect(said(null)).toBeNull();
});

it('GRINDER-DATA-28: typing uses that one, and Use the learned one goes back', async () => {
  const { form, page, button } = show();
  expect(page.text()).toContain(NOTICE);
  expect(button('Use the learned one')).toBeUndefined();
  await page.find('input').setValue('-4');
  expect(form).toEqual({ offsetMode: 'typed', offsetValue: '-4' });
  await button('Use the learned one')!.trigger('click');
  expect(form).toEqual({ offsetMode: 'learned', offsetValue: '' });
  await page.find('input').setValue('3');
  await page.find('input').setValue(' ');
  expect(form.offsetMode).toBe('learned');
});

it('GRINDER-DATA-28: it can be turned off, and on again', async () => {
  const { form, page, button } = show(learned(6), { offsetMode: 'typed', offsetValue: '+4' });
  await button('Turn off')!.trigger('click');
  expect(form).toEqual({ offsetMode: 'off', offsetValue: '' });
  expect(page.find('.off').exists()).toBe(true);
  expect(button('Turn off')).toBeUndefined();
  await button('Use the learned one')!.trigger('click');
  expect(form.offsetMode).toBe('learned');
  expect(page.find('.off').exists()).toBe(false);
});

it('shows what is wrong with a typed one', () => {
  const { page } = show(learned(6), { offsetMode: 'typed', offsetValue: 'x' }, { error: 'Enter a number' });
  expect(page.find('.field-error').text()).toBe('Enter a number');
  expect(page.find('input').attributes('aria-invalid')).toBe('true');
});

it('without a model only the sentence shows, since only suggestions use the offset', () => {
  ai.value = false;
  const { page } = show();
  expect(page.find('.learned').exists()).toBe(true);
  expect(page.find('input').exists()).toBe(false);
  expect(page.find('button').exists()).toBe(false);
  expect(page.text()).not.toContain('suggestions');
});
