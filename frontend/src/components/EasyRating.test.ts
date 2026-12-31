import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BrewLog, Guest } from '../api/types';
import type { UnsavedValue } from '../composables/useEasySave';
import { DEFAULT_WORKSPACE_SETTINGS } from '../composables/usePreferences';
import { useWorkspaceStore } from '../stores/workspace';
import EasyRating from './EasyRating.vue';

let sent: { method: string; body: Record<string, unknown> | null }[];
let answer: () => Response | null; // instead of a server that saves
let hiddenFields: string[];
beforeEach(() => {
  setActivePinia(createPinia());
  sent = [];
  answer = () => null;
  hiddenFields = [];
});
afterEach(() => vi.unstubAllGlobals());

const guest = (id: string, name: string) => ({ id, name, archivedAt: null }) as Guest;
const brew = (over: Partial<BrewLog> = {}) =>
  ({ id: 'log1', drink: null, rating: null, drinkRating: null, quickTastes: null, forMe: true, guests: [], unnamedGuests: 0, ...over }) as unknown as BrewLog;

function open(log = brew(), unsaved: UnsavedValue[] = [], later = false, steep?: BrewLog) {
  const workspaces = useWorkspaceStore();
  workspaces.workspaces = [{ id: 'w1', name: 'Home', slug: 'home', isPublicMenuEnabled: false, role: 'owner', settings: { ...DEFAULT_WORKSPACE_SETTINGS, hiddenFields }, createdAt: '' }];
  workspaces.select('w1');
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const body = init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : null;
    sent.push({ method: init.method!, body });
    return answer() ?? (init.method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json({ brewLog: { ...log, ...body } }));
  }));
  const page = mount(EasyRating, { props: { log, guests: [guest('sam', 'Sam'), guest('ana', 'Ana')], unsaved, later, steep }, global: { stubs: { RouterLink: true } } });
  const button = (label: string) => page.findAll('button').find((b) => b.text().startsWith(label))!;
  const press = async (label: string) => {
    await button(label).trigger('click');
    await flushPromises();
  };
  const stars = (n: number) => page.get(`input[type="radio"][value="${n}"]`).trigger('click');
  const canSave = () => !(button('Done').element as HTMLButtonElement).disabled;
  const box = (label: string) => page.findAll('label.checkbox').find((l) => l.text() === label)!.get<HTMLInputElement>('input');
  return { page, button, press, stars, canSave, box };
}

it('EASY-MODE-23, 25, 26: stars of a plain coffee are its rating, saved with the quick tastes', async () => {
  const { page, press, stars, canSave } = open();
  expect(canSave()).toBe(false);
  await stars(4);
  await press('Too weak');
  await press('Done');
  expect(sent).toEqual([{ method: 'PATCH', body: { rating: 4, quickTastes: ['too_weak'], forMe: true, guestIds: [], unnamedGuests: 0 } }]);
  expect(page.emitted<[BrewLog]>('done')![0]![0]).toMatchObject({ id: 'log1', rating: 4, quickTastes: ['too_weak'] });
});

it('EASY-MODE-25: a drink with ingredients gets the stars as its drinkRating, one without as the rating', async () => {
  const latte = open(brew({ drink: { hasIngredients: true } as BrewLog['drink'] }));
  await latte.stars(4);
  await latte.press('Done');
  expect(sent[0]!.body).toMatchObject({ drinkRating: 4 });
  expect(sent[0]!.body).not.toHaveProperty('rating');
  const black = open(brew({ drink: { hasIngredients: false } as BrewLog['drink'] }));
  await black.stars(3);
  await black.press('Done');
  expect(sent[1]!.body).toMatchObject({ rating: 3 });
  expect(sent[1]!.body).not.toHaveProperty('drinkRating');
});

it('EASY-MODE-26: Done is off while nothing has changed; any one of the three is enough', async () => {
  const { page, button, press, stars, canSave, box } = open();
  await stars(4);
  expect(canSave()).toBe(true);
  await stars(4); // cleared again
  expect(canSave()).toBe(false);
  await press('Just right');
  expect(canSave()).toBe(true);
  await press('Just right');
  expect(canSave()).toBe(false);
  await press('For you');
  await box('For a guest').setValue(true);
  expect(canSave()).toBe(true); // for one guest
  await press('For 1 guest'); // collapse and reopen: naming a guest still replaces the default unnamed one
  await press('For 1 guest');
  await box('Sam').setValue(true);
  expect(button('For Sam').exists()).toBe(true);
  expect(canSave()).toBe(true);
  await press('Not now');
  expect(sent).toEqual([]);
  expect(page.emitted<[BrewLog]>('done')![0]![0]).toMatchObject({ id: 'log1', rating: null });
});

