// How far a grinder sits from its typical settings
// (docs/specs/features/F-GRINDER-DATA.md, docs/api/grinders.md §3b).
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { offsetFor } from "@barista/shared/calibrationOffset";
import { brewLogs, type Grinder } from "@barista/shared/schema";
import { db } from "../src/db.js";
import { addMember, newBean, newBrewer, newBrewLog, newUser, newWorkspace, styleId, type TestUser } from "./helpers.js";

const K6 = { dialStyle: "turns", clicksPerTurn: 60 };
const typical = (method: string, style: string | null, from: number, to: number) => ({ method, style, from, to, url: null });
const FILTER = typical("filter", null, 60, 90);
const NOTHING = { offset: null, brews: 0, rows: [] };
const learned = (offset: number, brews: number) => ({ offset, brews, rows: [{ method: "filter", style: null, offset, brews }] });

async function setup(fields: Record<string, unknown> = { ...K6, typicalSettings: [FILTER] }) {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}/grinders`;
  const made = await owner.agent.post(base).send({ name: "K6", ...fields });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const id = made.body.grinder.id as string;
  const bean = await newBean(owner, ws.id);
  const v60 = await newBrewer(owner, ws.id, "V60");
  const recipe = async (name: string, more: Record<string, unknown> = {}) => {
    const res = await owner.agent.post(`/api/workspaces/${ws.id}/recipes`).send({ name, brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250, ...more });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.recipe.id as string;
  };
  const house = await recipe("House");
  const brew = (actualGrindSetting: number | null, more: Record<string, unknown> = {}, by: TestUser = owner) =>
    newBrewLog(by, ws.id, bean, { grinderId: id, recipeId: house, actualGrindSetting, rating: 4, ...more });
  const brews = async (settings: number[], more: Record<string, unknown> = {}) => {
    for (const s of settings) await brew(s, more);
  };
  // What a shot is logged with.
  const espresso = async () => ({ recipeId: await recipe("Shot", { brewerId: await newBrewer(owner, ws.id, "Linea", "espresso"), targetWaterGrams: null, expectedYieldGrams: 36 }), actualWaterGrams: null, actualYieldGrams: 36, actualTimeSec: 28 });
  const url = `${base}/${id}`;
  const patch = (body: Record<string, unknown>) => owner.agent.patch(url).send(body);
  const offset = async (by: TestUser = owner) => {
    const res = await by.agent.get(`${url}/offset`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as unknown;
  };
  return { owner, ws, base, url, id, made, house, brew, brews, recipe, espresso, patch, offset };
}
const change = (id: string, set: Partial<typeof brewLogs.$inferInsert>) => db.update(brewLogs).set(set).where(eq(brewLogs.id, id));

describe("the learned offset", () => {
  it("test_GRINDER_DATA_24_78_81_and_84_against_60_to_90_is_6_and_two_brews_arent_enough", async () => {
    const s = await setup();
    expect(await s.offset()).toEqual(NOTHING);
    await s.brews([84, 78]);
    expect(await s.offset()).toEqual(NOTHING);
    await s.brew(81);
    expect(await s.offset()).toEqual(learned(6, 3));
    // An even number of brews: between the middle two, in whole clicks.
    await s.brew(84); // 82.5 - 75
    expect(await s.offset()).toEqual(learned(8, 4));
  });

  it("test_GRINDER_DATA_24_finer_is_negative_and_a_plain_number_keeps_two_decimals", async () => {
    const s = await setup({ typicalSettings: [typical("filter", null, 22, 28.5)] }); // middle 25.25
    await s.brews([20.1, 22.1, 22.2]);
    expect(await s.offset()).toEqual(learned(-3.15, 3));
  });

  it("test_GRINDER_DATA_25_drinkRating_stands_in_only_without_a_rating", async () => {
    const s = await setup();
    const rated = async (rating: number | null, drinkRating: number | null) => change(await s.brew(81), { rating, drinkRating });
    await s.brews([81, 81]);
    await rated(3.5, 5);
    await rated(null, 3.5);
    await rated(null, null);
    expect(await s.offset()).toEqual(NOTHING);
    await rated(null, 4);
    expect(await s.offset()).toEqual(learned(6, 3));
    await rated(4.5, 1);
    expect(await s.offset()).toEqual(learned(6, 4));
  });

  it("test_GRINDER_DATA_25_every_members_brews_count_and_every_member_sees_it", async () => {
    const s = await setup();
    const [barista, viewer] = [await newUser(), await newUser()];
    await addMember(s.owner, s.ws.id, barista, "barista");
    await addMember(s.owner, s.ws.id, viewer, "viewer");
    await s.brew(78);
    await s.brew(81, {}, barista);
    await s.brew(84, {}, barista);
    for (const who of [s.owner, barista, viewer]) expect(await s.offset(who)).toEqual(learned(6, 3));
  });

  it("test_GRINDER_DATA_25_what_is_left_out", async () => {
    const s = await setup();
    await s.brews([78, 84]);
    await s.brew(null);
    await change(await s.brew(200), { steeping: true });
    await change(await s.brew(200), { experimentOption: "a" });
    await change(await s.brew(200), { actualGrindSetting: 2.75 }); // an old setting
    const other = (await s.owner.agent.post(s.base).send({ name: "Other", ...K6 })).body.grinder.id as string;
    await s.brew(200, { grinderId: other });
    await s.brew(200, await s.espresso()); // no typical setting for it
    await s.brew(200, { recipeId: null }); // no method
    expect(await s.offset()).toEqual(NOTHING);
    await change(await s.brew(81), { experimentOption: "a", experimentCountsAsBrew: true }); // a cup that counts
    expect(await s.offset()).toEqual(learned(6, 3));
  });

  it("test_GRINDER_DATA_18_24_a_brew_counts_for_its_styles_row_and_a_cold_one_only_for_its_own", async () => {
    const s = await setup({ ...K6, typicalSettings: [FILTER, typical("filter", "immersion", 100, 120)] });
    const of = async (style: string) => ({ recipeId: await s.recipe(style, { styleId: await styleId(s.owner, s.ws.id, "filter", style) }) });
    await s.brews([112, 112, 112], await of("immersion"));
    await s.brews([81, 81, 81], await of("pour_over"));
    await s.brews([200, 200, 200], await of("kyoto_drip"));
    expect(await s.offset()).toEqual({
      offset: 4, // between 6 and 2
      brews: 6,
      rows: [{ method: "filter", style: null, offset: 6, brews: 3 }, { method: "filter", style: "immersion", offset: 2, brews: 3 }],
    });
  });

  it("test_GRINDER_DATA_27_the_middle_of_several_rows_and_a_rows_own_first", async () => {
    const s = await setup({ ...K6, typicalSettings: [FILTER, typical("espresso", null, 20, 30), typical("stovetop", null, 40, 50), typical("other", null, 50, 60)] });
    await s.brews([85, 85, 85]);
    await s.brews([26, 26, 26, 26], await s.espresso());
    await s.brews([47, 47, 47], { recipeId: await s.recipe("Moka", { brewerId: await newBrewer(s.owner, s.ws.id, "Bialetti", "stovetop") }) });
    const found = (await s.offset()) as Parameters<typeof offsetFor>[1];
    expect(found).toMatchObject({ offset: 2, brews: 10 }); // of 10, 1 and 2
    const at = (offsetMode: Grinder["offsetMode"], offsetValue: number | null = null) =>
      (["filter", "other"] as const).map((method) => offsetFor({ offsetMode, offsetValue }, found, { method, style: null }));
    expect(at("learned")).toEqual([10, 2]);
    expect(at("typed", -4)).toEqual([-4, -4]); // GRINDER-DATA-28: for every row
    expect(at("off")).toEqual([0, 0]);
    expect(offsetFor({ offsetMode: "learned", offsetValue: null }, { offset: null, brews: 0, rows: [] }, { method: "filter", style: null })).toBe(0);
  });

  it("test_GRINDER_DATA_29_34_follows_edits_deletes_and_recalibrate", async () => {
    const s = await setup();
    await s.brews([78, 84]);
    const last = await s.brew(81);
    const log = `/api/workspaces/${s.ws.id}/brew-logs/${last}`;
    expect((await s.owner.agent.post(`${s.url}/recalibrate`).send({ shift: -3, from: null, to: null, includeRecipes: true, dryRun: false })).status).toBe(200);
    expect(await s.offset()).toEqual(learned(3, 3));
    expect((await s.owner.agent.patch(log).send({ actualGrindSetting: 80 })).status).toBe(200); // 75, 80, 81
    expect(await s.offset()).toEqual(learned(5, 3));
    // A deleted recipe leaves its brews their brewer.
    expect((await s.owner.agent.delete(`/api/workspaces/${s.ws.id}/recipes/${s.house}`)).status).toBeLessThan(300);
    expect(await s.offset()).toEqual(learned(5, 3));
    expect((await s.owner.agent.delete(log)).status).toBeLessThan(300);
    expect(await s.offset()).toEqual(NOTHING);
  });

  it("another workspace's grinder is a 404, and so is the workspace for an outsider", async () => {
    const [s, other] = [await setup(), await setup()];
    expect((await s.owner.agent.get(`${s.base}/${other.id}/offset`)).status).toBe(404);
    expect((await other.owner.agent.get(`${s.url}/offset`)).status).toBe(404);
  });
});

describe("the grinder's offset fields", () => {
  it("test_GRINDER_DATA_28_a_value_only_with_typed", async () => {
    const s = await setup();
    expect(s.made.body.grinder).toMatchObject({ offsetMode: "learned", offsetValue: null });
    for (const bad of [
      { offsetMode: "typed" },
      { offsetMode: "typed", offsetValue: null },
      { offsetValue: 6 }, // it's learned
      { offsetMode: "off", offsetValue: 6 },
      { offsetMode: "learned", offsetValue: 6 },
      { offsetMode: "typed", offsetValue: 0.5 }, // not whole clicks
      { offsetMode: "typed", offsetValue: 10000 },
      { offsetMode: "typed", offsetValue: "6" },
      { offsetMode: "guess" },
      { offsetMode: null },
    ]) {
      expect((await s.patch(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await s.patch({ offsetMode: "typed", offsetValue: -6 })).body.grinder).toMatchObject({ offsetMode: "typed", offsetValue: -6 });
    expect((await s.patch({ offsetValue: 4 })).body.grinder).toMatchObject({ offsetMode: "typed", offsetValue: 4 });
    expect((await s.patch({ offsetValue: null })).status).toBe(400);
    expect((await s.patch({ notes: "Same" })).body.grinder).toMatchObject({ offsetMode: "typed", offsetValue: 4 });
    // Another mode drops the value.
    expect((await s.patch({ offsetMode: "off" })).body.grinder).toMatchObject({ offsetMode: "off", offsetValue: null });
    const plain = await s.owner.agent.post(s.base).send({ name: "C40", offsetMode: "typed", offsetValue: 1.5 });
    expect(plain.body.grinder).toMatchObject({ offsetMode: "typed", offsetValue: 1.5 });
    expect((await s.owner.agent.post(s.base).send({ name: "Ode", offsetValue: 1.5 })).status).toBe(400);
  });

  it("test_GRINDER_DATA_28_a_plain_numbers_offset_isnt_kept_as_clicks", async () => {
    const typed = { offsetMode: "typed", offsetValue: 0.05 };
    const s = await setup(typed);
    expect((await s.patch(K6)).body.grinder).toMatchObject({ ...K6, offsetMode: "learned", offsetValue: null });
    // Sent along it's in clicks already, and clicks stay clicks.
    expect((await s.patch({ dialStyle: "plain", ...typed })).status).toBe(200);
    expect((await s.patch({ ...K6, offsetMode: "typed", offsetValue: 3 })).body.grinder).toMatchObject({ offsetMode: "typed", offsetValue: 3 });
    expect((await s.patch({ clicksPerTurn: 40 })).body.grinder).toMatchObject({ clicksPerTurn: 40, offsetMode: "typed", offsetValue: 3 });
  });

  it("test_GRINDER_DATA_34_recalibrate_leaves_a_typed_offset", async () => {
    const s = await setup({ ...K6, typicalSettings: [FILTER], offsetMode: "typed", offsetValue: 6 });
    await s.brew(80);
    expect((await s.owner.agent.post(`${s.url}/recalibrate`).send({ shift: 3, from: null, to: null, includeRecipes: true, dryRun: false })).status).toBe(200);
    expect((await s.owner.agent.get(s.base)).body.grinders[0]).toMatchObject({ offsetMode: "typed", offsetValue: 6 });
  });
});
