import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import type { ChatProposal } from '../api/chats';
import type { Brewer, BrewLog, Grinder, Guest, Recipe, RecipeStep, User } from '../api/types';
import { DEFAULT_PREFERENCES, DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { fakeBluetooth, fakeScale, weighing } from '../lib/btScale/fakeScale.testing';
import { type Dial, PLAIN_DIAL } from '../lib/grindDial';
import { useAuthStore } from '../stores/auth';
import { useChatProposalStore } from '../stores/chatProposal';
import { useScaleStore } from '../stores/scale';
import { useWorkspaceStore } from '../stores/workspace';
import BrewView from './BrewView.vue';

// The whole Brew page with a fake server and scale: Use weight on setup, what
// Finish & Save fills in and what's saved with it.
let brewerTrigger: Brewer['startTrigger'];
let recipeTrigger: Recipe['startTrigger'];
let recipeSteps: RecipeStep[];
let recipeStyle: Recipe['style'];
let grinders: Grinder[];
let guests: Guest[];
let lastSetting: { grindSetting: number; grindRpm: null; timestamp: string } | null;
const brewer = (kind: 'filter' | 'espresso') => ({ id: kind, name: kind, kind, method: kind, archivedAt: null, startTrigger: brewerTrigger }) as unknown as Brewer;
const recipe = (kind: 'filter' | 'espresso') =>
  ({
    id: 'r1', name: 'House', brewer: brewer(kind), style: recipeStyle, steps: recipeSteps, prepToolIds: [], grindSettings: [], archivedAt: null, targetDoseGrams: 18,
    targetWaterGrams: kind === 'filter' ? 250 : null, targetIceGrams: null, targetTempC: 94, expectedYieldGrams: kind === 'espresso' ? 36 : null,
    expectedFinishMinSec: null, expectedFinishMaxSec: null, dilutionRatio: null, flowUnit: 'g_s', startTrigger: recipeTrigger,
  }) as unknown as Recipe;

const scale = fakeScale();
let saved: Record<string, unknown> | null;
beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  saved = null;
  brewerTrigger = recipeTrigger = null;
  recipeSteps = [];
  recipeStyle = null;
  grinders = [];
  guests = [];
  lastSetting = null;
  setActivePinia(createPinia());
  Object.defineProperty(navigator, 'bluetooth', { value: fakeBluetooth(scale), configurable: true });
  useScaleStore().setSwitch(true);
  await useScaleStore().connect();
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: DEFAULT_WORKSPACE_SETTINGS, createdAt: '' }];
  workspaces.select('w1');
});
afterEach(() => {
  useScaleStore().setSwitch(false);
  Reflect.deleteProperty(navigator, 'bluetooth');
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const hold = async (grams: number, seconds = 2) => {
  for (let i = 0; i < seconds * 10; i++) {
    scale.send(weighing(grams));
    await vi.advanceTimersByTimeAsync(100);
  }
};

const weightButtons = (page: VueWrapper) => page.findAll('button[aria-label^="Use weight"]').map((b) => b.attributes('aria-label')!.replace('Use weight: ', ''));

async function start(kind: 'filter' | 'espresso', withRecipe = true, repeated: Partial<BrewLog> | null = null, path = repeated ? '/brew?repeat=old' : '/brew') {
  const lists = {
    beans: [{ id: 'b1', beanName: 'Kenya', roasterName: 'Onyx', archivedAt: null, restingUntil: null }], recipes: withRecipe ? [recipe(kind)] : [], grinders, lastSetting, brewers: [brewer(kind)],
    drinks: [], categories: [], waterProfiles: [], tools: [], methods: [], problems: [], vessels: [], guests, brewLogs: [], channels: [], pushDevices: [],
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (init.method !== 'POST') return Response.json(url.endsWith('/brew-logs/old') ? { brewLog: repeated } : lists);
    saved = JSON.parse(init.body as string);
    return Response.json({ brewLog: { id: 'log1', analysisDueAt: null } });
  }));
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:all(.*)*', name: 'brew', component: BrewView }] });
  await router.push(path);
  const page = mount(RouterView, { global: { plugins: [router], stubs: { RouterLink: true } } });
  await flushPromises();
  await page.get('#bean').setValue('b1');
  const press = async (label: string) => {
    await page.findAll('button').find((b) => b.text().startsWith(label))!.trigger('click');
    await flushPromises();
  };
  const value = (box: string) => (page.get(box).element as HTMLInputElement).value;
  // From setup to the log form, with the scale at zero before the clock.
  const brew = async (grams: number) => {
    await press('Open');
    await hold(0, 0.5);
    await press('Start');
    await hold(grams);
    await hold(-312.5);
    await press('Finish');
  };
  const save = async () => {
    await page.get('form').trigger('submit');
    await flushPromises();
  };
  return { page, press, value, brew, save };
}

