// Converting a grinder's old settings to a new dial
// (docs/specs/features/F-GRIND-DIAL.md, docs/api/grinders.md §3b).
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { aiChatMessages, aiChats, brewLogs, parameterSuggestions, type ChatProposal, type SuggestedRoute } from "@barista/shared/schema";
import { db } from "../src/db.js";
import { addMember, newBean, newBrewer, newBrewLog, newUser, newWorkspace, type TestUser } from "./helpers.js";

const K6 = { dialStyle: "turns", clicksPerTurn: 60 };
const JX = { dialStyle: "numbers", clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
const read = { oldSettings: "read" };
const totals = { oldSettings: "totals" };

async function setup(fields: Record<string, unknown> = {}) {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  const post = async (path: string, body: Record<string, unknown>) => {
    const res = await owner.agent.post(`${base}/${path}`).send(body);
    expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body;
  };
  const id = (await post("grinders", { name: "K6", ...fields })).grinder.id as string;
  const url = `${base}/grinders/${id}`;
  const bean = await newBean(owner, ws.id);
  const v60 = await newBrewer(owner, ws.id, "V60");
  const brew = (actualGrindSetting: number, by: TestUser = owner, more: Record<string, unknown> = {}) => newBrewLog(by, ws.id, bean, { grinderId: id, actualGrindSetting, ...more });
  const recipe = async (setting: number, name = "House") =>
    (await post("recipes", { name, brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250, grindSettings: [{ grinderId: id, setting }] })).recipe.id as string;
  const experiment = async (grindSetting: number) => {
    const options = [{ key: "a", label: "88 °C", tempC: 88 }, { key: "b", label: "93 °C", tempC: 93 }];
    return (await post("experiments", { templateKey: "temperature", beanId: bean, brewerId: v60, mode: "sideBySide", grinderId: id, baseline: { grindSetting }, options })).experiment.id as string;
  };
  const route = (grindSetting: number | null): SuggestedRoute => ({ label: "Finer", why: "Sour", findings: [], grindSetting, grindRpm: null, tempC: 93, ratio: 16 });
  const suggestion = async (setting: number | null, routes: Array<number | null> | null) => {
    const sid = randomUUID();
    await db.insert(parameterSuggestions).values({ id: sid, beanId: bean, grinderId: id, source: "bean", maxBrews: 5, status: "done", grindSetting: setting, routes: routes && routes.map(route), reasoning: "Try 2.42." });
    return sid;
  };
  const card = (grindSetting: number, grinderId = id): ChatProposal => ({ kind: "brew", title: "Next", why: "Sour", state: "open", beanId: null, beanLabel: null, recipeId: null, recipeLabel: null, grinderId, grinderLabel: "K6", grindSetting, tempC: 93, ratio: null });
  const chat = async (proposals: ChatProposal[], userId = owner.id) => {
    const [chatId, messageId] = [randomUUID(), randomUUID()];
    await db.insert(aiChats).values({ id: chatId, workspaceId: ws.id, userId, title: "Private title" });
    await db.insert(aiChatMessages).values({ id: messageId, chatId, position: 1, role: "assistant", content: "Try 2.42.", status: "done", proposals });
    return messageId;
  };
  const patch = (body: Record<string, unknown>, by: TestUser = owner) => by.agent.patch(url).send(body);
  const preview = (body: Record<string, unknown>, by: TestUser = owner) => by.agent.post(`${url}/dial-preview`).send(body);
  const settingOf = async (log: string) => (await db.select({ s: brewLogs.actualGrindSetting }).from(brewLogs).where(eq(brewLogs.id, log)))[0]!.s;
  const suggested = async (sid: string) => (await db.select().from(parameterSuggestions).where(eq(parameterSuggestions.id, sid)))[0]!;
  const cards = async (messageId: string) => (await db.select().from(aiChatMessages).where(eq(aiChatMessages.id, messageId)))[0]!;
  const get = async (path: string) => (await owner.agent.get(`${base}/${path}`)).body;
  const grinder = async () => (await get("grinders")).grinders.find((g: { id: string }) => g.id === id);
  return { owner, ws, id, bean, post, brew, recipe, experiment, suggestion, card, chat, patch, preview, settingOf, suggested, cards, get, grinder };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const recipeSetting = async (s: Setup, id: string) => (await s.get("recipes")).recipes.find((r: { id: string }) => r.id === id).grindSettings[0].setting;
const baseGrind = async (s: Setup, id: string) => (await s.get(`experiments/${id}`)).experiment.baseline.grindSetting;

describe("a dial change with old settings", () => {
  it("test_GRIND_DIAL_20_23_27_read_converts_everything_at_once_and_leaves_text", async () => {
    const s = await setup({ settingMin: 0, settingMax: 4, startingSetting: 2.3, startingPoints: [{ method: "filter", style: null, setting: 2.42 }], stepSize: 0.01, usualAdjustment: 0.03 });
    const other = (await s.post("grinders", { name: "Ode" })).grinder.id as string;
    const logs = [await s.brew(2.42), await s.brew(2), await s.brew(120)]; // 2 becomes 120, and 120 becomes 7200: each once
    const elsewhere = await newBrewLog(s.owner, s.ws.id, s.bean, { grinderId: other, actualGrindSetting: 2.42 });
    const recipe = await s.recipe(2.42);
    const run = await s.experiment(2.42);
    const suggestion = await s.suggestion(2.42, [2.42, 2.15, null]);
    const change: ChatProposal = { kind: "recipeChange", title: "Cooler", why: "x", state: "open", recipeId: recipe, recipeLabel: "House", changes: {} };
    const message = await s.chat([s.card(2.42), s.card(2.42, other), change]);

    const res = await s.patch({ ...K6, ...read });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // The distance can't be converted (GRIND-DIAL-25).
    expect(res.body.grinder).toMatchObject({ ...K6, settingMin: 0, settingMax: 240, startingSetting: 150, startingPoints: [{ method: "filter", style: null, setting: 162 }], stepSize: null, usualAdjustment: null });
    expect(await Promise.all(logs.map(s.settingOf))).toEqual([162, 120, 7200]);
    expect(await s.settingOf(elsewhere)).toBe(2.42);
    expect(await recipeSetting(s, recipe)).toBe(162);
    expect(await baseGrind(s, run)).toBe(162);
    const after = await s.suggested(suggestion);
    expect(after).toMatchObject({ grindSetting: 162, reasoning: "Try 2.42." });
    expect(after.routes!.map((r) => r.grindSetting)).toEqual([162, 135, null]);
    expect(await s.cards(message)).toMatchObject({ content: "Try 2.42.", proposals: [s.card(162), s.card(2.42, other), change] });

    // Sent again, it changes nothing more.
    expect((await s.patch({ ...K6, ...read })).status).toBe(200);
    expect(await s.settingOf(logs[0]!)).toBe(162);
  });

  it("test_GRIND_DIAL_20_totals_keeps_the_numbers", async () => {
    const s = await setup({ settingMin: 0, settingMax: 240, usualAdjustment: 3 });
    const log = await s.brew(162);
    const res = await s.patch({ ...K6, ...totals });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.grinder).toMatchObject({ ...K6, settingMin: 0, settingMax: 240, usualAdjustment: 3 });
    expect(await s.settingOf(log)).toBe(162);
  });

  it("test_GRIND_DIAL_22_back_to_plain_only_keeps_the_total_clicks", async () => {
    const s = await setup(K6);
    const log = await s.brew(162);
    expect((await s.patch({ dialStyle: "plain", ...read })).status).toBe(400);
    expect((await s.preview({ dialStyle: "plain", ...read })).status).toBe(400);
    expect((await s.preview({ dialStyle: "plain", ...totals })).body).toMatchObject({ examples: [{ before: 162, after: 162 }], unreadable: [] });
    expect((await s.patch({ dialStyle: "plain", ...totals })).body.grinder).toMatchObject({ dialStyle: "plain", clicksPerTurn: null });
    expect(await s.settingOf(log)).toBe(162);
  });

  it("test_GRIND_DIAL_20_clicks_per_turn_corrected_from_50_to_60", async () => {
    const s = await setup({ dialStyle: "turns", clicksPerTurn: 50, usualAdjustment: 3 });
    const log = await s.brew(142); // shown as 2.42
    expect((await s.patch({ clicksPerTurn: 60, ...read })).body.grinder).toMatchObject({ ...K6, usualAdjustment: 3 }); // still clicks
    expect(await s.settingOf(log)).toBe(162);
  });

  it("test_GRIND_DIAL_9_20_a_backwards_dial_keeps_its_range_fine_to_coarse", async () => {
    const s = await setup({ settingMin: 1.1, settingMax: 1.9 });
    const log = await s.brew(1.9);
    expect((await s.patch({ ...JX, ...read })).body.grinder).toMatchObject({ ...JX, settingMin: 33, settingMax: 57 });
    expect(await s.settingOf(log)).toBe(33);
    // Not backwards after all: 1.9.0 is read again.
    expect((await s.patch({ numbersBackwards: false, ...read })).status).toBe(200);
    expect(await s.settingOf(log)).toBe(57);
  });

  it("test_GRIND_DIAL_23_typical_settings_are_converted_and_keep_their_link", async () => {
    const row = (from: number, to: number) => ({ method: "filter", style: null, from, to, url: "https://example.com/jx" });
    const s = await setup({ typicalSettings: [row(1.1, 1.9)] });
    const change = { ...JX, ...read };
    expect((await s.preview(change)).body.examples).toEqual([{ before: 1.1, after: 57 }, { before: 1.9, after: 33 }]);
    // Backwards, so 1.9 is the finer end.
    expect((await s.patch(change)).body.grinder.typicalSettings).toEqual([row(33, 57)]);
    // Sent along, they're already on the new dial.
    expect((await s.patch({ ...K6, ...read, typicalSettings: [row(120, 162)] })).body.grinder.typicalSettings).toEqual([row(120, 162)]);
    // One the new dial doesn't have refuses the change: 162 is 2.42.
    const refused = await s.patch({ clicksPerTurn: 40, ...read });
    expect(refused.status).toBe(409);
    expect(refused.body.unreadable).toEqual([{ kind: "typicalSetting", id: null, name: "filter", day: null, setting: 162, blocks: true }]);
    expect((await s.patch({ clicksPerTurn: 40, ...totals })).body.grinder.typicalSettings).toEqual([row(120, 162)]);
  });

  it("test_GRIND_DIAL_19_a_display_only_change_converts_nothing_whatever_is_sent", async () => {
    const s = await setup(JX);
    const log = await s.brew(33);
    expect((await s.preview({ dialStyle: "turns", ...read })).body.examples).toEqual([{ before: 33, after: 33 }]);
    expect((await s.patch({ dialStyle: "turns", ...read })).status).toBe(200);
    expect(await s.settingOf(log)).toBe(33);
  });

  it("test_GRIND_DIAL_33_an_old_2_4_means_40_clicks_unless_told_4", async () => {
    for (const [oneDecimal, clicks] of [[undefined, 160], ["tens", 160], ["units", 124]] as const) {
      const s = await setup();
      const log = await s.brew(2.4);
      const two = await s.brew(2.04);
      const body = { ...K6, ...read, oneDecimal };
      expect((await s.preview(body)).body.oneDecimal).toEqual({ setting: 2.4, tens: 160, units: 124 });
      expect((await s.patch(body)).status).toBe(200);
      expect([await s.settingOf(log), await s.settingOf(two)]).toEqual([clicks, 124]);
    }
    // Never asked with 10 numbers per turn, or for "They're already total clicks".
    const s = await setup();
    await s.brew(2.4);
    expect((await s.preview({ ...JX, ...read })).body.oneDecimal).toBeNull();
    expect((await s.preview({ ...K6, ...totals })).body.oneDecimal).toBeNull();
    expect((await s.patch({ ...K6, ...read, oneDecimal: "both" })).status).toBe(400);
  });

  it("test_GRIND_DIAL_24_a_setting_that_cant_be_read_is_listed_left_alone_and_not_used", async () => {
    const s = await setup();
    const recipe = await s.recipe(2.75, "Odd");
    const at = (day: string) => ({ recipeId: recipe, timestamp: `2026-10-${day}T08:00:00Z` });
    const good = await s.brew(2.42, s.owner, at("10"));
    const odd = await s.brew(2.75, s.owner, at("12"));
    const suggestion = await s.suggestion(2.75, null);
    const { body } = await s.preview({ ...K6, ...read });
    expect(body.unreadable).toEqual([
      { kind: "brew", id: odd, name: "Onyx Southern Weather", day: "2026-10-12", setting: 2.75, blocks: false },
      { kind: "recipe", id: recipe, name: "Odd", day: null, setting: 2.75, blocks: false },
    ]);
    expect(body.examples).toEqual([{ before: 2.42, after: 162 }]);
    expect((await s.patch({ ...K6, ...read })).status).toBe(200);
    expect([await s.settingOf(odd), await recipeSetting(s, recipe), (await s.suggested(suggestion)).grindSetting]).toEqual([2.75, 2.75, 2.75]);
    // Not the last setting, though it's newer, and not in the charts.
    const last = await s.get(`grinders/${s.id}/last-setting?recipeId=${recipe}`);
    expect(last.lastSetting).toMatchObject({ brewLogId: good, grindSetting: 162 });
    const brews = (await s.get("stats")).brews as Array<{ id: string; grindSetting: number | null }>;
    expect(brews.map((b) => [b.id, b.grindSetting])).toEqual([[good, 162], [odd, null]]);
    // Corrected later, it's read as it is still shown.
    expect((await s.patch({ clicksPerTurn: 80, ...read })).status).toBe(200);
    expect([await s.settingOf(good), await s.settingOf(odd)]).toEqual([202, 235]);
  });

  it("test_GRIND_DIAL_39_a_setting_that_cant_exist_on_the_new_dial_refuses_the_change", async () => {
    const s = await setup({ ...K6, startingSetting: 95 });
    const [fine, odd] = [await s.brew(150), await s.brew(165)]; // 2.30, 2.45
    const body = { clicksPerTurn: 40, ...read };
    const kinds = (list: Array<{ kind: string }>) => list.map((u) => u.kind);
    expect((await s.preview(body)).body.unreadable).toEqual([expect.objectContaining({ kind: "brew", id: odd, setting: 165, blocks: true })]);
    const recipe = await s.recipe(115); // 1.55
    expect((await s.patch({ startingSetting: 59 })).status).toBe(200); // 0.59
    const res = await s.patch(body);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("dial_unreadable");
    expect(kinds(res.body.unreadable)).toEqual(["brew", "recipe", "startingSetting"]);
    expect([await s.settingOf(fine), await s.settingOf(odd), await recipeSetting(s, recipe)]).toEqual([150, 165, 115]);
    expect(await s.grinder()).toMatchObject({ clicksPerTurn: 60, startingSetting: 59 });
    // Fixed first (a starting point can be fixed in the same change), it saves.
    await s.owner.agent.patch(`/api/workspaces/${s.ws.id}/brew-logs/${odd}`).send({ actualGrindSetting: 155 });
    await s.owner.agent.patch(`/api/workspaces/${s.ws.id}/recipes/${recipe}`).send({ grindSettings: [{ grinderId: s.id, setting: 90 }] });
    const saved = await s.patch({ ...body, startingSetting: 39 });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.grinder).toMatchObject({ clicksPerTurn: 40, startingSetting: 39 });
    expect([await s.settingOf(fine), await s.settingOf(odd), await recipeSetting(s, recipe)]).toEqual([110, 115, 70]);
  });

  it("test_GRIND_DIAL_40_a_range_whose_ends_would_meet_refuses_and_is_listed", async () => {
    const row = { method: "filter", style: null, from: 2.04, to: 2.4, url: null };
    const s = await setup({ settingMin: 2.04, settingMax: 2.4, typicalSettings: [row] });
    const units = { ...K6, ...read, oneDecimal: "units" }; // both become 124
    const listed = [["typicalSetting", 2.04, true], ["typicalSetting", 2.4, true], ["settingMin", 2.04, true], ["settingMax", 2.4, true]];
    const seen = (list: Array<{ kind: string; setting: number; blocks: boolean }>) => list.map((u) => [u.kind, u.setting, u.blocks]);
    expect(seen((await s.preview(units)).body.unreadable)).toEqual(listed);
    const refused = await s.patch(units);
    expect([refused.status, refused.body.code]).toEqual([409, "dial_unreadable"]);
    expect(seen(refused.body.unreadable)).toEqual(listed);
    expect(await s.grinder()).toMatchObject({ dialStyle: "plain", settingMin: 2.04, settingMax: 2.4, typicalSettings: [row] });
    // Read as 40 they're apart, and "already total clicks" rewrites nothing.
    expect((await s.preview({ ...units, oneDecimal: "tens" })).body.unreadable).toEqual([]);
    // Corrected in the same change, it saves.
    const fixed = await s.patch({ ...units, settingMin: 124, settingMax: 160, typicalSettings: null });
    expect(fixed.body.grinder).toMatchObject({ dialStyle: "turns", settingMin: 124, settingMax: 160, typicalSettings: null });
  });

  it("test_GRIND_DIAL_24_39_a_whole_old_number_that_is_too_high_refuses_too", async () => {
    const s = await setup();
    const log = await s.brew(200); // 200 turns; left alone it would look like 3.20
    const res = await s.patch({ ...K6, ...read });
    expect([res.status, res.body.code]).toEqual([409, "dial_unreadable"]);
    expect(await s.settingOf(log)).toBe(200);
    expect((await s.grinder()).dialStyle).toBe("plain");
  });

  it("test_GRIND_DIAL_23_an_AI_setting_that_cant_exist_is_emptied_since_nobody_can_fix_it", async () => {
    const s = await setup(K6);
    await s.brew(150);
    const suggestion = await s.suggestion(165, [165, 150]);
    const message = await s.chat([s.card(165), s.card(150)]);
    const body = { clicksPerTurn: 40, ...read };
    expect((await s.preview(body)).body).toMatchObject({ unreadable: [], emptied: 3 });
    expect((await s.patch(body)).status).toBe(200);
    const after = await s.suggested(suggestion);
    expect([after.grindSetting, ...after.routes!.map((r) => r.grindSetting)]).toEqual([null, null, 110]);
    expect((await s.cards(message)).proposals).toEqual([{ ...s.card(165), grinderId: null, grinderLabel: null, grindSetting: null }, s.card(110)]);
  });

  it("test_GRIND_DIAL_26_a_barista_only_with_their_own_brews_and_experiments", async () => {
    const s = await setup();
    const barista = await newUser();
    await addMember(s.owner, s.ws.id, barista, "barista");
    const viewer = await newUser();
    await addMember(s.owner, s.ws.id, viewer, "viewer");
    const outsider = await newUser();
    const body = { ...K6, ...read };
    expect((await s.preview(body, viewer)).status).toBe(403);
    expect((await s.preview(body, outsider)).status).toBe(404);

    const mine = await s.brew(2.42, barista);
    expect((await s.preview(body, barista)).body.mayApply).toBe(true);
    const theirs = await s.brew(2.3);
    expect((await s.preview(body, barista)).body.mayApply).toBe(false);
    const refused = await s.patch(body, barista);
    expect(refused.status).toBe(403);
    expect(refused.body.error).toMatch(/owner/);
    expect([await s.settingOf(mine), await s.settingOf(theirs), (await s.grinder()).dialStyle]).toEqual([2.42, 2.3, "plain"]);

    // A brew of someone who deleted their account isn't the barista's either.
    await db.update(brewLogs).set({ userId: null }).where(eq(brewLogs.id, theirs));
    expect((await s.patch(body, barista)).status).toBe(403);
    await db.delete(brewLogs).where(eq(brewLogs.id, theirs));
    const run = await s.experiment(2.3);
    expect((await s.patch(body, barista)).status).toBe(403);
    // Nothing is rewritten by "They're already total clicks".
    expect((await s.preview({ ...K6, ...totals }, barista)).body.mayApply).toBe(true);
    await s.owner.agent.delete(`/api/workspaces/${s.ws.id}/experiments/${run}`);
    expect((await s.patch(body, barista)).status).toBe(200);
    expect(await s.settingOf(mine)).toBe(162);
  });

  it("test_GRIND_DIAL_23_a_failure_halfway_changes_nothing", async () => {
    const s = await setup({ startingSetting: 2.3 });
    await s.post("grinders", { name: "Taken" });
    const log = await s.brew(2.42);
    const recipe = await s.recipe(2.42);
    const message = await s.chat([s.card(2.42)]);
    // The name fails in the last statement, after the settings are converted.
    expect((await s.patch({ ...K6, ...read, name: "Taken" })).status).toBe(409);
    expect([await s.settingOf(log), await recipeSetting(s, recipe)]).toEqual([2.42, 2.42]);
    expect((await s.cards(message)).proposals).toEqual([s.card(2.42)]);
    expect(await s.grinder()).toMatchObject({ name: "K6", dialStyle: "plain", startingSetting: 2.3 });
  });
});

