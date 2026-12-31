import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter, type RouterLink, RouterView } from 'vue-router';
import type { ChatProposal } from '../api/chats';
import type { Brewer, BrewLog, Grinder, Guest, Recipe, RecipeStep, User } from '../api/types';
import BrewSaved from '../components/BrewSaved.vue';
import { DEFAULT_PREFERENCES, DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { fakeBluetooth, fakeScale, weighing } from '../lib/btScale/fakeScale.testing';
import { type Dial, PLAIN_DIAL } from '../lib/grindDial';
import { useAuthStore } from '../stores/auth';
import { useBrewSessionStore } from '../stores/brewSession';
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
let recipeExtra: Partial<Recipe>;
let more: Record<string, unknown>; // lists beyond the ones start() names
let replies: Record<string, unknown>; // answers by "METHOD end-of-the-path", before the lists
let sent: { path: string; body: Record<string, unknown> | null }[]; // every POST and PUT
let lastSetting: { grindSetting: number; grindRpm: null; timestamp: string } | null;
const brewer = (kind: 'filter' | 'espresso') => ({ id: kind, name: kind, kind, method: kind, archivedAt: null, groundsRetention: null, startTrigger: brewerTrigger }) as unknown as Brewer;
const recipe = (kind: 'filter' | 'espresso') =>
  ({
    id: 'r1', name: 'House', brewer: brewer(kind), style: recipeStyle, steps: recipeSteps, prepToolIds: [], grindSettings: [], archivedAt: null, targetDoseGrams: 18,
    targetWaterGrams: kind === 'filter' ? 250 : null, targetIceGrams: null, targetTempC: 94, expectedYieldGrams: kind === 'espresso' ? 36 : null,
    expectedFinishMinSec: null, expectedFinishMaxSec: null, dilutionRatio: null, flowUnit: 'g_s', startTrigger: recipeTrigger, ...recipeExtra,
  }) as unknown as Recipe;

// A brew as the server gives it back.
const SAVED = { id: 'log1', analysisDueAt: null, drink: null, rating: null, drinkRating: null, quickTastes: null, forMe: true, guests: [], unnamedGuests: 0 };
const scale = fakeScale();
let saved: Record<string, unknown> | null;
let saves: Record<string, unknown>[]; // every brew sent
let onSave: (() => Promise<Response>) | null; // answers it, instead of the server that saves
beforeEach(async () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; }; // jsdom has neither
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  vi.useFakeTimers();
  localStorage.clear();
  saved = null;
  saves = [];
  onSave = null;
  brewerTrigger = recipeTrigger = null;
  recipeExtra = {};
  more = {};
  replies = {};
  sent = [];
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
    drinks: [], categories: [], waterProfiles: [], tools: [], methods: [], problems: [], vessels: [], guests, brewLogs: [], channels: [], pushDevices: [], ...more,
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const method = init.method ?? 'GET';
    const path = url.split('?')[0]!;
    const body = init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : null;
    if (method !== 'GET') sent.push({ path, body });
    const reply = Object.entries(replies).find(([key]) => key.startsWith(`${method} `) && path.endsWith(key.slice(method.length + 1)));
    if (path.endsWith('/w1/brew-logs') && method === 'POST') {
      saved = body;
      saves.push(body!);
      if (onSave) return onSave();
    }
    if (reply) return Response.json(reply[1]);
    if (method !== 'POST') return Response.json(url.endsWith('/brew-logs/old') ? { brewLog: repeated } : lists);
    return Response.json({ brewLog: SAVED });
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
  guests = [{ id: 'sam', name: 'Sam', archivedAt: null } as Guest];
  useAuthStore().user = { id: 'u1', preferences: { ...DEFAULT_PREFERENCES, repeatKeeps: KEEPS_GUESTS, quickEntry: { ...DEFAULT_PREFERENCES.quickEntry, fields: ['forWho'] } } } as User;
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

// What setup and the saved page show and send, whichever file each card is in.
const cards = (page: VueWrapper) => page.findAll('main > section.card > h2').map((h) => h.text());
const disabled = (page: VueWrapper, label: string) => page.findAll('button').find((b) => b.text().startsWith(label))!.attributes('disabled') !== undefined;
const hide = (...hiddenFields: string[]) => {
  useWorkspaceStore().workspaces[0]!.settings = { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields } as typeof DEFAULT_WORKSPACE_SETTINGS;
};
const signIn = (preferences: Partial<typeof DEFAULT_PREFERENCES> = {}) => {
  useAuthStore().user = { id: 'u1', preferences: { ...DEFAULT_PREFERENCES, ...preferences } } as User;
};
const KEEPS_GUESTS = [...DEFAULT_PREFERENCES.repeatKeeps, 'forWho' as const];
const COLD = { id: 's1', name: 'Cold brew', brewsLike: 'cold_brew' } as Recipe['style'];
const WDT = { id: 't1', name: 'WDT', archivedAt: null, methodKinds: [], brewerIds: [] };
const RINSE = { ...WDT, id: 't2', name: 'Rinse the filter' };
const boxNamed = (page: VueWrapper, label: string) => page.findAll('label.checkbox').find((l) => l.text() === label)!.get<HTMLInputElement>('input');

it('setup has its cards in order, and leaves out the fields the workspace hides', async () => {
  more = { tools: [WDT] };
  grinders = [{ ...grinder('K6', K6), variableSpeed: true }];
  const boxes = ['#batch-scale', '#setup-temp', '#setup-grind', '#setup-rpm', '#setup-bean-in', '#setup-ground-out', '#finish-from', '#finish-to'];
  const all = await start('filter');
  await all.page.get('#grinder').setValue('K6');
  expect(cards(all.page)).toEqual(["What you're brewing", 'AI suggestion', 'Batch and starting point', 'Prep']);
  expect(boxes.filter((b) => !all.page.find(b).exists())).toEqual([]);
  all.page.unmount();
  hide('brew.scaleSlider', 'brew.temp', 'brew.grind', 'brew.rpm', 'brew.grinderWeights', 'brew.window', 'brew.prepTools');
  const { page } = await start('filter');
  await page.get('#grinder').setValue('K6');
  expect(cards(page)).toEqual(["What you're brewing", 'AI suggestion', 'Batch and starting point']);
  expect(boxes.filter((b) => page.find(b).exists())).toEqual([]);
  expect(page.find('#batch-dose').exists()).toBe(true);
});

it('the batch: what is typed last is held, the rest follows, and Reset goes back to the recipe', async () => {
  const { page, press, value, save } = await start('filter');
  const now = () => ['dose', 'water', 'ratio'].map((f) => value(`#batch-${f}`));
  expect(now()).toEqual(['18', '250', '13.9']);
  await page.get('#batch-dose').setValue('20'); // keeps the water
  expect(now()).toEqual(['20', '250', '12.5']);
  await page.get('#batch-ratio').setValue('15'); // keeps the dose
  expect(now()).toEqual(['20', '300', '15']);
  expect(page.text()).toContain('Pours scale ×1.2 with the water; step times stay the same.');
  await page.get('#batch-yieldOz').setValue('8');
  expect(value('#batch-yieldOz')).toBe('8');
  expect(page.text()).toContain('Yield estimated for a light roast');
  expect(now()).toEqual(['18.2', '273', '15']);
  await press('Reset to recipe');
  expect(now()).toEqual(['18', '250', '13.9']);
  await page.get('#batch-scale').setValue('2');
  expect(now()).toEqual(['36', '500', '13.9']);
  expect(page.get('.scale-factor').text()).toBe('×2');
  expect(page.text()).toContain('a slightly coarser grind');
  await press('Log a brew');
  await page.get('#brew-time').setValue('3:00');
  await save();
  expect(saved).toMatchObject({ actualDoseGrams: 36, actualWaterGrams: 500, targetDoseGrams: 36, targetWaterGrams: 500 });
});

it('the batch: the ice keeps its share, and an amount that makes no sense stops the brew', async () => {
  recipeExtra = { targetWaterGrams: 150, targetIceGrams: 100 };
  const { page, press, value } = await start('filter');
  await page.get('#batch-water').setValue('300');
  expect(page.text()).toContain('Brew onto 200 g of ice');
  await page.get('#batch-dose').setValue('0');
  expect(page.text()).toContain('Enter positive amounts (the ratio must leave some coffee in the cup).');
  expect([disabled(page, 'Open'), disabled(page, 'Log a brew')]).toEqual([true, true]);
  await page.get('#batch-dose').setValue('36');
  await press('Log a brew');
  expect([value('#brew-dose'), value('#brew-water'), value('#brew-ice')]).toEqual(['36', '300', '200']);
});

it('the batch: an espresso has a shot, whose weight follows the dose and changes the ratio', async () => {
  const { page, press, value, save } = await start('espresso');
  expect([value('#batch-dose'), value('#batch-ratio'), value('#batch-yield')]).toEqual(['18', '2', '36']);
  await page.get('#batch-dose').setValue('17');
  expect(value('#batch-yield')).toBe('34');
  await page.get('#batch-yield').setValue('42.5');
  expect(value('#batch-ratio')).toBe('2.5');
  expect(page.get('.window legend').text()).toBe('Target shot time');
  await press('Log a brew');
  await page.get('#brew-time').setValue('0:28');
  await page.get('#brew-yield').setValue('41');
  await save();
  expect(saved).toMatchObject({ actualDoseGrams: 17, actualYieldGrams: 41, targetDoseGrams: 17, targetWaterGrams: null });
});

it("the finish window: the recipe's until it's changed, saved with the brew, and a wrong one stops it", async () => {
  recipeExtra = { expectedFinishMinSec: 180, expectedFinishMaxSec: 210 };
  const { page, press, value, save } = await start('filter');
  const now = () => [value('#finish-from'), value('#finish-to')];
  expect(now()).toEqual(['3:00', '3:30']);
  await page.get('#finish-to').setValue('2:00');
  expect(page.find('.window .field-error').exists()).toBe(true);
  expect(disabled(page, 'Open')).toBe(true);
  await page.get('#finish-to').setValue('3:45');
  expect(page.get('.window .hint').text()).toContain("For this brew. The recipe's: 3:00–3:30.");
  await press('Use it');
  expect(now()).toEqual(['3:00', '3:30']);
  await page.get('#finish-to').setValue('3:45');
  await press('Log a brew');
  await page.get('#brew-time').setValue('3:40');
  await save();
  expect(saved).toMatchObject({ expectedFinishMinSec: 180, expectedFinishMaxSec: 225 });
});

it('a long cold brew: where and how long it steeps are set on setup, and it is saved steeping', async () => {
  recipeStyle = COLD;
  recipeExtra = { steepMinHours: 12, steepMaxHours: 18, steepTemp: 'fridge' };
  replies = { 'POST /w1/brew-logs': { brewLog: { id: 'log1', timestamp: '2026-10-25T08:00:00.000Z', steepMinHours: 14, steepMaxHours: 18 }, steepReminder: 'queued' } };
  const { page, press, value } = await start('filter');
  expect([value('#steep-temp'), value('#steep-from'), value('#steep-to')]).toEqual(['fridge', '12', '18']);
  expect(page.find('#finish-from').exists()).toBe(false);
  await page.get('#steep-from').setValue('20');
  expect(disabled(page, 'Start steep')).toBe(true);
  await page.get('#steep-from').setValue('14');
  expect(page.get('.window .hint').text()).toContain("For this brew. The recipe's: 12–18 h.");
  await page.get('#steep-temp').setValue('room');
  await press('Start steep');
  expect(page.text()).toContain('At room temperature. Steep for 14–18 h (changed for this brew).');
  await press('Start steeping');
  expect(saved).toMatchObject({ steeping: true, steepTemp: 'room', steepMinHours: 14, steepMaxHours: 18 });
  expect(page.get('.saved h1').text()).toBe('Steeping ✓');
  expect(page.get('.saved').text()).toContain('(14–18 h).');
  expect(page.get('.saved').text()).toContain("We'll remind you when it's ready to filter.");
  expect(page.get('.saved').text()).not.toContain('suggestion');
});

const SUGGESTED = {
  id: 'sg1', beanId: 'b1', recipeId: 'r1', brewerId: null, grinderId: 'C40', source: 'auto', maxBrews: 5, requestedBy: 'u1', note: null, alternativesAsked: ['recipe'], onlyMine: true, brewCount: 3,
  matches: null, status: 'done', error: null, recap: 'It was sour.', reasoning: 'Go finer.', nextStep: 'Grind finer', confidence: 'high', grindSetting: 21, grindRpm: null, tempC: 96, ratio: 15,
  routes: [
    { label: 'Finer', why: 'More extraction', grindSetting: 21, grindRpm: null, tempC: 96, ratio: 15, findings: ['own.f1'] },
    { label: 'Hotter', why: null, grindSetting: 24, grindRpm: null, tempC: 98, ratio: null, findings: [] },
  ],
  alternatives: [{ kind: 'recipe', id: 'r2', name: 'Sweet', why: 'It suits it' }, { kind: 'bean', id: 'gone', name: 'Old', why: 'Close' }],
  feedback: null, hasRequest: true,
};
const suggestReplies = (suggestion: object = SUGGESTED) => ({
  'POST /parameter-suggestions': { suggestion: { id: 'sg1', status: 'pending' } },
  'GET /parameter-suggestions/sg1': { suggestion },
  'GET /w1/research': { research: { own: [{ id: 'f1', title: 'Finer suits Kenya' }] } },
});
const answered = async () => {
  await vi.advanceTimersByTimeAsync(1500);
  await flushPromises();
};

it('Suggest parameters: sends the setup as it stands, fills in a route once used, and saves which', async () => {
  signIn();
  grinders = [grinder('C40', PLAIN_DIAL)];
  replies = suggestReplies();
  const { page, press, value, save } = await start('filter');
  await page.get('#grinder').setValue('C40');
  await flushPromises();
  await page.get('#batch-water').setValue('300');
  await boxNamed(page, 'Another recipe').setValue(true);
  await page.get('#suggest-method').setValue('recipe');
  await page.get('#suggest-max').setValue('7');
  await page.get('#suggest-note').setValue(' with milk ');
  await press('Suggest parameters');
  expect(sent.at(-1)).toEqual({
    path: '/api/workspaces/w1/parameter-suggestions',
    body: {
      beanId: 'b1', recipeId: 'r1', brewerId: null, grinderId: 'C40', source: 'recipe', maxBrews: 7, note: 'with milk', alternatives: ['recipe'], mine: true,
      batch: { doseGrams: 18, waterGrams: 300, iceGrams: null, yieldGrams: null },
    },
  });
  expect(disabled(page, 'Asking the AI…')).toBe(true);
  await answered();
  const card = page.get('section[aria-labelledby="ai-suggestion"]');
  for (const text of ['It was sour.', 'Grind finer', '“Go finer.”', 'Finer · main pick', 'Grind 21 · 96 °C', 'Ratio 1:15.', 'Follows: Finer suits Kenya', 'Hotter', 'Your batch and its ratio stay as they are.', 'Based on 3 earlier brews', 'Nothing below changes until you use these values.', 'Old (no longer here)'])
    expect(card.text()).toContain(text);
  expect([value('#setup-temp'), value('#setup-grind')]).toEqual(['94', '']);
  await press('Use these values');
  expect([value('#setup-temp'), value('#setup-grind'), value('#batch-water'), value('#batch-dose')]).toEqual(['96', '21', '300', '20']);
  expect(card.text()).toContain('Ratio 1:15, keeping your 300 g of water.');
  expect(card.text()).not.toContain('Hotter');
  expect(page.get('.grind-hint').text()).toBe('The suggested grind for C40.');
  await press('Log a brew');
  await page.get('#brew-time').setValue('3:00');
  await save();
  expect(saved).toMatchObject({ suggestionId: 'sg1', suggestionRoute: 0, actualTempC: 96, actualGrindSetting: 21 });
});

it('Suggest parameters: Dismiss, a failure to try again, another grinder, and no bean', async () => {
  signIn();
  grinders = [grinder('C40', PLAIN_DIAL), grinder('Ode', PLAIN_DIAL)];
  replies = suggestReplies();
  const { page, press } = await start('filter');
  await page.get('#grinder').setValue('Ode');
  await press('Suggest parameters');
  await answered();
  expect(page.text()).toContain("The grind was suggested for C40, so it won't be filled in for Ode.");
  await press('Dismiss');
  expect(page.find('.routes').exists()).toBe(false);
  replies = suggestReplies({ ...SUGGESTED, status: 'failed', error: 'No answer' });
  await press('Suggest parameters');
  await answered();
  expect(page.get('section[aria-labelledby="ai-suggestion"] .form-error').text()).toBe('No answer');
  const asked = sent.length;
  await press('Try again');
  expect(sent.length).toBe(asked + 1);
  page.unmount();
  localStorage.clear();
  more = { beans: ['b1', 'b2'].map((id) => ({ id, beanName: id, roasterName: 'Onyx', archivedAt: null, restingUntil: null })) };
  const two = await start('filter');
  await two.page.get('#bean').setValue('');
  expect(two.page.text()).toContain('Choose a bean to ask the AI.');
  expect(disabled(two.page, 'Suggest parameters')).toBe(true);
  expect(two.page.find('#suggest-note').exists()).toBe(false);
});

it('Suggest parameters: an alternative switches setup to it, and its feedback is saved', async () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  signIn();
  more = { recipes: [recipe('filter'), { ...recipe('filter'), id: 'r2', name: 'Sweet', targetDoseGrams: 15 }] };
  replies = { ...suggestReplies(), 'PUT /parameter-suggestions/sg1/feedback': { suggestion: { ...SUGGESTED, feedback: { suggestion: { vote: 'up', reason: null }, routes: [] } } } };
  const { page, press, value } = await start('filter');
  await page.get('#recipe').setValue('r1');
  await press('Suggest parameters');
  await answered();
  await press('Feedback');
  await page.get('dialog[open] button[aria-label="Good: The suggestion as a whole"]').trigger('click');
  await press('Save');
  expect(sent.at(-1)).toEqual({ path: '/api/workspaces/w1/parameter-suggestions/sg1/feedback', body: { route: null, vote: 'up', reason: null } });
  expect(page.get('.suggest-vote').text()).toBe('Feedback · 👍');
  await press('Sweet');
  expect([value('#recipe'), value('#batch-dose')]).toEqual(['r2', '15']);
  expect(page.find('.routes').exists()).toBe(false);
});