it('BT-SCALE-25, 26, SCALE-WEIGH-6: a filter brew saves the weight as its water, to 1 g, with the planned target', async () => {
  const { page, press, value, brew, save } = await start('filter');
  await brew(251.2);
  expect(value('#brew-water')).toBe('251');
  expect(page.text()).toContain('From scale');
  await save();
  expect(saved).toMatchObject({ actualWaterGrams: 251, actualYieldGrams: null, targetDoseGrams: 18, targetWaterGrams: 250 });
  // The next brew starts from the plan again.
  await press('Brew again');
  await press('Log a brew');
  expect(value('#brew-water')).toBe('250');
  expect(page.text()).not.toContain('From scale');
});

it('SCALE-START-4: off when the clock starts, the log form has no Use weight buttons until it is back', async () => {
  const { page, press } = await start('filter');
  const back = scale.gatt.connect.getMockImplementation()!;
  scale.gatt.connect.mockRejectedValue(new Error('off'));
  await press('Open');
  scale.drop();
  await press('Start');
  await press('Finish');
  expect(page.find('#brew-water').exists()).toBe(true);
  expect(weightButtons(page)).toEqual([]);
  scale.gatt.connect.mockImplementation(back);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(weightButtons(page)).toContain('Water');
});

it('BT-SCALE-25, 28: an espresso saves it as the shot weight, weighed directly', async () => {
  const { value, brew, save } = await start('espresso');
  await brew(36.4);
  expect(value('#brew-yield')).toBe('36.4');
  await save();
  expect(saved).toMatchObject({ actualYieldGrams: 36.4, vesselId: null, actualWaterGrams: null });
});

it('SCALE-WEIGH-7: the log form offers Weigh for a filter brew only, and saves the yield it fills in', async () => {
  const shot = await start('espresso');
  await shot.brew(36.4);
  expect(shot.page.find('.weigh').exists()).toBe(false);
  shot.page.unmount();
  const { page, press, value, brew, save } = await start('filter');
  await brew(251.2);
  await press('Weigh');
  await press('It’s empty');
  await hold(0);
  await hold(280, 1.1);
  await hold(0);
  await hold(231.7);
  expect(value('#brew-yield')).toBe('232');
  await press('Done');
  expect(page.get('.weigh').text()).toBe('Weigh');
  await save();
  expect(saved).toMatchObject({ actualWaterGrams: 251, actualYieldGrams: 232, vesselId: null });
});

it('BT-SCALE-25: a brew without a recipe has no type, so nothing is filled in', async () => {
  const { page, value, brew } = await start('filter', false);
  await page.get('#what').setValue('none');
  await brew(251.2);
  expect(value('#brew-water')).toBe('');
  expect(page.text()).not.toContain('From scale');
});

it('BT-SCALE-17 to 19: on setup, Beans in and Grounds out have Use weight, and Grounds out sets the dose', async () => {
  for (const kind of ['filter', 'espresso', null] as const) {
    const { page, value } = await start(kind ?? 'filter', kind !== null);
    if (!kind) await page.get('#what').setValue('none');
    expect(weightButtons(page), `${kind}`).toEqual(['Beans in', 'Grounds out']);
    await hold(18.26);
    await page.get('button[aria-label="Use weight: Beans in"]').trigger('click');
    expect(value('#setup-bean-in'), `${kind}`).toBe('18.3');
    await hold(17.94);
    await page.get('button[aria-label="Use weight: Grounds out"]').trigger('click');
    expect(value('#setup-ground-out'), `${kind}`).toBe('17.9');
    if (kind) expect(value('#batch-dose'), kind).toBe('17.9');
    await page.findAll('button').find((b) => b.text().startsWith('Log a brew'))!.trigger('click');
    await flushPromises();
    expect(value('#brew-dose'), `${kind}`).toBe('17.9');
    page.unmount();
  }
});