describe("the preview", () => {
  it("test_GRIND_DIAL_21_counts_and_up_to_five_examples_and_writes_nothing", async () => {
    const s = await setup({ settingMin: 0, settingMax: 4, startingSetting: 2.3, startingPoints: [{ method: "filter", style: null, setting: 2.42 }] });
    const day = (n: number) => ({ timestamp: `2026-10-1${n}T08:00:00Z` });
    const logs = [];
    for (const [i, setting] of [2.11, 2.12, 2.13, 2.14, 2.15, 2.15, 2.16].entries()) logs.push(await s.brew(setting, s.owner, day(i)));
    const [recipe, message] = [await s.recipe(2.42), await s.chat([s.card(2.42)])];
    await s.experiment(2.42);
    const res = await s.preview({ ...K6, ...read });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({
      counts: { brews: 7, recipes: 1, startingPoints: 2, experiments: 1 },
      // The newest brews' first, each setting once.
      examples: [2.16, 2.15, 2.14, 2.13, 2.12].map((before) => ({ before, after: 120 + Math.round((before - 2) * 100) })),
      unreadable: [],
      emptied: 0,
      oneDecimal: { setting: 2.3, tens: 150, units: 123 },
      high: [],
      mayApply: true,
    });
    expect(await s.settingOf(logs[0]!)).toBe(2.11);
    expect(await recipeSetting(s, recipe)).toBe(2.42);
    expect((await s.cards(message)).proposals).toEqual([s.card(2.42)]);
    expect(await s.grinder()).toMatchObject({ dialStyle: "plain", startingSetting: 2.3 });
  });

  it("test_GRIND_DIAL_39_settings_corrected_in_the_same_edit_are_left_out", async () => {
    const row = { method: "filter", style: null, from: 55, to: 59, url: null };
    const s = await setup({ ...K6, settingMin: 0, settingMax: 119, startingSetting: 59, startingPoints: [{ method: "filter", style: null, setting: 58 }], typicalSettings: [row] });
    const body = { clicksPerTurn: 40, ...read };
    expect((await s.preview(body)).body.unreadable).toHaveLength(5);
    const fixed = { settingMin: 0, settingMax: 79, startingSetting: 39, startingPoints: [{ method: "filter", style: null, setting: 38 }], typicalSettings: null };
    const res = await s.preview({ ...body, ...fixed });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ unreadable: [], examples: [], counts: { startingPoints: 0 } });
    expect((await s.patch({ ...body, ...fixed })).status).toBe(200);
    // They're on the new dial, and checked as for the change.
    expect((await s.preview({ clicksPerTurn: 60, ...read, startingSetting: 1.5 })).status).toBe(400);
    expect((await s.preview({ clicksPerTurn: 60, ...read, settingMin: 9, settingMax: 5 })).status).toBe(400);
  });

  it("test_GRIND_DIAL_41_lists_every_setting_that_comes_out_above_10_turns", async () => {
    const s = await setup({ startingSetting: 11 });
    const [log, recipe] = [await s.brew(162), await s.recipe(12)];
    await s.brew(10); // exactly 10 turns isn't
    await s.brew(2.42);
    const high = (await s.preview({ ...K6, ...read })).body.high as Array<Record<string, unknown>>;
    expect(high.map((h) => [h.kind, h.id, h.setting, h.after])).toEqual([["brew", log, 162, 9720], ["recipe", recipe, 12, 720], ["startingSetting", null, 11, 660]]);
    expect((await s.preview({ ...K6, ...totals })).body.high).toEqual([]);
    expect((await s.patch({ ...K6, ...read })).status).toBe(200); // a warning only
  });

  it("lists others' brews, but never what's in their private chats", async () => {
    const s = await setup();
    const barista = await newUser();
    await addMember(s.owner, s.ws.id, barista, "barista");
    await s.chat([s.card(2.75), s.card(200)]);
    const res = await s.preview({ ...K6, ...read }, barista);
    expect(res.body).toMatchObject({ unreadable: [], emptied: 1 });
    expect(JSON.stringify(res.body)).not.toContain("Private title");
  });

  it("checks the dial and the choice, and the grinder is this workspace's", async () => {
    const s = await setup();
    expect((await s.preview({ dialStyle: "turns", ...read })).status).toBe(400);
    expect((await s.preview(K6)).status).toBe(400);
    expect((await s.preview({ ...K6, oldSettings: "guess" })).status).toBe(400);
    const other = await setup();
    expect((await s.owner.agent.post(`/api/workspaces/${s.ws.id}/grinders/${other.id}/dial-preview`).send({ ...K6, ...read })).status).toBe(404);
  });
});