it("without a model, the bean's history has its own card, with Only mine", async () => {
  replies = {
    'GET /w1/ai-config': { available: false },
    'GET /b1/suggest-history': { history: { brews: 7, firstAt: null, lastAt: null, recipes: [], brewers: [] } },
  };
  const { page, press, save } = await start('filter');
  await flushPromises();
  expect(cards(page)).toEqual(["What you're brewing", 'This bean so far', 'Batch and starting point']);
  expect(page.get('.history').text()).toContain('Brewed 7×');
  await boxNamed(page, 'Only mine').setValue(false);
  await flushPromises();
  expect(String(vi.mocked(fetch).mock.calls.at(-1)![0])).toContain('/suggest-history?mine=0');
  await press('Log a brew');
  await page.get('#brew-time').setValue('3:00');
  await save();
  expect(page.get('.saved').text()).toBe('Brew saved ✓');
});

it('setup keeps its choices after Cancel brew, and Brew again drops only the suggestion', async () => {
  signIn();
  replies = suggestReplies();
  const { page, press, value, save } = await start('filter');
  await page.get('#batch-water').setValue('300');
  await page.get('#setup-temp').setValue('91');
  await page.get('#finish-from').setValue('3:00');
  await page.get('#finish-to').setValue('3:30');
  await boxNamed(page, 'Only mine').setValue(false);
  await boxNamed(page, 'Another bean').setValue(true);
  await page.get('#suggest-bean').setValue('bean');
  await page.get('#suggest-max').setValue('3');
  await page.get('#suggest-note').setValue('with milk');
  const kept = () => [
    ...['#batch-water', '#setup-temp', '#finish-to', '#suggest-bean', '#suggest-max', '#suggest-note'].map(value),
    boxNamed(page, 'Only mine').element.checked, boxNamed(page, 'Another bean').element.checked,
  ];
  const before = kept();
  expect(before).toEqual(['300', '91', '3:30', 'bean', '3', 'with milk', false, true]);
  await press('Suggest parameters');
  await press('Open'); // the answer comes while the timer is open
  await answered();
  await press('← Cancel brew');
  await flushPromises();
  expect(kept()).toEqual(before);
  expect(page.get('section[aria-labelledby="ai-suggestion"]').text()).toContain('Follows: Finer suits Kenya');
  await press('Log a brew');
  await page.get('#brew-time').setValue('3:20');
  await save();
  await press('Brew again');
  expect(kept()).toEqual(before);
  expect(page.find('.routes').exists()).toBe(false);
});

