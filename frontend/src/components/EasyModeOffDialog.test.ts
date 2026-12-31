import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import type { QuickTasteCounts } from '../api/auth';
import { ApiError } from '../api/client';
import EasyModeOffDialog from './EasyModeOffDialog.vue';

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

async function open(counts: QuickTasteCounts | null = { brews: 12, wouldChange: 9 }, answer: () => Promise<void> = async () => undefined) {
  const turnOff = vi.fn(answer);
  const page = mount(EasyModeOffDialog, { props: { open: false, counts, countError: counts ? '' : "Can't reach the server", turnOff } });
  await page.setProps({ open: true });
  const box = (label: string) => page.findAll('label').find((l) => l.text() === label)?.find<HTMLInputElement>('input');
  const button = () => page.get('.actions button');
  return {
    page, turnOff, button,
    convert: () => box('Convert my quick tastes to scores'),
    understand: () => box('I understand'),
    blocked: () => button().attributes('disabled') !== undefined,
    press: async () => {
      await button().trigger('click');
      await flushPromises();
    },
  };
}

it('EASY-MODE-37: offers the conversion unticked, with the count, and turns off without it', async () => {
  const { page, turnOff, convert, understand, button, press } = await open();
  expect(convert()!.element.checked).toBe(false);
  expect(page.text()).toContain('12 brews with quick tastes');
  expect(page.text()).toContain('on 9 brews');
  expect(understand()).toBeUndefined();
  expect(button().classes()).not.toContain('btn-danger');
  await press();
  expect(turnOff).toHaveBeenCalledExactlyOnceWith(false);
  expect(page.emitted('done')).toHaveLength(1);
});

it('EASY-MODE-40: ticked, it needs I understand and the red button', async () => {
  const { page, turnOff, convert, understand, button, blocked, press } = await open();
  expect(page.text()).toContain("These scores are estimates. Later you can't tell them apart from scores you typed.");
  await convert()!.setValue(true);
  expect(button().classes()).toContain('btn-danger');
  expect(blocked()).toBe(true);
  await understand()!.setValue(true);
  expect(blocked()).toBe(false);
  // Unticking and ticking again asks again.
  await convert()!.setValue(false);
  expect(blocked()).toBe(false);
  await convert()!.setValue(true);
  expect(blocked()).toBe(true);
  await understand()!.setValue(true);
  await press();
  expect(turnOff).toHaveBeenCalledExactlyOnceWith(true);
});

it('a count that could not be loaded is said, and the conversion is not offered', async () => {
  const { page, turnOff, convert, press } = await open(null);
  expect(page.get('[role="alert"]').text()).toContain("Can't reach the server");
  expect(convert()).toBeUndefined();
  await press();
  expect(turnOff).toHaveBeenCalledExactlyOnceWith(false);
});

it('with no blank score to fill, the conversion is not offered', async () => {
  const { page, convert } = await open({ brews: 1, wouldChange: 0 });
  expect(page.text()).toContain('1 brew with quick tastes');
  expect(convert()).toBeUndefined();
});

it('EASY-MODE-41: without an answer from the server, it does not claim that nothing changed', async () => {
  const { page, press } = await open(undefined, async () => {
    throw new ApiError(0, "Can't reach the server");
  });
  await press();
  expect(page.get('[role="alert"]').text()).toBe("Can't reach the server");
});

it('EASY-MODE-41: a failure says nothing changed and keeps the dialog; it opens unticked again', async () => {
  const { page, convert, understand, press } = await open(undefined, async () => {
    throw new ApiError(500, 'Internal server error');
  });
  await convert()!.setValue(true);
  await understand()!.setValue(true);
  await press();
  expect(page.get('[role="alert"]').text()).toBe('Nothing was changed. Internal server error');
  expect(page.emitted('done')).toBeUndefined();
  await page.setProps({ open: false });
  await page.setProps({ open: true });
  expect(convert()!.element.checked).toBe(false);
  expect(page.find('[role="alert"]').exists()).toBe(false);
});
