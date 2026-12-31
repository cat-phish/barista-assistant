import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { ApiError } from '../api/client';
import { type DialPreview, grindersApi } from '../api/grinders';
import { type AiConfig, workspacesApi } from '../api/workspaces';
import type { Grinder } from '../api/types';
import DialChangeDialog from '../components/DialChangeDialog.vue';
import NewBurrsDialog from '../components/NewBurrsDialog.vue';
import RecalibrateDialog from '../components/RecalibrateDialog.vue';
import { clearAiAvailableCache } from '../composables/useAiAvailable';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { useWorkspaceStore } from '../stores/workspace';
import GrinderFormView from './GrinderFormView.vue';

// The 1Zpresso JX, written as turns and clicks: 1.03 is 33 clicks.
const JX = {
  id: 'g', name: 'JX', dialStyle: 'turns', clicksPerTurn: 30, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false,
  settingMin: 33, settingMax: 63, stepSize: null, usualAdjustment: null, burrSizeMm: null, startingSetting: 34,
  startingPoints: [{ method: 'espresso', style: null, setting: 36 }], unavailableMethods: null, archivedAt: null,
} as unknown as Grinder;
let saved = JX;
const found: DialPreview = { counts: { brews: 1, recipes: 0, startingPoints: 2, experiments: 0 }, examples: [{ before: 33, after: 33 }], unreadable: [], emptied: 0, oneDecimal: null, high: [], mayApply: true };

const update = vi.spyOn(grindersApi, 'update');
const preview = vi.spyOn(grindersApi, 'dialPreview');
const usualMoves = vi.spyOn(grindersApi, 'usualMoves');
const offset = vi.spyOn(grindersApi, 'offset');
const aiConfig = vi.spyOn(workspacesApi, 'aiConfig');
beforeEach(() => {
  saved = JX;
  clearAiAvailableCache();
  aiConfig.mockReset().mockResolvedValue({ available: true } as AiConfig);
  preview.mockReset().mockResolvedValue(found);
  usualMoves.mockReset().mockResolvedValue({ usualMoves: [] });
  offset.mockReset().mockResolvedValue({ offset: null, brews: 0, rows: [] });
  setActivePinia(createPinia());
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
  workspaces.select('w1');
  vi.spyOn(grindersApi, 'list').mockImplementation(async () => ({ grinders: [saved] }));
  update.mockReset().mockResolvedValue({ grinder: JX });
});

async function edit() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:any(.*)*', name: 'grinders', component: { template: '<i />' } }] });
  const page = mount(GrinderFormView, { props: { id: 'g' }, global: { plugins: [router], stubs: { AppHeader: true, DeleteSection: true, DialChangeDialog: true, RecalibrateDialog: true, NewBurrsDialog: true } } });
  await flushPromises();
  const set = (id: string, value: string | boolean) => page.find(`#grinder-${id}`).setValue(value);
  const text = (id: string) => (page.find(`#grinder-${id}`).element as HTMLInputElement).value;
  const save = async () => {
    await page.find('form').trigger('submit');
    await flushPromises();
  };
  return { page, router, set, text, save };
}

it('GRIND-DIAL-19: a switch between the styles with turns rewrites the saved settings and keeps their clicks', async () => {
  const { set, text, save } = await edit();
  expect(text('min')).toBe('1.03');
  await set('dial-style', 'numbers');
  await set('numbers-per-turn', '10');
  await set('clicks-per-number', '3');
  expect(text('min')).toBe('1.1.0');
  await set('numbers-backwards', true);
  expect([text('min'), text('max'), text('starting')]).toEqual(['1.9.0', '2.9.0', '1.9.1']);
  await save();
  expect(update.mock.calls[0]?.[2]).toMatchObject({
    dialStyle: 'numbers', clicksPerTurn: 30, numbersBackwards: true, settingMin: 33, settingMax: 63, startingSetting: 34, startingPoints: [{ method: 'espresso', style: null, setting: 36 }],
  });
});

it('GRIND-DIAL-19, 20: any other dial leaves the settings as the saved dial wrote them', async () => {
  const { set, text } = await edit();
  await set('dial-style', 'numbers');
  await set('numbers-per-turn', '10');
  await set('clicks-per-number', '3');
  await set('starting', '2.0.0'); // typed here, so it's left alone from now on
  await set('clicks-per-number', '4');
  expect([text('min'), text('starting')]).toEqual(['1.03', '2.0.0']);
  await set('dial-style', 'turns');
  expect([text('min'), text('starting')]).toEqual(['1.03', '2.0.0']);
});