it('BT-SCALE-18: on setup, Dose has Use weight when the grinder weights are hidden', async () => {
  useWorkspaceStore().workspaces[0]!.settings = { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields: ['brew.grinderWeights'] };
  for (const kind of ['filter', 'espresso'] as const) {
    const { page, value } = await start(kind);
    expect(weightButtons(page), kind).toEqual(['Dose']);
    await hold(17.94);
    await page.get('button[aria-label="Use weight: Dose"]').trigger('click');
    expect(value('#batch-dose'), kind).toBe('17.9');
    page.unmount();
  }
});

it.each([
  [null, null, false, 'Start brew'],
  [null, null, true, 'Tare & wait for first pour'],
  [null, 'lift', false, 'Tare & wait for lift'],
  ['either', 'lift', true, 'Tare & wait to start'],
  ['button', 'lift', true, 'Start brew'],
] as const)('SCALE-START-8, 9, 11: recipe %s, brewer %s, device setting %s: %s', async (ofRecipe, ofBrewer, firstPour, label) => {
  recipeTrigger = ofRecipe;
  brewerTrigger = ofBrewer;
  useScaleStore().setFirstPour(firstPour);
  const { page, press } = await start('filter');
  await press('Open');
  expect(page.get('.controls .btn.primary').text()).toBe(label);
});

it('SCALE-START-10: an espresso never waits', async () => {
  brewerTrigger = 'lift';
  const { page, press } = await start('espresso');
  await press('Open');
  expect(page.get('.controls .btn.primary').text()).toBe('Start shot');
});

it('SCALE-START-22 to 25: lifted, poured in the air and set down: the water filled in is the highest steady weight', async () => {
  recipeTrigger = 'either';
  const { page, press, value } = await start('filter');
  await press('Open');
  await press('Tare & wait to start');
  await hold(0, 0.5);
  await hold(-412);
  expect(page.get('.timer-weight').text()).toBe('Lifted');
  await hold(125);
  await hold(-287);
  await hold(251.2);
  await hold(-161);
  await press('Finish');
  expect(value('#brew-water')).toBe('251');
});

const step = (fields: Partial<RecipeStep>) =>
  ({
    stepType: 'prep', label: null, durationSec: null, advance: 'auto', targetWaterGrams: null, targetTempC: null, pressureBar: null, pressureEndBar: null, flowRate: null, flowEndRate: null,
    scalesWithBatch: false, kettleSetC: null, pourStyle: null, pourRateGs: null, noteBefore: null, noteAfter: null, records: null, tempOffsetC: null, kettleOffsetC: null, ...fields,
  }) as RecipeStep;
const WEIGHED_PREP = [step({ label: 'Weigh the beans', records: 'beans_in' }), step({ label: 'Grind', records: 'grounds_out' })];
const POUR = step({ stepType: 'pour', durationSec: 30, targetWaterGrams: 250 });

it('POUR-RATE-5: the target rate on the timer follows the batch', async () => {
  recipeSteps = [step({ label: 'Rinse' }), { ...POUR, durationSec: 60 }];
  const { page, press } = await start('filter');
  await page.get('#batch-water').setValue('125');
  await press('Open');
  await press('Done');
  await press('Start');
  await hold(40, 0.5);
  expect(page.get('.current .weight').text()).toBe('40.0 / 125 g');
  expect(page.get('.current .rate').text()).toBe('4.5 / 2.0 g/s'); // 2.1, and still a target
});