it("prep: the recipe's default prep starts ticked, and the ticks are saved with the brew", async () => {
  more = { tools: [WDT, RINSE] };
  recipeExtra = { prepToolIds: ['t2'] };
  const { page, press, save } = await start('filter');
  expect([boxNamed(page, 'WDT').element.checked, boxNamed(page, 'Rinse the filter').element.checked]).toEqual([false, true]);
  await boxNamed(page, 'WDT').setValue(true);
  await press('Log a brew');
  await page.get('#brew-time').setValue('3:00');
  await save();
  expect((saved!.toolIds as string[]).sort()).toEqual(['t1', 't2']);
});

const logged = async (reply: object, extra: object = {}) => {
  replies = { ...replies, 'POST /w1/brew-logs': { brewLog: { id: 'log1', analysisDueAt: null, ...reply }, ...extra } };
  const flow = await start('filter');
  await flow.press('Log a brew');
  await flow.page.get('#brew-time').setValue('3:00');
  return flow;
};
const ANALYSIS = { id: 'a1', confidence: null, problem: null, reasoning: 'Under-extracted', nextStep: 'Grind finer', suggestions: [], advice: [], findings: [], helpful: null, createdAt: '2026-10-25T08:00:00.000Z' };

it('saved: asks for an analysis with the note, waits for it, and Brew again stops waiting', async () => {
  replies = { 'POST /log1/analyze': { status: 'queued' }, 'GET /brew-logs/log1': { brewLog: { id: 'log1', latestAnalysis: null, analysisError: null, analysisDueAt: null } } };
  const { page, press, save } = await logged({});
  await save();
  expect(page.get('.saved').text()).toContain('Want a suggestion for your next brew of Onyx Kenya?');
  await page.get('#analyze-note').setValue('papery');
  await press('Get AI suggestion');
  expect(sent.at(-1)).toEqual({ path: '/api/brew-logs/log1/analyze', body: { note: 'papery' } });
  expect(page.text()).toContain('Analyzing your brew…');
  await vi.advanceTimersByTimeAsync(2000);
  const polls = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/brew-logs/log1')).length;
  expect(polls()).toBe(1);
  await press('Brew again');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(polls()).toBe(1);
});