it('a name that is already in use says so', async () => {
  const { page, save } = await edit();
  update.mockRejectedValue(new ApiError(409, 'A grinder with that name already exists', { error: 'A grinder with that name already exists' }));
  await save();
  expect(page.find('[role="alert"]').text()).toBe('A grinder with that name already exists');
});

it('GRIND-DIAL-18: a new dial just saves when nothing holds a setting', async () => {
  saved = { ...JX, settingMin: null, settingMax: null, startingSetting: null, startingPoints: null };
  preview.mockResolvedValue({ ...found, examples: [] });
  const { page, set, save } = await edit();
  await set('clicks-per-turn', '40');
  await save();
  expect(preview.mock.calls).toEqual([['w1', 'g', expect.objectContaining({ clicksPerTurn: 40, oldSettings: 'totals' })]]);
  expect(update).toHaveBeenCalledOnce();
  expect(update.mock.calls[0]?.[2]).not.toHaveProperty('oldSettings');
  expect(page.findComponent(DialChangeDialog).props('open')).toBe(false);
});

it('GRIND-DIAL-20: a new dial with saved settings asks first, and sends only what was changed', async () => {
  const { page, set, save } = await edit();
  await set('clicks-per-turn', '40');
  await set('starting', '2.05');
  await save();
  expect(update).not.toHaveBeenCalled();
  const dialog = page.findComponent(DialChangeDialog);
  expect(dialog.props()).toMatchObject({ open: true, askUsual: false, dial: { dialStyle: 'turns', clicksPerTurn: 40 } });
  await dialog.props('save')({ oldSettings: 'read', oneDecimal: 'tens' });
  const sent = update.mock.calls[0]?.[2];
  expect(sent).toMatchObject({ clicksPerTurn: 40, startingSetting: 85, oldSettings: 'read', oneDecimal: 'tens' });
  for (const key of ['settingMin', 'settingMax', 'startingPoints']) expect(sent).not.toHaveProperty(key);
});

it('GRIND-DIAL-39: the dialog previews with the settings corrected in the same edit', async () => {
  const { page, set, save } = await edit();
  await set('clicks-per-turn', '40');
  await set('starting', '2.05');
  await save();
  // Whether anything is saved is asked without them, as the server does.
  expect(preview.mock.calls[0]?.[2]).toEqual({ dialStyle: 'turns', clicksPerTurn: 40, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false, oldSettings: 'totals' });
  await page.findComponent(DialChangeDialog).props('load')({ oldSettings: 'read' });
  const sent = JSON.parse(JSON.stringify(preview.mock.calls[1]?.[2]));
  expect(sent).toMatchObject({ clicksPerTurn: 40, startingSetting: 85, oldSettings: 'read' });
  for (const key of ['settingMin', 'startingPoints', 'typicalSettings', 'name']) expect(sent).not.toHaveProperty(key);
});

it('GRIND-DIAL-24: a saved range the new dial can\'t read doesn\'t stop the form before the dialog', async () => {
  saved = { ...JX, dialStyle: 'plain', clicksPerTurn: null, settingMin: 1, settingMax: 2.75, usualAdjustment: 0.03, startingPoints: null };
  const { page, set, save } = await edit();
  await set('dial-style', 'turns');
  await set('clicks-per-turn', '60');
  await save();
  expect(page.findComponent(DialChangeDialog).props()).toMatchObject({ open: true, askUsual: true });
});

it('a changed starting point can\'t be saved with unchanged ones still written the old way', async () => {
  saved = { ...JX, startingPoints: [{ method: 'espresso', style: null, setting: 36 }, { method: 'filter', style: null, setting: 66 }] };
  const { page, set, save } = await edit();
  await set('clicks-per-turn', '40');
  await page.findAll('.start-row input')[0]!.setValue('1.10');
  await save();
  expect(page.findComponent(DialChangeDialog).props('open')).toBe(false);
  expect(page.findAll('.start-row').map((r) => r.text().includes('save the new dial first'))).toEqual([false, true]);
});