it('PREP-WEIGH-3, 4, 6, 10: prep steps weigh the beans and the grounds, which set the dose and leave the pours', async () => {
  recipeSteps = [...WEIGHED_PREP, POUR];
  const { page, press, value, save } = await start('filter');
  await page.get('#setup-bean-in').setValue('18');
  await press('Open');
  expect(value('#prep-weight')).toBe('18');
  expect(page.get('.current .timer-weight').text()).toContain('/ 18 g');
  await hold(0, 0.5);
  await hold(18.26);
  await press('Done');
  await hold(0, 0.5);
  await hold(17.94);
  expect(page.text()).toContain('Grinder retention 0.4 g (2.2%)');
  expect(page.get('.timer-header .amounts').text()).toBe('18 g → 250 g · 1:13.9'); // not before Done
  await press('Done');
  expect(page.get('.timer-header .amounts').text()).toBe('17.9 g → 250 g · 1:14');
  expect(page.get('[aria-label="Next step"]').text()).toContain('Pour to 250 g');
  await press('Start');
  await press('Finish');
  await save();
  expect(saved).toMatchObject({ beanWeightInGrams: 18.3, groundWeightOutGrams: 17.9, actualDoseGrams: 17.9 });
});

it('PREP-WEIGH-10: on an espresso, Grounds out sets the dose too', async () => {
  recipeSteps = WEIGHED_PREP;
  const { page, press, value } = await start('espresso');
  await press('Open');
  await press('Done');
  await page.get('#prep-weight').setValue('17.5');
  await press('Done');
  expect(page.get('.timer-header .amounts').text()).toBe('17.5 g → 35 g · 1:2');
  await press('Start');
  await press('Finish');
  expect(value('#brew-dose')).toBe('17.5');
});

it('PREP-WEIGH-11: Skip all leaves both weights as setup left them', async () => {
  recipeSteps = [...WEIGHED_PREP, POUR];
  const { page, press, save } = await start('filter');
  await page.get('#setup-bean-in').setValue('18');
  await page.get('#setup-ground-out').setValue('17.8');
  await press('Open');
  await page.get('#prep-weight').setValue('nonsense');
  await press('Done');
  await press('Skip all');
  await press('Start');
  await press('Finish');
  await save();
  expect(saved).toMatchObject({ beanWeightInGrams: 18, groundWeightOutGrams: 17.8, actualDoseGrams: 17.8 });
});

it('PREP-WEIGH-13: with Beans in / grounds out hidden, they are plain prep steps', async () => {
  useWorkspaceStore().workspaces[0]!.settings = { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields: ['brew.grinderWeights'] };
  recipeSteps = [...WEIGHED_PREP, POUR];
  const { page, press } = await start('filter');
  await press('Open');
  expect(page.find('#prep-weight').exists()).toBe(false);
  await press('Done');
  expect(page.get('.current').text()).toContain('Prep 2 of 2');
});

it('PREP-WEIGH-14: a long cold brew has them in its checklist, without boxes', async () => {
  recipeSteps = WEIGHED_PREP;
  recipeStyle = { id: 's1', name: 'Cold brew', brewsLike: 'cold_brew' };
  const { page, press } = await start('filter');
  await press('Start steep');
  expect(page.findAll('.checkbox').map((c) => c.text())).toEqual(['Weigh the beans', 'Grind']);
  expect(page.find('#prep-weight').exists()).toBe(false);
});

it("PREP-WEIGH-15: the timer header has the recipe, the bean and this brew's amounts, each on its own line", async () => {
  const { page, press } = await start('filter');
  await page.get('#batch-water').setValue('300');
  await press('Open');
  expect(page.findAll('.timer-header > *').map((line) => line.text())).toEqual(['House', 'Onyx Kenya', '18 g → 300 g · 1:16.7']);
});

const FOLLOWING = () => [
  step({ stepType: 'prep', label: 'Boil', kettleOffsetC: 1 }),
  step({ stepType: 'bloom', targetWaterGrams: 50, durationSec: 30, tempOffsetC: -6 }),
  step({ stepType: 'pour', targetWaterGrams: 250, durationSec: 60, targetTempC: 80 }),
];

it("STEP-TEMPS-8, 9, 11: following temperatures move with this brew's water temp, fixed ones don't", async () => {
  recipeSteps = FOLLOWING();
  const { page, press, save } = await start('filter');
  expect(page.text()).not.toContain('Step temps');
  await page.get('#setup-temp').setValue('96');
  expect(page.text()).toContain('Step temps +2 °C');
  expect(page.findAll('label').some((l) => l.text().includes('Step temps follow'))).toBe(false);
  await press('Open');
  expect(page.text()).toContain('Set kettle to 97 °C'); // the prep step too
  await press('Done');
  await press('Start');
  expect(page.text()).toContain('at 90 °C');
  expect(page.text()).toContain('at 80 °C');
  await press('Finish');
  await save();
  expect(saved).toMatchObject({ stepTempShiftC: 2 });
});