it("EASY-MODE-48: who it's for is one folded line with the names, and can't be nobody", async () => {
  const { button, press, box, page } = open(brew({ forMe: false, guests: [{ id: 'sam', name: 'Sam' }] }));
  expect(button('For Sam').attributes('aria-expanded')).toBe('false');
  expect(page.find('.for-who').exists()).toBe(false);
  await press('For Sam');
  await box('Me').setValue(true);
  expect(button('For you and Sam').attributes('aria-expanded')).toBe('true');
  await box('Me').setValue(false);
  await box('Sam').setValue(false);
  await press('Just right');
  await press('Done');
  expect(page.get('[role="alert"]').text()).toBe('Pick who it was for');
  await press('For'); // stays open until someone is picked
  expect(page.find('.for-who').exists()).toBe(true);
  expect(sent).toEqual([]);
  await box('Ana').setValue(true);
  await press('Done');
  expect(sent[0]!.body).toMatchObject({ forMe: false, guestIds: ['ana'] });
});

it("EASY-MODE-48: hidden when Settings → Fields hides it", () => {
  hiddenFields = ['brew.forWho'];
  expect(open().button('For')).toBeUndefined();
});

it('EASY-MODE-27: if Done fails, the picks stay with the error, and Done works again', async () => {
  const { page, press, stars, canSave } = open();
  await stars(5);
  await press('Too sour');
  answer = () => Response.json({ error: 'The database is down' }, { status: 500 });
  await press('Done');
  expect(page.get('[role="alert"]').text()).toBe('The database is down');
  expect(page.emitted('done')).toBeUndefined();
  expect(page.get('button[aria-pressed="true"]').text()).toBe('Too sour / acidic');
  expect(canSave()).toBe(true);
  answer = () => null;
  await press('Done');
  expect(sent[1]).toEqual(sent[0]);
  expect(page.find('[role="alert"]').exists()).toBe(false);
  expect(page.emitted('done')).toHaveLength(1);
});

it('EASY-MODE-28, 29: Undo deletes the brew without asking; if it fails the page says the brew is still saved', async () => {
  const { page, press } = open();
  answer = () => Response.json({ error: 'The database is down' }, { status: 500 });
  await press('Undo');
  expect(page.get('[role="alert"]').text()).toBe("Couldn't undo, so the brew is still saved: The database is down");
  expect(page.emitted('undone')).toBeUndefined();
  // The first try deleted it after all, and only its answer was lost.
  answer = () => Response.json({ error: 'Brew log not found' }, { status: 404 });
  await press('Undo');
  expect(sent.map((s) => s.method)).toEqual(['DELETE', 'DELETE']);
  expect(page.emitted('undone')).toHaveLength(1);
});

it("EASY-MODE-53: names the values the brew was saved without", () => {
  const { page } = open(brew(), [{ label: 'Grind setting', typed: '2o', error: 'Enter a number' }]);
  expect(page.get('.unsaved').text()).toContain("Grind setting “2o” wasn't saved: Enter a number.");
});

it('EASY-MODE-28, 31: rated later, it has Done only, and stays while the brew has no stars', async () => {
  const { page, button, press, stars, canSave } = open(brew(), [], true);
  expect(button('Not now')).toBeUndefined();
  expect(button('Undo')).toBeUndefined();
  expect(page.find('h1').exists()).toBe(false); // the entry has its own
  expect(page.find('[role="status"]').exists()).toBe(false);
  await press('Too weak');
  await press('Done');
  await page.setProps({ log: page.emitted<[BrewLog]>('done')![0]![0] });
  expect(page.get('[role="status"]').text()).toBe('Saved. You can still rate this brew.');
  expect(canSave()).toBe(false);
  await stars(4);
  expect(page.find('[role="status"]').exists()).toBe(false);
  expect(canSave()).toBe(true);
});

it('EASY-MODE-34: after a cold brew, Undo sets it back to steeping instead of deleting it', async () => {
  const { page, press } = open(brew({ steeping: false, actualTimeSec: 59_400 }), [], false, brew({ steeping: true, actualTimeSec: 0 }));
  answer = () => Response.json({ error: 'The database is down' }, { status: 500 });
  await press('Undo');
  expect(page.get('[role="alert"]').text()).toBe("Couldn't undo, so the brew is still finished: The database is down");
  answer = () => Response.json({ error: 'Brew log not found' }, { status: 404 }); // deleted elsewhere: not steeping either
  await press('Undo');
  expect(page.emitted('undone')).toBeUndefined();
  answer = () => null;
  await press('Undo');
  expect(sent[2]).toEqual({ method: 'PATCH', body: { steeping: true, actualTimeSec: 0 } });
  expect(sent.some((s) => s.method === 'DELETE')).toBe(false);
  expect(page.emitted<[BrewLog]>('undone')![0]![0]).toMatchObject({ id: 'log1', steeping: true, actualTimeSec: 0 });
});