it('saved: an automatic analysis shows when it is due, then its result or its error', async () => {
  const { page, save } = await logged({ analysisDueAt: new Date(Date.now() + 60_000).toISOString() });
  await save();
  expect(page.get('.saved').text()).toContain('An AI suggestion for your next brew of Onyx Kenya is on its way at');
  expect(page.findAll('button').some((b) => b.text() === 'Analyze now')).toBe(true);
  replies = { ...replies, 'GET /brew-logs/log1': { brewLog: { id: 'log1', latestAnalysis: null, analysisError: 'Out of credit', analysisDueAt: null } } };
  await vi.advanceTimersByTimeAsync(63_000);
  await flushPromises();
  expect(page.get('.saved .form-error').text()).toBe('Out of credit');
  replies = { ...replies, 'POST /log1/analyze': { status: 'queued' }, 'GET /brew-logs/log1': { brewLog: { id: 'log1', latestAnalysis: ANALYSIS, analysisError: null, analysisDueAt: null } } };
  await page.findAll('button').find((b) => b.text() === 'Get AI suggestion')!.trigger('click');
  await vi.advanceTimersByTimeAsync(2000);
  await flushPromises();
  expect(page.get('.saved').text()).toContain('Under-extracted');
});

it.each([
  ['queued', "We'll remind you to rate it in 15 min. The AI suggestion comes with the rating."],
  ['off', "The reminder couldn't be set: no notification service is on (Settings → Notifications). Rate it from the journal when you're ready."],
  [undefined, "The reminder couldn't be set. Rate it from the journal when you're ready."],
])('saved: Rate later says what became of the reminder (%s)', async (reminder, text) => {
  signIn({ rateLaterDefault: true });
  more = { channels: [{ enabled: true }] };
  const { page, save } = await logged({}, { reminder });
  await save();
  expect(saved).toMatchObject({ remindToRate: true });
  expect(page.get('.saved p').text()).toBe(text);
});

it('saved: an unrated brew the AI may not see says so', async () => {
  useWorkspaceStore().workspaces[0]!.settings = { ...DEFAULT_WORKSPACE_SETTINGS, aiHidden: ['analyzeUnrated'] };
  const { page, save } = await logged({});
  await save();
  expect(page.get('.saved p').text()).toContain('Rate it in the journal to get an AI suggestion');
});

it("saved: an experiment's cup links back to it", async () => {
  signIn();
  const baseline = { tempC: null, doseGrams: null, ratio: null, waterProfile: null, grindSetting: null };
  const experiment = { id: 'e1', userId: 'u1', name: 'Hotter?', status: 'open', bean: null, recipe: null, grinder: null, baseline, options: [{ key: 'a', tempC: 97 }] };
  replies = { 'GET /experiments/e1': { experiment } };
  const { page, press, value, save } = await start('filter', true, null, '/brew?experiment=e1&option=a');
  expect(value('#setup-temp')).toBe('97');
  await press('Log a brew');
  await page.get('#brew-time').setValue('3:00');
  await save();
  expect(saved).toMatchObject({ experimentId: 'e1', experimentOption: 'a', experimentCountsAsBrew: false });
  expect(page.get('.saved router-link-stub').attributes('to')).toBeDefined();
});

// Easy mode (docs/specs/features/F-EASY-MODE.md): the main choices, the rest under More options.
const FOLDED = ['#batch-ratio', '#setup-rpm', '#setup-bean-in', '#setup-ground-out', '#finish-from', '#finish-to', '#suggest-bean', '#suggest-max', '#suggest-note'];
const shown = (page: VueWrapper, boxes: string[]) => boxes.filter((b) => page.find(b).exists());
const expanded = (page: VueWrapper) => page.get('.more-options > button').attributes('aria-expanded');

it('EASY-MODE-7, 8, 9, 13, 14: easy mode shows the main choices, and folds the rest until it is opened', async () => {
  signIn({ easyMode: true });
  more = { tools: [WDT] };
  grinders = [{ ...grinder('K6', K6), variableSpeed: true }];
  const { page, press, value } = await start('filter');
  await page.get('#grinder').setValue('K6');
  expect(cards(page)).toEqual(["What you're brewing", 'AI suggestion', 'Batch and starting point']);
  expect(shown(page, ['#bean', '#what', '#brewer', '#recipe', '#grinder', '#batch-scale', '#batch-dose', '#batch-water', '#batch-yieldOz', '#setup-temp', '#setup-grind'])).toHaveLength(11);
  expect(shown(page, FOLDED)).toEqual([]);
  expect(page.text()).not.toContain('WDT');
  expect(page.text()).not.toContain('Another recipe');
  expect(page.text()).not.toContain("Preview what's sent");
  expect(boxNamed(page, 'Only mine').element.checked).toBe(true);
  await page.get('#batch-yieldOz').setValue('12');
  expect(Number(value('#batch-water'))).toBeGreaterThan(300); // the yield scales the batch
  expect(expanded(page)).toBe('false');
  await press('More options');
  expect(expanded(page)).toBe('true');
  expect(shown(page, FOLDED)).toEqual(FOLDED);
  for (const text of ['WDT', "Preview what's sent"]) expect(page.text()).toContain(text);
  expect(page.text()).not.toContain('Another recipe');
  expect(page.findAll('#batch-ratio')).toHaveLength(1);
  await press('Open'); // closed again each time setup opens
  await press('← Cancel brew');
  expect(expanded(page)).toBe('false');
  page.unmount();

  hide('brew.rpm', 'brew.grinderWeights', 'brew.window', 'brew.prepTools');
  const hidden = await start('filter');
  await hidden.page.get('#grinder').setValue('K6');
  await hidden.press('More options');
  expect(shown(hidden.page, FOLDED)).toEqual(['#batch-ratio', '#suggest-bean', '#suggest-max', '#suggest-note']);
  expect(hidden.page.text()).not.toContain('WDT');
});

it('EASY-MODE-7, 9: an espresso shows its dose and shot, a cold brew folds where and how long it steeps', async () => {
  signIn({ easyMode: true });
  const shot = await start('espresso');
  expect(shown(shot.page, ['#batch-dose', '#batch-yield', '#batch-ratio'])).toEqual(['#batch-dose', '#batch-yield']);
  await shot.press('More options');
  await shot.page.get('#batch-ratio').setValue('2.5');
  expect(shot.value('#batch-yield')).toBe('45');
  shot.page.unmount();
  recipeStyle = COLD;
  const { page, press } = await start('filter');
  const steep = ['#steep-temp', '#steep-from', '#steep-to'];
  expect(shown(page, steep)).toEqual([]);
  await press('More options');
  expect(shown(page, steep)).toEqual(steep);
});

it('EASY-MODE-10: folded values are saved with the brew', async () => {
  signIn({ easyMode: true });
  more = { tools: [WDT, RINSE] };
  recipeExtra = { prepToolIds: ['t2'], expectedFinishMinSec: 180, expectedFinishMaxSec: 210 };
  const { page, press, save } = await start('filter');
  await press('More options');
  await page.get('#setup-bean-in').setValue('18.4');
  await press('More options');
  expect(shown(page, FOLDED)).toEqual([]);
  await press('Log a brew');
  await page.get('#easy-time').setValue('3:00');
  await save();
  expect(saved).toMatchObject({ toolIds: ['t2'], expectedFinishMinSec: 180, expectedFinishMaxSec: 210, beanWeightInGrams: 18.4 });
});