it('STEP-TEMPS-18: no shift is saved when no step follows', async () => {
  recipeSteps = [step({ stepType: 'pour', targetWaterGrams: 250, durationSec: 30, targetTempC: 80 })];
  const { page, press, save } = await start('filter');
  await page.get('#setup-temp').setValue('96');
  expect(page.text()).not.toContain('Step temps');
  await press('Open');
  await press('Start');
  await press('Finish');
  await save();
  expect(saved).toMatchObject({ stepTempShiftC: null });
});

it("STEP-TEMPS-20: repeating a brew uses the current recipe's steps with the repeated water temp", async () => {
  recipeSteps = FOLLOWING();
  const old = {
    id: 'old', beanId: 'b1', recipeId: 'r1', brewerId: 'filter', drinkId: null, grinderId: null, waterProfileId: null, vesselId: null, servingSize: null, actualDoseGrams: 18, actualWaterGrams: 250,
    actualIceGrams: null, targetDoseGrams: null, actualTempC: 91, stepTempShiftC: null, actualGrindSetting: null, dilutionRatio: null, expectedFinishMinSec: null, beanWeightInGrams: null,
    groundWeightOutGrams: null, tools: [], guests: [], forMe: true, unnamedGuests: 0,
  } as unknown as BrewLog;
  const { page, press, value } = await start('filter', true, old);
  expect(value('#setup-temp')).toBe('91');
  expect(page.text()).toContain('Step temps −3 °C');
  await press('Open');
  expect(page.text()).toContain('Set kettle to 92 °C');
});

const K6: Dial = { ...PLAIN_DIAL, dialStyle: 'turns', clicksPerTurn: 60 };
const grinder = (id: string, dial: Dial) =>
  ({ id, name: id, archivedAt: null, variableSpeed: false, rpmMin: null, rpmMax: null, unavailableMethods: null, startingSetting: null, startingPoints: null, usualAdjustment: null, stepSize: null, ...dial }) as Grinder;

it('GRIND-DIAL-10 to 12: the last setting fills in as the dial writes it, and what is typed is saved in clicks', async () => {
  grinders = [grinder('K6', K6), grinder('C40', PLAIN_DIAL)];
  lastSetting = { grindSetting: 162, grindRpm: null, timestamp: '2026-10-21T08:00:00.000Z' };
  const { page, press, value, save } = await start('filter');
  await page.get('#grinder').setValue('K6');
  await flushPromises();
  expect(value('#setup-grind')).toBe('2.42');
  expect(page.get('.grind-hint').text()).toContain('Last time with K6 on House: 2.42 (');
  await page.get('#setup-grind').setValue('2,4');
  expect(page.get('#setup-grind-reading').text()).toBe('2 turns, 4 clicks');
  expect(page.find('.grind-hint').exists()).toBe(false); // typed, so no longer the last one
  await press('Log a brew');
  expect(value('#brew-grind')).toBe('2,4');
  await page.get('#brew-time').setValue('3:00');
  await save();
  expect(saved).toMatchObject({ grinderId: 'K6', actualGrindSetting: 124 });
});

it("another grinder never reads the setting typed for the first one's dial", async () => {
  grinders = [grinder('K6', K6), grinder('C40', PLAIN_DIAL)];
  const { page, value } = await start('filter');
  await page.get('#grinder').setValue('K6');
  await flushPromises();
  await page.get('#setup-grind').setValue('2.42');
  vi.mocked(fetch).mockReturnValue(new Promise(() => {})); // the last setting is slow to come
  await page.get('#grinder').setValue('C40');
  expect(value('#setup-grind')).toBe('');
});

