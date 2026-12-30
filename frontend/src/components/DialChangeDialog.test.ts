import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import type { DialChoice, DialPreview, UnreadableSetting } from '../api/grinders';
import type { Grinder } from '../api/types';
import { type Dial, PLAIN_DIAL } from '../lib/grindDial';
import DialChangeDialog from './DialChangeDialog.vue';

const K6: Dial = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 };
const grinder = (dial: Dial) => ({ id: 'g', name: 'K6', ...dial, usualAdjustment: 0.03, offsetValue: 0.05 }) as unknown as Grinder;
const preview = (change: Partial<DialPreview> = {}): DialPreview => ({
  counts: { brews: 12, recipes: 1, startingPoints: 0, experiments: 0 }, examples: [{ before: 2.42, after: 162 }], unreadable: [], emptied: 0, oneDecimal: null, high: [], mayApply: true, ...change,
});
const stuck = (change: Partial<UnreadableSetting>): UnreadableSetting => ({ kind: 'brew', id: 'b1', name: 'Onyx Guji', day: '2026-10-12', setting: 2.75, blocks: false, ...change });

beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

async function open(load: (choice: DialChoice) => Promise<DialPreview>, { from = PLAIN_DIAL, to = K6, askUsual = false, dropsOffset = false }: { from?: Dial; to?: Dial; askUsual?: boolean; dropsOffset?: boolean } = {}) {
  const save = vi.fn().mockResolvedValue(undefined);
  const page = mount(DialChangeDialog, { props: { open: false, grinder: grinder(from), dial: to, askUsual, dropsOffset, load, save }, global: { stubs: { RouterLink: RouterLinkStub } } });
  await page.setProps({ open: true });
  await flushPromises();
  const button = () => page.find('.actions button');
  const pick = async (value: string) => {
    await page.find(`input[value="${value}"]`).setValue();
    await flushPromises();
  };
  const understand = () => page.findAll('label').find((l) => l.text() === 'I understand');
  return { page, save, button, pick, understand, blocked: () => button().attributes('disabled') !== undefined };
}

it('GRIND-DIAL-20, 21, 34: reading old settings needs the red button and I understand', async () => {
  const { page, save, button, understand, blocked } = await open(async () => preview());
  expect(page.text()).toContain('12 brews, 1 recipe');
  expect(page.text()).toContain('Read old settings as turns and clicks');
  expect(page.findAll('.examples li').map((l) => l.text())).toEqual(['2.42 → 2.42 (162 clicks)']);
  expect(button().classes()).toContain('btn-danger');
  expect(blocked()).toBe(true);
  await understand()!.find('input').setValue(true);
  expect(blocked()).toBe(false);
  await button().trigger('click');
  expect(save).toHaveBeenCalledWith({ oldSettings: 'read', oneDecimal: 'tens' });
});

it('GRIND-DIAL-20, 34: total clicks need neither, and choosing again unticks I understand', async () => {
  const load = vi.fn(async (c: DialChoice) => preview({ examples: [{ before: 162, after: c.oldSettings === 'totals' ? 162 : 1 }] }));
  const { page, save, button, pick, understand, blocked } = await open(load);
  await understand()!.find('input').setValue(true);
  await pick('totals');
  expect(page.findAll('.examples li').map((l) => l.text())).toEqual(['162 → 2.42 (162 clicks)']);
  expect(understand()).toBeUndefined();
  expect(button().classes()).not.toContain('btn-danger');
  expect(blocked()).toBe(false);
  await button().trigger('click');
  expect(save).toHaveBeenCalledWith({ oldSettings: 'totals' });
  await pick('read');
  expect(blocked()).toBe(true);
});

it('GRIND-DIAL-22: back to a plain number only keeps the total clicks', async () => {
  const load = vi.fn(async () => preview({ examples: [{ before: 162, after: 162 }] }));
  const { page, blocked } = await open(load, { from: K6, to: PLAIN_DIAL });
  expect(load.mock.calls).toEqual([[{ oldSettings: 'totals' }]]);
  expect(page.find('input[type="radio"]').exists()).toBe(false);
  expect(page.text()).toContain('Keep the total clicks');
  expect(page.find('.examples').text()).toBe('2.42 → 162');
  expect(blocked()).toBe(false);
});