it('EASY-MODE-11: a folded value that stops the brew opens More options, which stays open until it is fixed', async () => {
  signIn({ easyMode: true });
  recipeExtra = { expectedFinishMinSec: 210, expectedFinishMaxSec: 180 }; // ends before it begins
  const { page, press } = await start('filter');
  expect(expanded(page)).toBe('true');
  expect(page.find('.window .field-error').exists()).toBe(true);
  expect(disabled(page, 'Open')).toBe(true);
  await press('More options');
  expect(expanded(page)).toBe('true');
  await page.get('#finish-to').setValue('3:45');
  expect(expanded(page)).toBe('true'); // not taken away while typing
  expect(disabled(page, 'Open')).toBe(false);
  await page.get('#batch-ratio').setValue('0');
  await press('More options');
  expect(expanded(page)).toBe('true');
  await page.get('#batch-ratio').setValue('15');
  await press('More options');
  expect(expanded(page)).toBe('false');
  await page.get('#batch-dose').setValue('0'); // in view already
  expect(expanded(page)).toBe('false');
});

it('EASY-MODE-12: Suggest shows its main pick only, and asks the same as in normal mode', async () => {
  const ask = async (easyMode: boolean) => {
    useWorkspaceStore().workspaces[0]!.settings = { ...DEFAULT_WORKSPACE_SETTINGS, suggestAlternatives: ['recipe'], suggestMaxBrews: 7 };
    signIn({ easyMode });
    replies = suggestReplies();
    const flow = await start('filter');
    await flow.press('Suggest parameters');
    const { body } = sent.at(-1)!;
    await answered();
    return { ...flow, body, card: flow.page.get('section[aria-labelledby="ai-suggestion"]') };
  };
  const normal = await ask(false);
  expect(normal.card.text()).toContain('Hotter');
  normal.page.unmount();
  localStorage.clear();
  const { page, press, value, body, card } = await ask(true);
  expect(body).toEqual(normal.body);
  expect(body).toMatchObject({ alternatives: ['recipe'], maxBrews: 7, mine: true });
  expect(card.text()).toContain('More extraction');
  for (const text of ['Hotter', 'main pick', 'Or try', 'Sweet']) expect(card.text()).not.toContain(text);
  expect(page.findAll('button').filter((b) => b.text() === 'Use these values')).toHaveLength(1);
  // Alternatives aren't shown in easy mode, so More options doesn't offer "Also suggest".
  await press('More options');
  expect(page.find('.suggest-alts').exists()).toBe(false);
  await press('Use these values');
  expect(value('#setup-temp')).toBe('96');
});

it("EASY-MODE-9, 12: without a model there is no Suggest, and the bean's history is under More options", async () => {
  signIn({ easyMode: true });
  replies = {
    'GET /w1/ai-config': { available: false },
    'GET /b1/suggest-history': { history: { brews: 7, firstAt: null, lastAt: null, recipes: [], brewers: [] } },
  };
  const { page, press } = await start('filter');
  await flushPromises();
  expect(cards(page)).toEqual(["What you're brewing", 'Batch and starting point']);
  await press('More options');
  expect(page.get('.more-options').text()).toContain('Brewed 7×');
  expect(page.findAll('button').some((b) => b.text().startsWith('Suggest'))).toBe(false);
  expect(shown(page, ['#suggest-max', '#suggest-note'])).toEqual([]);
});

it("EASY-MODE-44: an experiment's cup uses the normal setup and log form", async () => {
  signIn({ easyMode: true });
  const baseline = { tempC: null, doseGrams: null, ratio: null, waterProfile: null, grindSetting: null };
  const experiment = { id: 'e1', userId: 'u1', name: 'Hotter?', status: 'open', bean: null, recipe: null, grinder: null, baseline, options: [{ key: 'a', tempC: 97 }] };
  replies = { 'GET /experiments/e1': { experiment } };
  const { page, press, value } = await start('filter', true, null, '/brew?experiment=e1&option=a');
  expect(page.find('.more-options').exists()).toBe(false);
  expect(shown(page, ['#batch-ratio', '#finish-from', '#suggest-max'])).toHaveLength(3);
  expect(value('#setup-temp')).toBe('97');
  await press('Log a brew');
  expect(page.find('#brew-dose').exists()).toBe(true);
  expect(page.text()).toContain('How was it?');
});

it('EASY-MODE-15: an espresso by volume is typed in ml and saved as grams, with the live weight in grams', async () => {
  signIn({ easyMode: true, easyEspressoBy: 'volume' });
  const { page, press } = await start('espresso');
  expect(page.get('label[for="batch-yield"]').text()).toBe('Shot (ml)');
  expect(page.text()).toContain('Measure without the crema');
  expect(page.get('.recipe-summary').text()).toContain('18 g → 36 ml');
  await page.get('#batch-yield').setValue('40');
  await press('Open');
  expect(page.get('.amounts').text()).toBe('18 g → 40 ml · 1:2.2');
  await hold(0, 0.5);
  await press('Start');
  await hold(38.2);
  expect(page.get('.timer-weight').text()).toMatch(/^38\.2 g \/ 40 ml/);
  await press('Finish');
  expect(saved).toMatchObject({ actualDoseGrams: 18, actualYieldGrams: 38.2 });
});

it('EASY-MODE-3, 15: by weight, and in normal mode, the shot is in grams', async () => {
  for (const preferences of [{ easyMode: true }, { easyMode: false, easyEspressoBy: 'volume' as const }]) {
    signIn(preferences);
    const { page } = await start('espresso');
    expect(page.get('label[for="batch-yield"]').text()).toBe('Shot (g)');
    expect(page.text()).not.toContain('crema');
    page.unmount();
  }
});

it('EASY-MODE-16: an easy mode brew needs a valid dose and water (espresso: the shot) to start', async () => {
  signIn({ easyMode: true });
  for (const [kind, box] of [['filter', '#batch-water'], ['espresso', '#batch-yield']] as const) {
    const { page } = await start(kind);
    const blocked = () => [disabled(page, 'Open'), disabled(page, 'Log a brew')];
    expect(blocked()).toEqual([false, false]);
    for (const [field, bad, good] of [['#batch-dose', '', '18'], ['#batch-dose', '1000', '18'], [box, '0', '40'], [box, '10000', '40']] as const) {
      await page.get(field).setValue(bad);
      expect(blocked(), `${kind} ${field} ${bad}`).toEqual([true, true]);
      await page.get(field).setValue(good);
      expect(blocked(), `${kind} ${field} ${good}`).toEqual([false, false]);
    }
    page.unmount();
  }
});

it('EASY-MODE-16: without a recipe, easy mode asks for the dose and water on setup', async () => {
  signIn({ easyMode: true });
  const { page, press, save } = await start('filter', false);
  await page.get('#what').setValue('none');
  expect(disabled(page, 'Open')).toBe(true);
  expect(page.get('.setup-missing').text()).toBe('Enter a valid dose and water.');
  await page.get('#batch-dose').setValue('15');
  expect(disabled(page, 'Open')).toBe(true);
  await page.get('#batch-water').setValue('250');
  expect(disabled(page, 'Open')).toBe(false);
  await press('Log a brew');
  await page.get('#easy-time').setValue('3:00');
  await save();
  expect(saved).toMatchObject({ actualDoseGrams: 15, actualWaterGrams: 250 });
  page.unmount();

  signIn(); // normal mode asks on the log form, as before
  const normal = await start('filter', false);
  await normal.page.get('#what').setValue('none');
  expect(normal.page.find('#batch-dose').exists()).toBe(false);
  expect(disabled(normal.page, 'Open')).toBe(false);
});

// Easy mode's Finish: the brew is saved without the log form (EASY-MODE-17 to 22, 52, 53).
const V60 = { targetDoseGrams: 15, targetTempC: 93 };
const timed = async (press: (label: string) => Promise<void>, seconds: number) => {
  await press('Open');
  await press('Start');
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  await press('Finish');
};
const heading = (page: VueWrapper) => page.get('main h1').text();