it('a failed check of the saved settings saves nothing', async () => {
  preview.mockRejectedValue(new ApiError(0, "Can't reach the server"));
  const { page, set, save } = await edit();
  await set('clicks-per-turn', '40');
  await save();
  expect(page.find('[role="alert"]').text()).toBe("Can't reach the server");
  expect(update).not.toHaveBeenCalled();
});

it('USUAL-GRIND-5, 10: a line for each method under Usual adjustment, also with one typed', async () => {
  saved = { ...JX, usualAdjustment: 2 };
  usualMoves.mockResolvedValue({ usualMoves: [{ method: 'filter', move: 3, changes: 8 }, { method: 'espresso', move: 1, changes: 5 }, { method: 'other', move: 2, changes: 5 }] });
  const { page, set, text } = await edit();
  const field = page.find('#grinder-usual').element.parentElement!;
  expect(field.textContent).toContain('You usually move about 3 clicks for filter');
  expect(field.textContent).toContain('You usually move about 1 click for espresso');
  expect(field.textContent).toContain('You usually move about 2 clicks for other methods');
  expect(text('usual')).toBe('2');
  // They were learned on the saved dial.
  await set('clicks-per-turn', '40');
  expect(page.text()).not.toContain('You usually move');
});

it('USUAL-GRIND-5: a plain number has no unit', async () => {
  saved = { ...JX, dialStyle: 'plain', clicksPerTurn: null };
  usualMoves.mockResolvedValue({ usualMoves: [{ method: 'espresso', move: 0.5, changes: 5 }] });
  const { page } = await edit();
  expect(page.text()).toContain('You usually move about 0.5 for espresso');
});

it('USUAL-GRIND-6, 8: nothing learned or a failed load only leaves the lines out', async () => {
  expect((await edit()).page.text()).not.toContain('You usually move');
  usualMoves.mockRejectedValue(new ApiError(500, 'Broken'));
  const { page, text, save } = await edit();
  expect(page.text()).not.toContain('You usually move');
  expect(page.find('[role="alert"]').exists()).toBe(false);
  expect(text('min')).toBe('1.03');
  await save();
  expect(update).toHaveBeenCalledOnce();
});

it('GRINDER-DATA-30: Recalibrate works on the saved grinder, so changes on the form are saved first', async () => {
  const recalibrate = vi.spyOn(grindersApi, 'recalibrate').mockResolvedValue({ counts: { brews: 1, othersBrews: 0, recipes: 0, startingPoints: 0, experiments: 0 }, examples: [], inTheWay: [], mayApply: true });
  const { page, router, set } = await edit();
  const button = page.find<HTMLButtonElement>('.recalibrate button');
  await set('starting', '1.05');
  expect(button.element.disabled).toBe(true);
  expect(page.text()).toContain('Save your changes on this page first');
  await set('starting', '1.04');
  expect(button.element.disabled).toBe(false);
  await button.trigger('click');
  const dialog = page.findComponent(RecalibrateDialog);
  expect(dialog.props()).toMatchObject({ open: true, grinder: { id: 'g' } });
  const body = { shift: -3, from: null, to: null, includeRecipes: true, dryRun: true };
  await dialog.props('run')(body);
  expect(recalibrate).toHaveBeenCalledWith('w1', 'g', body);
  // Leaves the page: its form still holds the old starting points.
  const push = vi.spyOn(router, 'push');
  dialog.vm.$emit('done');
  expect(push).toHaveBeenCalledWith({ name: 'grinders' });
});

it('GRINDER-DATA-40: New burrs copies the saved grinder, so changes on the form are saved first', async () => {
  const newBurrs = vi.spyOn(grindersApi, 'newBurrs').mockResolvedValue({ grinder: JX });
  const { page, router, set } = await edit();
  const button = page.find<HTMLButtonElement>('.new-burrs button');
  await set('starting', '1.05');
  expect(button.element.disabled).toBe(true);
  await set('starting', '1.04');
  await button.trigger('click');
  const dialog = page.findComponent(NewBurrsDialog);
  expect(dialog.props()).toMatchObject({ open: true, grinder: { id: 'g' } });
  const body = { name: 'JX (new)', burrType: null, burrSizeMm: null, archiveOld: true };
  await dialog.props('save')(body);
  expect(newBurrs).toHaveBeenCalledWith('w1', 'g', body);
  const push = vi.spyOn(router, 'push');
  dialog.vm.$emit('done');
  expect(push).toHaveBeenCalledWith({ name: 'grinders' });
});

