import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import type { MethodKind } from '../api/types';
import { brewerForm } from '../lib/equipment';
import BrewerFields from './BrewerFields.vue';

it.each([
  ['filter', true],
  ['espresso', false],
  ['stovetop', false],
  ['other', false],
] as [MethodKind, boolean][])('SCALE-START-10: a %s brewer has a start trigger: %s', async (kind, has) => {
  const form = { ...brewerForm(), name: 'OXO', kind };
  const page = mount(BrewerFields, { props: { modelValue: form, idPrefix: 'b', showErrors: false, methods: [] } });
  const select = page.find('#b-start-trigger');
  expect(select.exists()).toBe(has);
  if (!has) return;
  expect(select.findAll('option').map((o) => o.text())).toEqual(['Use default', 'Start button', 'Weight rises', 'Weight drops', 'Either']);
  await select.setValue('lift');
  expect(form.startTrigger).toBe('lift');
});
