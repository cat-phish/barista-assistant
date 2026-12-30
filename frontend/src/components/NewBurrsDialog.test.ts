import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import type { NewBurrs } from '../api/grinders';
import type { Grinder } from '../api/types';
import NewBurrsDialog from './NewBurrsDialog.vue';

const DF64 = { id: 'g', name: 'DF64', burrType: 'flat', burrSizeMm: 64, archivedAt: null } as unknown as Grinder;

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

async function open(answer: (body: NewBurrs) => Promise<unknown> = async () => {}, grinder = DF64) {
  const save = vi.fn(answer);
  const page = mount(NewBurrsDialog, { props: { open: false, grinder, save } });
  await page.setProps({ open: true });
  return {
    page, save,
    set: (id: string, value: string | boolean) => page.find(`#new-burrs-${id}`).setValue(value),
    name: () => (page.find('#new-burrs-name').element as HTMLInputElement).value,
    submit: async () => {
      await page.find('form').trigger('submit');
      await flushPromises();
    },
  };
}

it('GRINDER-DATA-40, 41, 43: suggests a name, starts on the old burrs and archives the old entry', async () => {
  const { page, save, set, name, submit } = await open();
  expect(name()).toBe('');
  await set('burrs', ' SSP MP ');
  expect(name()).toBe('DF64 (SSP MP)');
  await submit();
  expect(save).toHaveBeenCalledWith({ name: 'DF64 (SSP MP)', burrType: 'flat', burrSizeMm: 64, archiveOld: true });
  expect(page.emitted('done')).toHaveLength(1);
});

it('GRINDER-DATA-40: a name you typed stays when the burrs\' name changes', async () => {
  const { save, set, name, submit } = await open();
  await set('burrs', 'SSP');
  await set('name', 'DF64 filter');
  await set('burrs', 'SSP MP');
  expect(name()).toBe('DF64 filter');
  await set('type', '');
  await set('size', '');
  await set('archive', false);
  await submit();
  expect(save).toHaveBeenCalledWith({ name: 'DF64 filter', burrType: null, burrSizeMm: null, archiveOld: false });
});

it('needs a name, of at most 100 characters and a burr size that exists', async () => {
  const { page, save, set, submit } = await open();
  await submit();
  expect(page.find('.field-error').text()).toBe('Required');
  await set('burrs', 'x'.repeat(100)); // the suggestion isn't cut by the box's own limit
  expect(page.find('.field-error').text()).toBe('Use at most 100 characters');
  await set('burrs', 'SSP');
  await set('size', '5');
  expect(page.find('.field-error').text()).toBe('Must be at least 10');
  await submit();
  expect(save).not.toHaveBeenCalled();
});

it('GRINDER-DATA-40: a taken name is an error on its box, until it is changed', async () => {
  const { page, set, submit } = await open(async () => { throw new ApiError(409, 'A grinder with that name already exists', { error: '' }); });
  await set('burrs', 'SSP');
  await submit();
  expect(page.find('#new-burrs-name').attributes('aria-invalid')).toBe('true');
  expect(page.find('.field-error').text()).toBe('A grinder with that name already exists');
  expect(page.emitted('done')).toBeUndefined();
  await set('name', 'DF64 SSP');
  expect(page.find('.field-error').exists()).toBe(false);
});

it('any other failure is said under the form, and opening it again starts over', async () => {
  const { page, set, name, submit } = await open(async () => { throw new ApiError(0, "Can't reach the server"); });
  await set('burrs', 'SSP');
  await submit();
  expect(page.find('.form-error').text()).toBe("Can't reach the server");
  await page.setProps({ open: false });
  await page.setProps({ open: true });
  expect(name()).toBe('');
  expect(page.find('.form-error').exists()).toBe(false);
});

it('an archived grinder isn\'t asked about archiving', async () => {
  const { page } = await open(undefined, { ...DF64, archivedAt: '2026-12-01T00:00:00.000Z' });
  expect(page.find('#new-burrs-archive').exists()).toBe(false);
});