it('GRIND-DIAL-24, 39: lists what stays an old setting, and refuses while a setting blocks', async () => {
  let unreadable = [stuck({}), stuck({ kind: 'startingPoint', id: null, name: 'filter cold_brew', day: null })];
  const { page, pick, understand, blocked } = await open(async () => preview({ unreadable, emptied: 2 }));
  expect(page.findAll('.left-alone li').map((l) => l.text())).toEqual(['2.75: Brew of Onyx Guji, Oct 12', '2.75: Starting point for cold brew']);
  expect(page.findComponent(RouterLinkStub).props('to')).toEqual({ name: 'journal-entry', params: { id: 'b1' } });
  expect(page.text()).toContain('2 settings on AI suggestions and chat cards can\'t be read');
  await understand()!.find('input').setValue(true);
  expect(blocked()).toBe(false);

  unreadable = [stuck({ kind: 'recipe', id: 'r1', name: 'House', day: null, setting: 200, blocks: true })];
  await pick('totals');
  await pick('read');
  expect(page.findAll('.blocking li').map((l) => l.text())).toEqual(['200: Recipe House']);
  expect(understand()).toBeUndefined();
  expect(blocked()).toBe(true);
});

it('GRIND-DIAL-41: lists what comes out above 10 turns with its brew, and still saves', async () => {
  const { page, understand, blocked } = await open(async () => preview({ high: [{ ...stuck({ setting: 162 }), after: 9720 }] }));
  expect(page.text()).toContain('above 10 turns');
  expect(page.findAll('.high li').map((l) => l.text())).toEqual(['162 → 162.00 (9720 clicks): Brew of Onyx Guji, Oct 12']);
  await understand()!.find('input').setValue(true);
  expect(blocked()).toBe(false);
  expect((await open(async () => preview())).page.text()).not.toContain('above 10 turns');
});

it('GRIND-DIAL-33: asks what an old 2.4 means only when it applies, starting on 40', async () => {
  const load = vi.fn(async (_: DialChoice) => preview({ oneDecimal: { setting: 2.4, tens: 160, units: 124 } }));
  const { page, pick } = await open(load);
  expect(page.text()).toContain('Your old 2.4 means:');
  expect((page.find('input[value="tens"]').element as HTMLInputElement).checked).toBe(true);
  expect(page.text()).toContain('2 turns, 40 clicks');
  expect(page.text()).toContain('2 turns, 4 clicks');
  await pick('units');
  expect(load).toHaveBeenLastCalledWith({ oldSettings: 'read', oneDecimal: 'units' });
  const without = await open(async () => preview());
  expect(without.page.find('input[value="tens"]').exists()).toBe(false);
});

it('GRIND-DIAL-25: asks for the usual adjustment in whole clicks, or clears it', async () => {
  const { page, save, button, pick, blocked } = await open(async () => preview(), { askUsual: true });
  await pick('totals');
  expect(page.text()).toContain('It was 0.03 on the old dial');
  await page.find('#dial-usual').setValue('0.5');
  expect(blocked()).toBe(true);
  await page.find('#dial-usual').setValue('3');
  await button().trigger('click');
  expect(save).toHaveBeenLastCalledWith({ oldSettings: 'totals', usualAdjustment: 3 });
  await page.find('#dial-usual').setValue('');
  await button().trigger('click');
  expect(save).toHaveBeenLastCalledWith({ oldSettings: 'totals', usualAdjustment: null });
});

it('GRINDER-DATA-28: says that a typed offset from a plain number is not kept', async () => {
  expect((await open(async () => preview())).page.text()).not.toContain('calibration offset');
  const { page } = await open(async () => preview(), { dropsOffset: true });
  expect(page.text()).toContain('typed calibration offset of +0.05 is from the old dial, so it goes back to the learned one');
});

it('GRIND-DIAL-26: a barista who may not rewrite the settings is told an owner has to', async () => {
  const { page, understand, blocked } = await open(async () => preview({ mayApply: false }));
  expect(page.text()).toContain('an owner has to do this');
  expect(understand()).toBeUndefined();
  expect(blocked()).toBe(true);
});

it('a preview that fails to load shows why and can\'t be confirmed', async () => {
  const { page, blocked } = await open(async () => { throw new ApiError(0, "Can't reach the server"); });
  expect(page.find('[role="alert"]').text()).toBe("Can't reach the server");
  expect(blocked()).toBe(true);
});

it('a refused save shows why, with a new preview', async () => {
  const load = vi.fn(async () => preview());
  const { page, save, button, pick } = await open(load);
  await pick('totals');
  save.mockRejectedValue(new ApiError(409, 'A grinder with that name already exists'));
  await button().trigger('click');
  await flushPromises();
  expect(page.find('[role="alert"]').text()).toBe('A grinder with that name already exists');
  expect(load).toHaveBeenCalledTimes(3);
});
