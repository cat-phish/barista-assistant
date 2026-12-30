import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import ChatMarkdown from './ChatMarkdown.vue';

const show = (source: string, streaming = false) => mount(ChatMarkdown, { props: { source, streaming } }).text();

it('GRIND-DIAL-37: while a reply is written, a setting shows as clicks and never as the raw form', () => {
  const reply = 'Go to **[[grind 34 | 1Zpresso JX]]** now.';
  for (let end = 1; end <= reply.length; end++) expect(show(reply.slice(0, end), true)).not.toMatch(/\[|grind|\||1Z/);
  expect(show(reply, true)).toBe('Go to 34 clicks now.');
});

it('a saved reply is shown as it is', () => {
  expect(show('Stay at 1.9.1 (34 clicks) [')).toBe('Stay at 1.9.1 (34 clicks) [');
});