it('GRIND-DIAL-12: on the log form another grinder never brings its last setting, and the one brewed on gets its own back', async () => {
  grinders = [grinder('K6', K6), grinder('C40', PLAIN_DIAL), grinder('Ode', PLAIN_DIAL)];
  lastSetting = { grindSetting: 99, grindRpm: null, timestamp: '2026-10-21T08:00:00.000Z' };
  const { page, press, value } = await start('filter');
  await page.get('#grinder').setValue('K6');
  await flushPromises();
  await page.get('#setup-grind').setValue('2.42');
  await press('Log a brew');
  const pick = async (id: string) => {
    await page.get('#brew-grinder').setValue(id);
    await flushPromises();
    return value('#brew-grind');
  };
  expect(await pick('C40')).toBe('');
  await page.get('#brew-grind').setValue('22');
  expect(await pick('Ode')).toBe('22'); // the same kind of dial
  expect(await pick('K6')).toBe('2.42');
});

it("GRIND-DIAL-10: a chat proposal and a repeated brew fill in the dial's style", async () => {
  grinders = [grinder('K6', K6)];
  useChatProposalStore().give({ kind: 'brew', title: 'Finer', beanId: null, recipeId: 'r1', grinderId: 'K6', grindSetting: 159, tempC: null, ratio: null } as unknown as ChatProposal);
  const chat = await start('filter', true, null, '/brew?proposal=1');
  await flushPromises();
  expect(chat.value('#setup-grind')).toBe('2.39');
  chat.page.unmount();

  const old = {
    id: 'old', timestamp: '2026-10-21T08:00:00.000Z', beanId: 'b1', bean: { id: 'b1', roasterName: 'Onyx', beanName: 'Kenya', batchNumber: null }, recipeId: 'r1', recipe: { id: 'r1', name: 'House' },
    brewerId: 'filter', brewer: { id: 'filter', name: 'filter', kind: 'filter' }, drinkId: null, drink: null, grinderId: 'K6', grinder: { id: 'K6', name: 'K6', ...K6 }, actualGrindSetting: 65, grindRpm: null,
    actualDoseGrams: 18, actualWaterGrams: 250, actualIceGrams: null, targetDoseGrams: null, targetWaterGrams: null, targetIceGrams: null, actualTempC: 94, tools: [], guests: [], unnamedGuests: 0, forMe: true,
  } as unknown as BrewLog;
  const repeat = await start('filter', true, old);
  await flushPromises();
  expect(repeat.value('#setup-grind')).toBe('1.05');
  expect(repeat.page.get('.grind-hint').text()).toContain("From the brew you're repeating");
});

it("EASY-MODE-50, 51: Quick entry asks who it's for, starting on who a repeat copied, and never saves a brew for nobody", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; }; // jsdom has neither
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  guests = [{ id: 'sam', name: 'Sam', archivedAt: null } as Guest];
  useAuthStore().user = { id: 'u1', preferences: { ...DEFAULT_PREFERENCES, quickEntry: { ...DEFAULT_PREFERENCES.quickEntry, fields: ['forWho'] } } } as User;
  const old = {
    id: 'old', brewedBy: { id: 'u1' }, beanId: 'b1', recipeId: 'r1', brewerId: 'filter', drinkId: null, grinderId: null, waterProfileId: null, vesselId: null, servingSize: null, actualDoseGrams: 18, actualWaterGrams: 250,
    actualIceGrams: null, targetDoseGrams: null, actualTempC: 94, stepTempShiftC: null, actualGrindSetting: null, dilutionRatio: null, expectedFinishMinSec: null, beanWeightInGrams: null,
    groundWeightOutGrams: null, tools: [], guests: [{ id: 'sam', name: 'Sam' }], forMe: false, unnamedGuests: 0,
  } as unknown as BrewLog;
  const { page, press, brew } = await start('filter', true, old);
  await brew(250);
  const box = (label: string) => page.get('dialog.quick').findAll('label.checkbox').find((l) => l.text() === label)!.get<HTMLInputElement>('input');
  expect([box('Me').element.checked, box('Sam').element.checked]).toEqual([false, true]);
  await box('Sam').setValue(false);
  await press('Save brew');
  expect(saved).toBeNull();
  const onForm = page.findAll('.for-who').at(-1)!;
  expect(onForm.element.closest('dialog')).toBeNull();
  expect(onForm.get('[role="alert"]').text()).toBe('Pick who it was for');
  await onForm.findAll('label.checkbox').find((l) => l.text() === 'Sam')!.get('input').setValue(true);
  await press('Save brew');
  expect(saved).toMatchObject({ forMe: false, guestIds: ['sam'] });
});
