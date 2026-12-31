import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it } from 'vitest';
import { reactive } from 'vue';
import type { Guest } from '../api/types';
import EasyUntimed from './EasyUntimed.vue';

beforeEach(() => setActivePinia(createPinia()));

function open(props: { steep?: boolean; saving?: boolean; error?: string } = {}, forMe = true) {
  const picks = reactive({ time: '', stars: null, tastes: [], forWho: { forGuests: !forMe, forMe, guestIds: [], unnamedGuests: 0 } });
  const page = mount(EasyUntimed, { props: { modelValue: picks, steep: false, drinkTasting: false, guests: [{ id: 'sam', name: 'Sam', archivedAt: null } as unknown as Guest], saving: false, error: '', ...props } });
  return { page, picks, done: () => page.get('form').trigger('submit') };
}

it('EASY-MODE-46: the time starts empty and is needed, stars and tastes are not', async () => {
  const { page, picks, done } = open();
  const time = page.get<HTMLInputElement>('#easy-time');
  expect([time.element.value, time.attributes('aria-required')]).toEqual(['', 'true']);
  expect(page.get('label[for="easy-time"]').text()).toBe('Time*');
  expect(page.find('.field-error').exists()).toBe(false);
  await done();
  expect(page.get('.field-error').text()).toContain('Use m:ss');
  expect(time.attributes('aria-invalid')).toBe('true');
  expect(page.emitted('save')).toBeUndefined();
  await time.setValue('2:50');
  expect(page.find('.field-error').exists()).toBe(false);
  await done();
  expect(page.emitted('save')).toHaveLength(1);
  expect(picks).toMatchObject({ time: '2:50', stars: null, tastes: [] });
});

it('EASY-MODE-46: a cold brew asks for the steep time', () => {
  expect(open({ steep: true }).page.get('label[for="easy-time"]').text()).toBe('Steep time*');
});

it("EASY-MODE-46, 48: a brew for nobody isn't saved", async () => {
  const { page, done } = open({}, false);
  await page.get('#easy-time').setValue('2:50');
  await done();
  expect(page.emitted('save')).toBeUndefined();
});

it('EASY-MODE-47: has Back to setup in place of Not now and Undo, and a failed save says so', async () => {
  const { page } = open({ error: 'The database is down' });
  expect(page.findAll('.btn').map((b) => b.text())).toEqual(['Try again', 'Back to setup']);
  expect(page.get('[role="alert"]').text()).toBe('Not saved yet. The database is down');
  await page.findAll('.btn')[1]!.trigger('click');
  expect(page.emitted('back')).toHaveLength(1);
  const saving = open({ saving: true }).page;
  expect(saving.findAll('.btn').every((b) => b.attributes('disabled') !== undefined)).toBe(true);
});
