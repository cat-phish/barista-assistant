import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import BrewMoreOptions from './BrewMoreOptions.vue';

it('EASY-MODE-9, 11: closed to start, opens on a tap or on an error inside, and closes only without one', async () => {
  const wrapper = mount(BrewMoreOptions, { props: { blocked: false }, slots: { default: '<input id="inside" />' } });
  const button = wrapper.get('button');
  const open = () => [button.attributes('aria-expanded'), wrapper.find('#inside').exists()];
  expect(open()).toEqual(['false', false]);
  await button.trigger('click');
  expect(open()).toEqual(['true', true]);
  await button.trigger('click');
  expect(open()).toEqual(['false', false]);
  await wrapper.setProps({ blocked: true });
  expect(open()).toEqual(['true', true]);
  await button.trigger('click');
  expect(open()).toEqual(['true', true]);
  await wrapper.setProps({ blocked: false });
  expect(open()).toEqual(['true', true]);
  await button.trigger('click');
  expect(open()).toEqual(['false', false]);
});