it('a viewer has no Recalibrate or New burrs', async () => {
  useWorkspaceStore().workspaces[0]!.role = 'viewer';
  const { page } = await edit();
  expect(page.find('.recalibrate').exists()).toBe(false);
  expect(page.find('.new-burrs').exists()).toBe(false);
});

const typical = (from: number, to: number) => [{ method: 'filter' as const, style: null, from, to, url: 'https://example.com/jx' }];

it('GRINDER-DATA-16: typical settings are added, changed and removed by hand, and saved with the grinder', async () => {
  saved = { ...JX, typicalSettings: typical(60, 90) };
  const { page, save } = await edit();
  const card = page.find('.typical');
  await card.findAll('button').at(-1)!.trigger('click');
  const rows = () => card.findAll('.typical-row');
  await rows()[1]!.find('select').setValue('espresso');
  await rows()[1]!.findAll('input')[0]!.setValue('1.10');
  await save();
  expect(update).not.toHaveBeenCalled();
  expect(rows()[1]!.text()).toContain('Enter both ends of the range');
  await rows()[1]!.findAll('input')[1]!.setValue('1.20');
  await save();
  const espresso = { method: 'espresso', style: null, from: 40, to: 50, url: null };
  expect(update.mock.calls[0]?.[2]).toMatchObject({ typicalSettings: [...typical(60, 90), espresso] });
  await rows()[0]!.find('button').trigger('click');
  await save();
  expect(update.mock.calls[1]?.[2]).toMatchObject({ typicalSettings: [espresso] });
});

it('GRIND-DIAL-19, 23: typical settings follow a dial change like starting points', async () => {
  saved = { ...JX, typicalSettings: typical(60, 90) };
  const { page, set, save } = await edit();
  const texts = () => page.findAll<HTMLInputElement>('.typical-row input').map((i) => i.element.value);
  await set('dial-style', 'numbers');
  await set('numbers-per-turn', '10');
  await set('clicks-per-number', '3');
  expect(texts()).toEqual(['2.0.0', '3.0.0']);
  await set('dial-style', 'turns');
  // On other clicks per turn the server converts the ones nobody changed.
  await set('clicks-per-turn', '40');
  await save();
  const dialog = page.findComponent(DialChangeDialog);
  expect(dialog.props('open')).toBe(true);
  await dialog.props('save')({ oldSettings: 'read' });
  expect(update.mock.calls[0]?.[2]).not.toHaveProperty('typicalSettings');
  // One end typed the new dial's way can't go with the other the old way.
  await page.find('.typical-row input').setValue('1.39');
  expect(page.find('.typical-row').text()).toContain('save the new dial first');
});

it('GRINDER-DATA-26, 28: the learned offset shows, and a typed one is saved with the grinder', async () => {
  offset.mockResolvedValue({ offset: 6, brews: 3, rows: [] });
  const { page, set, save } = await edit();
  const card = page.find('.offset');
  expect(offset).toHaveBeenCalledWith('w1', 'g');
  expect(card.text()).toContain('about 6 clicks coarser than typical, from 3 well-rated brews');
  await set('offset', '-2.5');
  await save();
  expect(update).not.toHaveBeenCalled();
  expect(card.text()).toContain('Use a whole number');
  await set('offset', '-2');
  await save();
  expect(update.mock.calls[0]?.[2]).toMatchObject({ offsetMode: 'typed', offsetValue: -2 });
  // It was learned on the saved dial.
  await set('clicks-per-turn', '40');
  expect(card.text()).not.toContain('coarser than typical');
});

it('hides the Calibration offset card when there is no AI model and no learned offset to show', async () => {
  allowLookups(false);
  offset.mockResolvedValue({ offset: 6, brews: 3, rows: [] });
  const { page, set } = await edit();
  expect(page.find('.offset').exists()).toBe(true);
  expect(page.find('.offset').text()).toContain('about 6 clicks coarser than typical');
  // Changing the dial drops the learned sentence, leaving nothing to show without a model.
  await set('clicks-per-turn', '40');
  expect(page.find('.offset').exists()).toBe(false);
});

