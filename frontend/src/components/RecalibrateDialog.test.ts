import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import type { Recalibrate, Recalibration } from '../api/grinders';
import type { Grinder } from '../api/types';
import { type Dial, PLAIN_DIAL } from '../lib/grindDial';
import RecalibrateDialog from './RecalibrateDialog.vue';

const K6: Dial = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 };
const found = (change: Partial<Recalibration> = {}): Recalibration => ({
  counts: { brews: 12, othersBrews: 0, recipes: 2, startingPoints: 1, experiments: 0 }, examples: [{ before: 20, after: 17 }, { before: 18.5, after: 15.5 }], inTheWay: [], mayApply: true, ...change,
});

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

async function open(answer: (body: Recalibrate) => Promise<Recalibration> = async () => found(), dial: Dial = PLAIN_DIAL) {
  const run = vi.fn(answer);
  const page = mount(RecalibrateDialog, { props: { open: false, grinder: { id: 'g', name: 'K6', ...dial } as unknown as Grinder, run }, global: { stubs: { RouterLink: RouterLinkStub } } });
  await page.setProps({ open: true });
  const set = async (selector: string, value: string | boolean) => {
    await page.find(selector).setValue(value);
    await flushPromises();
  };
  const button = () => page.find('.actions button');
  return {
    page, run, set, button,
    shift: async (sign: '+' | '-', amount: string) => {
      await set(`input[value="${sign}"]`, true);
      await set('#recalibrate-amount', amount);
    },
    understand: () => page.findAll('label').find((l) => l.text() === 'I understand')?.find('input'),
    blocked: () => button().attributes('disabled') !== undefined,
  };
}

it('GRINDER-DATA-30: asks for + or − and an amount, and refuses zero', async () => {
  const { page, run, set, shift, blocked } = await open();
  await set('#recalibrate-amount', '3');
  expect(run).not.toHaveBeenCalled();
  await set('input[value="-"]', true);
  expect(run).toHaveBeenLastCalledWith({ shift: -3, from: null, to: null, includeRecipes: true, dryRun: true });
  await shift('+', '0,5');
  expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ shift: 0.5 }));
  run.mockClear();
  await set('#recalibrate-amount', '0');
  expect(page.find('.field-error').text()).toBe('Must be more than 0');
  expect(page.find('.examples').exists()).toBe(false);
  expect(run).not.toHaveBeenCalled();
  expect(blocked()).toBe(true);
});

it('GRINDER-DATA-30, 31: a dial with turns takes whole clicks, and shows settings its own way', async () => {
  const { page, run, set, shift } = await open(async () => found({ examples: [{ before: 162, after: 159 }] }), K6);
  await shift('-', '0.5');
  expect(run).not.toHaveBeenCalled();
  expect(page.find('label[for="recalibrate-amount"]').text()).toContain('clicks');
  await set('#recalibrate-amount', '3');
  expect(page.find('.examples').text()).toBe('An old setting of 2.42 is now 2.39');
});

it('GRINDER-DATA-31: says what it does, for everyone, and how many brews are other people\'s', async () => {
  let result = found({ counts: { brews: 12, othersBrews: 4, recipes: 2, startingPoints: 1, experiments: 0 } });
  const { page, set, shift } = await open(async () => result);
  expect(page.text()).toContain('This changes the saved settings for everyone in this workspace');
  await shift('-', '3');
  expect(page.findAll('.examples li').map((l) => l.text())).toEqual(['An old setting of 20 is now 17', 'An old setting of 18.5 is now 15.5']);
  expect(page.text()).toContain('12 brews, 2 recipes, 1 starting point');
  expect(page.text()).toContain('4 of the brews were made by other people');
  result = found({ counts: { brews: 1, othersBrews: 1, recipes: 0, startingPoints: 0, experiments: 0 } });
  await set('#recalibrate-amount', '2');
  expect(page.text()).toContain('1 of the brews was made by someone else');
  result = found();
  await set('#recalibrate-amount', '3');
  expect(page.text()).not.toContain('of the brews');
});

it('GRINDER-DATA-32, 33: sends the date range and whether recipes change too', async () => {
  const { page, run, set, shift, blocked } = await open();
  await shift('-', '3');
  await set('#recalibrate-from', '2026-12-01');
  await set('#recalibrate-to', '2026-12-31');
  await set('#recalibrate-recipes', false);
  expect(run).toHaveBeenLastCalledWith({ shift: -3, from: '2026-12-01', to: '2026-12-31', includeRecipes: false, dryRun: true });
  run.mockClear();
  await set('#recalibrate-to', '2026-11-30');
  expect(page.find('.field-error').text()).toContain("can't be before");
  expect(run).not.toHaveBeenCalled();
  expect(blocked()).toBe(true);
});