it('EASY-MODE-17, 19: a V60 without a scale is saved at Finish, with no yield and no log form', async () => {
  signIn({ easyMode: true });
  useScaleStore().setSwitch(false);
  recipeExtra = V60;
  brewerTrigger = null;
  more = { waterProfiles: [{ id: 'tap', name: 'Tap', isDefault: true, archivedAt: null }] };
  const { page, press } = await start('filter');
  await timed(press, 170);
  expect(saves).toHaveLength(1);
  expect(saved).toMatchObject({
    beanId: 'b1', recipeId: 'r1', actualDoseGrams: 15, actualWaterGrams: 250, actualTempC: 93, actualTimeSec: 170, actualYieldGrams: null, rating: null,
    targetDoseGrams: 15, targetWaterGrams: 250, forMe: true, guestIds: [], unnamedGuests: 0, waterProfileId: 'tap', id: expect.any(String), timestamp: expect.any(String),
  });
  expect(heading(page)).toBe('How did it taste?');
  expect(page.find('.unsaved').exists()).toBe(false);
});

it('EASY-MODE-17, 18: a latte saves the weight on the scale; without a scale, the target in ml as grams', async () => {
  signIn({ easyMode: true, easyEspressoBy: 'volume' });
  more = { vessels: [{ id: 'v1', name: 'Cup', weightGrams: 300, archivedAt: null }] };
  recipeExtra = { defaultVesselId: 'v1' } as Partial<Recipe>;
  const weighed = await start('espresso');
  await weighed.brew(37.2);
  expect(saved).toMatchObject({ actualDoseGrams: 18, actualYieldGrams: 37.2, actualWaterGrams: null, vesselId: null });
  weighed.page.unmount();
  useScaleStore().setSwitch(false);
  const { press } = await start('espresso');
  await timed(press, 28);
  expect(saved).toMatchObject({ actualYieldGrams: 36, actualTimeSec: 28, vesselId: null });
});

it('EASY-MODE-17: the finish offset comes off the time, and marks and prep weights are saved', async () => {
  signIn({ easyMode: true });
  recipeExtra = { finishOffsetSec: 4 };
  recipeSteps = [...WEIGHED_PREP, step({ stepType: 'pour', targetWaterGrams: 250, advance: 'tap', durationSec: 30 }), step({ stepType: 'wait' })];
  const { page, press } = await start('filter');
  await press('Open');
  await page.get('#prep-weight').setValue('18.3');
  await press('Done');
  await page.get('#prep-weight').setValue('17.9');
  await press('Done');
  await press('Start');
  await vi.advanceTimersByTimeAsync(20_000);
  await press('Next');
  await vi.advanceTimersByTimeAsync(40_000);
  await press('Finish');
  expect(saved).toMatchObject({ actualTimeSec: 56, beanWeightInGrams: 18.3, groundWeightOutGrams: 17.9, actualDoseGrams: 17.9, marks: [{ kind: 'step_end', stepOrder: 3, atSec: 20 }] });
});

it("Brew again in easy mode starts without the last brew's weights and note for the AI", async () => {
  signIn({ easyMode: true });
  recipeSteps = WEIGHED_PREP;
  const { page, press, value } = await start('filter');
  await press('Open');
  await page.get('#prep-weight').setValue('18.3');
  await press('Done');
  await page.get('#prep-weight').setValue('17.9');
  await press('Done');
  await press('Start');
  await vi.advanceTimersByTimeAsync(60_000);
  await press('Finish');
  expect(saved).toMatchObject({ beanWeightInGrams: 18.3, groundWeightOutGrams: 17.9 });
  await press('Not now');
  page.getComponent(BrewSaved).vm.$emit('update:note', 'papery');
  await press('Brew again');
  await press('More options');
  expect(['#setup-bean-in', '#setup-ground-out'].map(value)).toEqual(['', '']);
  await press('Log a brew without the timer');
  await page.get('#easy-time').setValue('3:00');
  await page.get('form').trigger('submit');
  await flushPromises();
  expect(saves).toHaveLength(2);
  expect(saved).toMatchObject({ beanWeightInGrams: null, groundWeightOutGrams: null });
  expect(page.getComponent(BrewSaved).props('note')).toBe('');
});

it("Brew again empties the log form's measurements, scores and guests", async () => {
  signIn();
  guests = [{ id: 'sam', name: 'Sam', archivedAt: null } as Guest];
  const { page, press, value, save } = await start('espresso');
  const boxes = ['#brew-yield', '#brew-tds', '#brew-first-drop', '#brew-bean-in', '#brew-ground-out'];
  await press('Log a brew');
  await page.get('#brew-time').setValue('0:28');
  for (const [i, typed] of ['36.4', '9.5', '7', '18.3', '17.9'].entries()) await page.get(boxes[i]!).setValue(typed);
  await page.get('input[name="brew-taste-body"][value="4"]').trigger('click');
  await boxNamed(page, 'For a guest').setValue(true);
  await boxNamed(page, 'Sam').setValue(true);
  await save();
  expect(saved).toMatchObject({ actualYieldGrams: 36.4, tdsPercent: 9.5, body: 4, guestIds: ['sam'], beanWeightInGrams: 18.3, marks: [{ kind: 'first_drop', atSec: 7 }] });
  await press('Brew again');
  await press('Log a brew');
  expect(boxes.map(value)).toEqual(['', '', '', '', '']);
  await page.get('#brew-time').setValue('0:30');
  await page.get('#brew-yield').setValue('35');
  await save();
  expect(saves).toHaveLength(2);
  expect(saved).toMatchObject({ actualYieldGrams: 35, tdsPercent: null, body: null, forMe: true, guestIds: [], beanWeightInGrams: null, groundWeightOutGrams: null, marks: [] });
});

const REPEATED = {
  id: 'old', brewedBy: { id: 'u1' }, beanId: 'b1', recipeId: 'r1', brewerId: 'filter', drinkId: null, grinderId: null, waterProfileId: null, vesselId: null, servingSize: null, actualDoseGrams: 18, actualWaterGrams: 250,
  actualIceGrams: null, targetDoseGrams: null, actualTempC: 94, stepTempShiftC: null, actualGrindSetting: null, dilutionRatio: null, expectedFinishMinSec: null, beanWeightInGrams: null,
  groundWeightOutGrams: null, tools: [], guests: [{ id: 'sam', name: 'Sam' }], forMe: false, unnamedGuests: 0,
} as unknown as BrewLog;
it('EASY-MODE-20: guests are saved only from a repeated brew, and not with the next one', async () => {
  signIn({ easyMode: true, repeatKeeps: KEEPS_GUESTS });
  guests = [{ id: 'sam', name: 'Sam', archivedAt: null } as Guest];
  const { press } = await start('filter', true, REPEATED);
  await timed(press, 60);
  expect(saved).toMatchObject({ forMe: false, guestIds: ['sam'] });
  await press('Not now');
  await press('Brew again');
  await timed(press, 60);
  expect(saves).toHaveLength(2);
  expect(saved).toMatchObject({ forMe: true, guestIds: [] });
  expect(saves[0]!.id).not.toBe(saves[1]!.id);
});

it('EASY-MODE-21, 22: a failed save keeps the brew, asks before leaving, and Try again sends the same', async () => {
  signIn({ easyMode: true });
  const { page, press } = await start('filter');
  onSave = async () => Response.json({ error: 'The database is down' }, { status: 500 });
  await timed(press, 60);
  expect(heading(page)).toBe('Not saved yet');
  expect(page.get('main [role="alert"]').text()).toBe('The database is down');
  useBrewSessionStore().requestRestart(); // Brew in the header
  await flushPromises();
  expect(page.get<HTMLDialogElement>('dialog.confirm').element.open).toBe(true);
  await press('Keep brewing');
  onSave = () => new Promise(() => {});
  await press('Try again');
  expect(heading(page)).toBe('Saving…');
  await vi.advanceTimersByTimeAsync(15_000);
  expect(heading(page)).toBe('Not saved yet');
  onSave = null;
  await press('Try again');
  expect(heading(page)).toBe('How did it taste?');
  expect(saves).toHaveLength(3);
  expect(saves[1]).toEqual(saves[0]);
  expect(saves[2]).toEqual(saves[0]);
});