it('GRINDER-DATA-28: a plain number\'s typed offset isn\'t sent as clicks', async () => {
  saved = { ...JX, dialStyle: 'plain', clicksPerTurn: null, offsetMode: 'typed', offsetValue: 0.05 };
  const { page, set, save } = await edit();
  await set('dial-style', 'turns');
  await set('clicks-per-turn', '60');
  await save();
  const dialog = page.findComponent(DialChangeDialog);
  expect(dialog.props()).toMatchObject({ open: true, dropsOffset: true });
  await dialog.props('save')({ oldSettings: 'read' });
  expect(update.mock.calls[0]?.[2]).toMatchObject({ offsetMode: 'learned', offsetValue: null });
  // Typed again, it's in clicks.
  await set('offset', '3');
  expect(dialog.props('dropsOffset')).toBe(false);
  await dialog.props('save')({ oldSettings: 'read' });
  expect(update.mock.calls[1]?.[2]).toMatchObject({ offsetMode: 'typed', offsetValue: 3 });
});

it('GRINDER-DATA-28: nor without any saved setting, where it would stop the form or become clicks', async () => {
  preview.mockResolvedValue({ ...found, examples: [] });
  for (const offsetValue of [2, 0.5]) {
    saved = { ...JX, dialStyle: 'plain', clicksPerTurn: null, settingMin: null, settingMax: null, startingSetting: null, startingPoints: null, offsetMode: 'typed', offsetValue };
    update.mockClear();
    const { page, set, save } = await edit();
    await set('dial-style', 'turns');
    await set('clicks-per-turn', '60');
    expect(page.text()).toContain('typed calibration offset goes back to the learned one');
    await save();
    expect(update.mock.calls[0]?.[2]).toMatchObject({ offsetMode: 'learned', offsetValue: null });
    await set('offset', '3');
    await save();
    expect(update.mock.calls[1]?.[2]).toMatchObject({ offsetMode: 'typed', offsetValue: 3 });
  }
});

const lookupResult = {
  specs: { dial: { value: { dialStyle: 'numbers' as const, clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: false }, url: 'https://example.com/jx' } },
  typical: [], sources: [], error: null,
};
const allowLookups = (available = true) => {
  clearAiAvailableCache();
  aiConfig.mockResolvedValue({ available } as AiConfig);
  useWorkspaceStore().workspaces[0]!.settings = { ...DEFAULT_WORKSPACE_SETTINGS, labelWebLookup: true };
};

it('GRINDER-DATA-1, 2: the lookup shows only for editors, with a model and Web lookups on', async () => {
  const shown = async () => (await edit()).page.find('.lookup').exists();
  expect(await shown()).toBe(false); // off by default
  allowLookups();
  expect(await shown()).toBe(true);
  useWorkspaceStore().workspaces[0]!.role = 'barista';
  expect(await shown()).toBe(true);
  useWorkspaceStore().workspaces[0]!.role = 'viewer';
  expect(await shown()).toBe(false);
  useWorkspaceStore().workspaces[0]!.role = 'owner';
  allowLookups(false);
  expect(await shown()).toBe(false);
});

it('GRINDER-DATA-7, 11, 15: a dial style that was used goes through the dialog, and leaving drops the results', async () => {
  allowLookups();
  saved = { ...JX, dialStyle: 'plain', clicksPerTurn: null, settingMin: 1, settingMax: 2.75, startingSetting: 2.1, startingPoints: null };
  const lookup = vi.spyOn(grindersApi, 'lookup').mockResolvedValue(lookupResult);
  const { page, text, save } = await edit();
  const card = page.find('.lookup');
  await card.find('button').trigger('click');
  await flushPromises();
  expect(lookup).toHaveBeenCalledWith('w1', 'g');
  await card.find('li button').trigger('click');
  expect([text('dial-style'), text('numbers-per-turn'), text('clicks-per-number')]).toEqual(['numbers', '10', '3']);
  expect(update).not.toHaveBeenCalled();
  await save();
  expect(update).not.toHaveBeenCalled();
  expect(page.findComponent(DialChangeDialog).props()).toMatchObject({ open: true, dial: { dialStyle: 'numbers', clicksPerTurn: 30 } });
  page.unmount();
  expect((await edit()).page.findAll('.lookup li')).toHaveLength(0);
});