it('GRINDER-DATA-35: lists what is in the way, and can\'t be confirmed', async () => {
  const { page, shift, understand, blocked } = await open(async () => found({
    inTheWay: [{ kind: 'brew', id: 'b1', name: 'Onyx Guji', timestamp: '2026-10-12T12:00:00.000Z', setting: 2 }, { kind: 'startingSetting', id: null, name: null, timestamp: null, setting: 1 }],
  }));
  await shift('-', '3');
  expect(page.findAll('.in-the-way li').map((l) => l.text())).toEqual(['2: Brew of Onyx Guji, Oct 12', '1: Starting point']);
  expect(page.findComponent(RouterLinkStub).props('to')).toEqual({ name: 'journal-entry', params: { id: 'b1' } });
  expect(understand()).toBeUndefined();
  expect(blocked()).toBe(true);
});

it('GRINDER-DATA-36: needs the red button and I understand, which a changed amount unticks', async () => {
  const { page, run, set, shift, button, understand, blocked } = await open();
  await shift('-', '3');
  expect(button().classes()).toContain('btn-danger');
  expect(blocked()).toBe(true);
  await understand()!.setValue(true);
  expect(blocked()).toBe(false);
  await set('#recalibrate-amount', '4');
  expect(blocked()).toBe(true);
  await understand()!.setValue(true);
  await button().trigger('click');
  await flushPromises();
  expect(run).toHaveBeenLastCalledWith({ shift: -4, from: null, to: null, includeRecipes: true, dryRun: false });
  expect(page.emitted('done')).toHaveLength(1);
});

it('GRINDER-DATA-37: a barista who may not do it is told an owner has to', async () => {
  const { page, shift, understand, blocked } = await open(async () => found({ mayApply: false }));
  await shift('-', '3');
  expect(page.text()).toContain('an owner has to do this');
  expect(understand()).toBeUndefined();
  expect(blocked()).toBe(true);
});

it('nothing to change can\'t be confirmed', async () => {
  const { page, shift, understand, blocked } = await open(async () => found({ counts: { brews: 0, othersBrews: 0, recipes: 0, startingPoints: 0, experiments: 0 }, examples: [] }));
  await shift('-', '3');
  expect(page.text()).toContain('No saved settings to change');
  expect(understand()).toBeUndefined();
  expect(blocked()).toBe(true);
});

it('a failed preview shows why and can\'t be confirmed, also after one that worked', async () => {
  let fails = false;
  const { page, set, shift, understand, blocked } = await open(async () => {
    if (fails) throw new ApiError(0, "Can't reach the server");
    return found();
  });
  await shift('-', '3');
  await understand()!.setValue(true);
  fails = true;
  await set('#recalibrate-amount', '4');
  expect(page.find('[role="alert"]').text()).toBe("Can't reach the server");
  expect(page.find('.examples').exists()).toBe(false);
  expect(understand()).toBeUndefined();
  expect(blocked()).toBe(true);
});

it('a slow preview of an earlier amount is ignored', async () => {
  const waiting: Array<(r: Recalibration) => void> = [];
  const { page, set, shift, blocked } = await open(() => new Promise((resolve) => waiting.push(resolve)));
  await shift('-', '1');
  await set('#recalibrate-amount', '12');
  waiting[0]!(found());
  await flushPromises();
  expect(page.find('.examples').exists()).toBe(false);
  await set('#recalibrate-amount', '');
  waiting[1]!(found());
  await flushPromises();
  expect(page.find('.examples').exists()).toBe(false);
  expect(blocked()).toBe(true);
});

it('GRINDER-DATA-35, 37: a refused change shows why, with a new preview', async () => {
  let inTheWay: Recalibration['inTheWay'] = [];
  const { page, shift, button, understand } = await open(async (body) => {
    if (body.dryRun) return found({ inTheWay });
    inTheWay = [{ kind: 'brew', id: 'b1', name: 'Onyx Guji', timestamp: null, setting: 2 }]; // saved meanwhile
    throw new ApiError(409, 'Some settings would go below 0 or above 9999, so nothing was changed');
  });
  await shift('-', '3');
  await understand()!.setValue(true);
  await button().trigger('click');
  await flushPromises();
  expect(page.text()).toContain('so nothing was changed');
  expect(page.findAll('.in-the-way li')).toHaveLength(1);
  expect(page.emitted('done')).toBeUndefined();
});

it('opens empty again after a cancel', async () => {
  const { page, shift, blocked } = await open();
  await shift('-', '3');
  await page.setProps({ open: false });
  await page.setProps({ open: true });
  await flushPromises();
  expect((page.find('#recalibrate-amount').element as HTMLInputElement).value).toBe('');
  expect(page.find('.examples').exists()).toBe(false);
  expect(blocked()).toBe(true);
});

it('GRINDER-DATA-34: a typed offset stays, and the dialog says so', async () => {
  const { page } = await open();
  expect(page.text()).not.toContain('typed offset');
  const grinder = page.props('grinder');
  await page.setProps({ grinder: { ...grinder, offsetMode: 'typed', offsetValue: 6 } });
  expect(page.text()).toContain("Your typed offset stays at +6. Check that it's still right.");
  await page.setProps({ grinder: { ...grinder, offsetMode: 'typed', offsetValue: -2 } });
  expect(page.text()).toContain('stays at −2.');
});