it('EASY-MODE-21: a brew saved while leaving was being asked about goes on without an answer', async () => {
  signIn({ easyMode: true });
  const { page, press } = await start('filter');
  let answer = (_: Response): void => {};
  onSave = () => new Promise((resolve) => (answer = resolve));
  await timed(press, 60);
  useBrewSessionStore().requestRestart();
  await flushPromises();
  expect(page.get<HTMLDialogElement>('dialog.confirm').element.open).toBe(true);
  answer(Response.json({ brewLog: SAVED }));
  await flushPromises();
  expect(page.get<HTMLDialogElement>('dialog.confirm').element.open).toBe(false);
  expect(heading(page)).toBe('New brew');
});

it('EASY-MODE-5: a brew finishes in the mode it started in', async () => {
  signIn({ easyMode: true });
  const { page, press } = await start('filter');
  await press('Open');
  await press('Start');
  signIn({ easyMode: false });
  await flushPromises();
  await press('Finish');
  expect(saves).toHaveLength(1);
  await press('Not now');
  await press('Brew again');
  await press('Open');
  await press('Start');
  signIn({ easyMode: true });
  await flushPromises();
  await press('Finish');
  expect(saves).toHaveLength(1);
  expect(heading(page)).toBe('How was it?');
});

it("EASY-MODE-52, 53: mistyped optional values show on setup, don't stop the brew, and are named after saving", async () => {
  signIn({ easyMode: true });
  grinders = [{ ...grinder('Plain', PLAIN_DIAL), variableSpeed: true }];
  const { page, press } = await start('filter');
  await page.get('#grinder').setValue('Plain');
  await flushPromises();
  await page.get('#setup-temp').setValue('930');
  await page.get('#setup-grind').setValue('2o');
  expect(expanded(page)).toBe('false'); // both are in view
  await press('More options');
  const errorBy = (box: string) => page.get(box).element.closest('.field')!.querySelector('.field-error')?.textContent;
  for (const [box, typed, error] of [['#setup-rpm', '10', 'Must be at least 50'], ['#setup-bean-in', '18g', 'Enter a number'], ['#setup-ground-out', 'x', 'Enter a number']] as const) {
    await page.get(box).setValue(typed);
    expect(errorBy(box), box).toBe(error);
    await press('More options');
    expect(expanded(page), box).toBe('true');
    if (box !== '#setup-ground-out') await page.get(box).setValue('');
  }
  await page.get('#setup-ground-out').setValue('18.'); // on the way to 18.5
  expect(errorBy('#setup-ground-out')).toBeUndefined();
  await page.get('#setup-ground-out').setValue('');
  expect([errorBy('#setup-temp'), errorBy('#setup-grind')]).toEqual(['Must be at most 100', 'Enter a number']);
  expect(disabled(page, 'Open')).toBe(false);
  await timed(press, 60);
  expect(saved).toMatchObject({ actualDoseGrams: 18, actualWaterGrams: 250, actualTempC: null, actualGrindSetting: null });
  expect(page.findAll('.unsaved p').map((p) => p.text())).toEqual(["Water temp “930” wasn't saved: Must be at most 100.", "Grind setting “2o” wasn't saved: Enter a number."]);
  expect(page.findComponent<typeof RouterLink>('.unsaved router-link-stub').props('to')).toEqual({ name: 'journal-entry', params: { id: 'log1' }, query: { edit: '1' } });
});

it('EASY-MODE-52, 53: a cold brew starts steeping without a mistyped value too', async () => {
  signIn({ easyMode: true });
  recipeStyle = COLD;
  replies = { 'POST /w1/brew-logs': { brewLog: { id: 'log1', timestamp: '2026-10-25T08:00:00.000Z', steepMinHours: null, steepMaxHours: null } } };
  const { page, press } = await start('filter');
  await page.get('#setup-temp').setValue('cold');
  await press('Start steep');
  await press('Start steeping');
  expect(saved).toMatchObject({ steeping: true, actualTempC: null, actualTimeSec: 0 });
  expect(page.get('.unsaved').text()).toContain('Water temp “cold” wasn\'t saved');
  expect(page.get('.saved').text()).toContain("open it in the journal and tap It's ready."); // EASY-MODE-33
});

// The rating page after it (EASY-MODE-23 to 29).
it('EASY-MODE-23, 26: Done and Not now both go on to Brew saved, rated or not', async () => {
  signIn({ easyMode: true });
  const { page, press } = await start('filter');
  const savedPage = () => page.getComponent(BrewSaved).props();
  await timed(press, 60);
  useBrewSessionStore().requestRestart(); // saved: Brew in the header doesn't ask
  await flushPromises();
  expect(heading(page)).toBe('New brew');
  await timed(press, 60);
  await press('Not now');
  expect(heading(page)).toBe('Brew saved ✓');
  expect(savedPage()).toMatchObject({ logId: 'log1', unrated: true, dueAt: null });
  await press('Brew again');
  await timed(press, 60);
  replies = { 'PATCH /brew-logs/log1': { brewLog: { ...SAVED, rating: 4, analysisDueAt: '2026-12-30T12:00:00.000Z' } } };
  await page.get('input[type="radio"][value="4"]').trigger('click');
  await press('Done');
  expect(sent.at(-1)).toMatchObject({ body: { rating: 4, quickTastes: [] } });
  expect(heading(page)).toBe('Brew saved ✓');
  expect(savedPage()).toMatchObject({ unrated: false, dueAt: '2026-12-30T12:00:00.000Z' });
});

it('EASY-MODE-30: Finish asks for a reminder only with Rate later on and a working service', async () => {
  const on = [{ enabled: true }];
  for (const { rateLaterDefault, rateReminders, channels } of [
    { rateLaterDefault: false, rateReminders: true, channels: on },
    { rateLaterDefault: true, rateReminders: false, channels: on },
    { rateLaterDefault: true, rateReminders: true, channels: [{ enabled: false }] },
  ]) {
    signIn({ easyMode: true, rateLaterDefault, rateReminders });
    more = { channels };
    const { page, press } = await start('filter');
    await timed(press, 60);
    expect(saved).not.toHaveProperty('remindToRate');
    await press('Not now');
    expect(page.getComponent(BrewSaved).props('reminder')).toBeNull();
    page.unmount();
  }
  signIn({ easyMode: true, rateLaterDefault: true });
  more = { channels: on };
  const { page, press } = await start('filter');
  const reminder = () => page.getComponent(BrewSaved).props('reminder');
  onSave = async () => Response.json({ brewLog: SAVED, reminder: 'queued' });
  await timed(press, 60);
  expect(saved).toMatchObject({ remindToRate: true });
  await press('Not now');
  expect(reminder()).toBe('queued');
  // Stars, a quick taste or a guest stop it, so the page doesn't promise it.
  for (const rated of [{ rating: 4 }, { quickTastes: ['too_weak'] }, { guests: [{ id: 'sam', name: 'Sam' }] }, { unnamedGuests: 1 }]) {
    await press('Brew again');
    await timed(press, 60);
    replies = { 'PATCH /brew-logs/log1': { brewLog: { ...SAVED, ...rated } } };
    await press('Too weak');
    await press('Done');
    expect(reminder()).toBeNull();
  }
});

