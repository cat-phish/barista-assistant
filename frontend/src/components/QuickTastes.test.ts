import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import type { QuickTaste } from '../lib/quickTastes';
import QuickTastes from './QuickTastes.vue';

function open(picked: QuickTaste[] = []) {
  const page = mount(QuickTastes, { props: { modelValue: picked, 'onUpdate:modelValue': (v: QuickTaste[]) => page.setProps({ modelValue: v }) } });
  const tap = (label: string) => page.findAll('button').find((b) => b.text() === label)!.trigger('click');
  const pressed = () => page.findAll('button[aria-pressed="true"]').map((b) => b.text());
  return { page, tap, pressed };
}

it('EASY-MODE-24: shows Just right and the four pairs, too much first', () => {
  const { page, pressed } = open();
  expect(page.findAll('button').map((b) => b.text())).toEqual([
    'Just right', 'Too sour / acidic', 'Not acidic enough', 'Too bitter', 'Not bitter enough', 'Too sweet', 'Not sweet enough', 'Too strong', 'Too weak',
  ]);
  expect(page.findAll('button').every((b) => b.attributes('aria-pressed') === 'false' && b.attributes('type') === 'button')).toBe(true);
  expect(pressed()).toEqual([]);
});

it('EASY-MODE-24: each pair is a switch: one side clears the other, and a second tap clears it', async () => {
  const { tap, pressed } = open();
  await tap('Too weak');
  await tap('Too bitter');
  expect(pressed()).toEqual(['Too bitter', 'Too weak']);
  await tap('Not bitter enough');
  expect(pressed()).toEqual(['Not bitter enough', 'Too weak']);
  await tap('Not bitter enough');
  expect(pressed()).toEqual(['Too weak']);
});

it('EASY-MODE-24: Just right clears the pairs, and picking one clears Just right', async () => {
  const { page, tap, pressed } = open(['too_sour', 'too_sweet']);
  await tap('Just right');
  expect(pressed()).toEqual(['Just right']);
  await tap('Too strong');
  expect(pressed()).toEqual(['Too strong']);
  await tap('Just right');
  await tap('Just right');
  expect(page.props('modelValue')).toEqual([]);
});