it('EASY-MODE-20, 30: a repeat is just for you unless Who it’s for is kept, and a brew for a guest asks for no reminder', async () => {
  guests = [{ id: 'sam', name: 'Sam', archivedAt: null } as Guest];
  more = { channels: [{ enabled: true }] };
  signIn({ easyMode: true, rateLaterDefault: true });
  const plain = await start('filter', true, REPEATED);
  await timed(plain.press, 60);
  expect(saved).toMatchObject({ forMe: true, guestIds: [], remindToRate: true });
  plain.page.unmount();
  signIn({ easyMode: true, rateLaterDefault: true, repeatKeeps: KEEPS_GUESTS });
  const kept = await start('filter', true, REPEATED);
  await timed(kept.press, 60);
  expect(saved).toMatchObject({ forMe: false, guestIds: ['sam'] });
  expect(saved).not.toHaveProperty('remindToRate');
});

it('EASY-MODE-28: Undo goes back to setup with the same choices, and the next Finish saves a new brew', async () => {
  signIn({ easyMode: true });
  grinders = [grinder('Plain', PLAIN_DIAL)];
  const { page, press, value, brew } = await start('filter');
  await page.get('#grinder').setValue('Plain');
  await flushPromises();
  await page.get('#setup-temp').setValue('91');
  await page.get('#setup-grind').setValue('2o');
  await brew(251.2);
  expect(saved).toMatchObject({ actualWaterGrams: 251, actualTempC: 91 });
  await press('Undo');
  expect(heading(page)).toBe('New brew');
  expect([value('#bean'), value('#grinder'), value('#setup-temp'), value('#setup-grind')]).toEqual(['b1', 'Plain', '91', '2o']);
  await page.get('#setup-grind').setValue('20');
  useScaleStore().setSwitch(false);
  await timed(press, 60);
  expect(saves).toHaveLength(2);
  expect(saved).toMatchObject({ actualWaterGrams: 250, actualTempC: 91, actualGrindSetting: 20 }); // the plan's water, not the undone brew's
  expect(saves[1]!.id).not.toBe(saves[0]!.id);
  expect(page.find('.unsaved').exists()).toBe(false);
});

it('EASY-MODE-28: Undo keeps the brew it repeats, with its guests', async () => {
  signIn({ easyMode: true, repeatKeeps: KEEPS_GUESTS });
  guests = [{ id: 'sam', name: 'Sam', archivedAt: null } as Guest];
  const { press } = await start('filter', true, REPEATED);
  await timed(press, 60);
  await press('Undo');
  await timed(press, 60);
  expect(saves).toHaveLength(2);
  expect(saved).toMatchObject({ forMe: false, guestIds: ['sam'] });
});

// Without the timer: the rating page comes first (EASY-MODE-45 to 47).
const patches = () => sent.filter((s) => s.path.endsWith('/brew-logs/log1'));
const lostAnswer = () => Promise.reject(new TypeError('Failed to fetch'));

it('EASY-MODE-45 to 47, 53: without the timer, Done saves the setup with the time, and nothing is saved before', async () => {
  signIn({ easyMode: true });
  recipeExtra = V60;
  const { page, press, save } = await start('filter');
  await page.get('#setup-grind').setValue('2o');
  await press('Log a brew without the timer');
  expect(heading(page)).toBe('How did it taste?');
  expect(page.find('#brew-dose').exists()).toBe(false);
  await save();
  expect(page.get('.field-error').text()).toContain('Use m:ss');
  await page.get('#easy-time').setValue('2:50');
  await page.get('input[type="radio"][value="4"]').trigger('click');
  await press('Too weak');
  expect(saves).toEqual([]);
  replies = { 'POST /w1/brew-logs': { brewLog: { ...SAVED, rating: 4 } } };
  await save();
  expect(saves).toHaveLength(1);
  expect(saved).toMatchObject({ actualDoseGrams: 15, actualWaterGrams: 250, actualTempC: 93, actualTimeSec: 170, actualYieldGrams: null, rating: 4, drinkRating: null, quickTastes: ['too_weak'], forMe: true, guestIds: [], marks: [] });
  expect(sent.filter((s) => s.path.includes('/brew-logs'))).toHaveLength(1);
  expect(heading(page)).toBe('Brew saved ✓');
  expect(page.getComponent(BrewSaved).props()).toMatchObject({ logId: 'log1', unrated: false });
  expect(page.get('.unsaved').text()).toContain("Grind setting “2o” wasn't saved");
  await press('Brew again');
  await press('Log a brew without the timer');
  expect(page.get<HTMLInputElement>('#easy-time').element.value).toBe('');
  expect(page.find('input[type="radio"]:checked').exists()).toBe(false);
});

it('EASY-MODE-46: a finished cold brew asks for its steep time, and is not saved as steeping', async () => {
  signIn({ easyMode: true });
  recipeStyle = COLD;
  const { page, press, save } = await start('filter');
  await press('Log a finished one');
  expect(page.get('label[for="easy-time"]').text()).toBe('Steep time*');
  await page.get('#easy-time').setValue('16:00:00');
  await save();
  expect(saved).toMatchObject({ actualTimeSec: 57_600 });
  expect(saved).not.toHaveProperty('steeping');
});

it('EASY-MODE-20, 45: an espresso saves its planned shot, and a repeat keeps its guests', async () => {
  signIn({ easyMode: true, repeatKeeps: KEEPS_GUESTS });
  const espresso = await start('espresso');
  await espresso.press('Log a brew without the timer');
  await espresso.page.get('#easy-time').setValue('0:28');
  await espresso.save();
  expect(saved).toMatchObject({ actualYieldGrams: 36, actualWaterGrams: null, actualTimeSec: 28 });
  espresso.page.unmount();
  guests = [{ id: 'sam', name: 'Sam', archivedAt: null } as Guest];
  const { page, press, save } = await start('filter', true, REPEATED);
  await press('Log a brew without the timer');
  expect(page.get('.who-line').text()).toContain('For Sam');
  await page.get('#easy-time').setValue('3:00');
  await save();
  expect(saved).toMatchObject({ forMe: false, guestIds: ['sam'] });
});

it('EASY-MODE-47: a lost answer, then changes through Back to setup: the saved brew gets the changed values', async () => {
  signIn({ easyMode: true });
  const { page, press, value, save } = await start('filter');
  await press('Log a brew without the timer');
  await page.get('#easy-time').setValue('2:50');
  await page.get('input[type="radio"][value="4"]').trigger('click');
  await press('Too weak');
  onSave = lostAnswer;
  await save();
  expect(page.get('main [role="alert"]').text()).toContain('Not saved yet');
  useBrewSessionStore().requestRestart(); // leaving asks first
  await flushPromises();
  expect(page.get<HTMLDialogElement>('dialog.confirm').element.open).toBe(true);
  await press('Keep brewing');
  await press('Back to setup');
  expect(value('#bean')).toBe('b1');
  await page.get('#setup-temp').setValue('91');
  await press('Log a brew without the timer');
  expect(value('#easy-time')).toBe('2:50');
  expect(page.get<HTMLInputElement>('input[type="radio"][value="4"]').element.checked).toBe(true);
  await press('Too weak'); // cleared
  onSave = null;
  replies = { 'PATCH /brew-logs/log1': { brewLog: { ...SAVED, rating: 4 } } };
  await save();
  expect(saves).toHaveLength(2);
  expect(saves[1]).toEqual(saves[0]);
  expect(patches()).toEqual([{ path: expect.any(String), body: { actualTempC: 91, quickTastes: [] } }]);
  expect(heading(page)).toBe('Brew saved ✓');
});

it('EASY-MODE-47: brewing with the timer after a failed save is a new brew', async () => {
  signIn({ easyMode: true });
  const { page, press, save } = await start('filter');
  await press('Log a brew without the timer');
  await page.get('#easy-time').setValue('2:50');
  onSave = lostAnswer;
  await save();
  await press('Back to setup');
  onSave = null;
  await timed(press, 60);
  expect(heading(page)).toBe('How did it taste?');
  expect(saves[1]!.id).not.toBe(saves[0]!.id);
  expect(patches()).toEqual([]);
});
