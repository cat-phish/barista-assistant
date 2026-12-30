// The usual grind move, learned from a person's own brews
// (docs/specs/features/F-USUAL-GRIND.md, docs/api/grinders.md §3b).
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { brewLogs } from "@barista/shared/schema";
import { db } from "../src/db.js";
import { addMember, newBean, newBrewer, newBrewLog, newUser, newWorkspace, type TestUser } from "./helpers.js";

const K6 = { dialStyle: "turns", clicksPerTurn: 60 };

async function setup(fields: Record<string, unknown> = K6) {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  const post = async (path: string, body: Record<string, unknown>) => {
    const res = await owner.agent.post(`${base}/${path}`).send(body);
    expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(201);
    return res.body;
  };
  const grinderId = (await post("grinders", { name: "Mine", ...fields })).grinder.id as string;
  const bean = await newBean(owner, ws.id);
  const v60 = await newBrewer(owner, ws.id, "V60");
  const recipe = async (name: string, fields: Record<string, unknown> = {}) =>
    (await post("recipes", { name, brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250, ...fields })).recipe.id as string;
  const house = await recipe("House");
  // One a minute, in the order logged.
  let minute = 0;
  const brew = (actualGrindSetting: number | null, more: Record<string, unknown> = {}, by: TestUser = owner) =>
    newBrewLog(by, ws.id, bean, { grinderId, recipeId: house, actualGrindSetting, timestamp: new Date(Date.UTC(2026, 10, 1, 8, minute++)).toISOString(), ...more });
  const brews = async (settings: number[], more: Record<string, unknown> = {}, by: TestUser = owner) => {
    for (const s of settings) await brew(s, more, by);
  };
  const url = (id = grinderId) => `${base}/grinders/${id}/usual-moves`;
  const moves = async (by: TestUser = owner) => {
    const res = await by.agent.get(url());
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.usualMoves as unknown;
  };
  return { owner, ws, post, grinderId, bean, recipe, brew, brews, url, moves };
}
const filter = (move: number, changes: number) => [{ method: "filter", move, changes }];

describe("usual moves (docs/specs/features/F-USUAL-GRIND.md)", () => {
  it("test_USUAL_GRIND_3_6_the_middle_of_five_changes_and_nothing_for_four", async () => {
    const { brew, brews, moves } = await setup();
    await brews([100, 102, 99, 102, 98]); // 2, 3, 3, 4
    expect(await moves()).toEqual([]);
    await brew(108); // 10: the one big jump doesn't matter
    expect(await moves()).toEqual(filter(3, 5));
  });

  it("test_USUAL_GRIND_1_2_two_bags_of_one_coffee_in_the_order_brewed", async () => {
    const { owner, ws, brew, brews, moves } = await setup();
    const bag2 = await newBean(owner, ws.id, { roasterName: " onyx", beanName: "Southern weather " });
    const other = await newBean(owner, ws.id, { beanName: "Monarch" });
    // The spec's example is two changes, of 4 and 3 clicks: the same setting twice isn't one.
    await brew(162);
    await brew(158, { beanId: bag2 });
    await brew(158);
    await brew(161, { beanId: bag2 });
    // Another coffee is dialed in on its own, and its changes count too.
    await brew(100, { beanId: other });
    await brew(164); // 3
    await brews([110, 90], { beanId: other }); // 10, 20
    expect(await moves()).toEqual(filter(4, 5));
    // Logged last but brewed first: 162 -> 163 is one more change, of 1.
    await brew(163, { timestamp: "2026-10-01T08:00:00.000Z" });
    expect(await moves()).toEqual(filter(4, 6)); // 1, 3, 3, 4, 10, 20: 3.5, rounded up
  });

  it("test_USUAL_GRIND_2_per_method_over_all_recipes", async () => {
    const { owner, ws, recipe, brews, moves } = await setup();
    const machine = await newBrewer(owner, ws.id, "Linea", "espresso");
    const shot = await recipe("Shot", { brewerId: machine, targetWaterGrams: null, expectedYieldGrams: 36 });
    const iced = await recipe("Iced");
    const espresso = { recipeId: shot, actualWaterGrams: null, actualYieldGrams: 36, actualTimeSec: 28 };
    await brews([50, 51, 50, 51, 50, 51], espresso);
    await brews([160, 164, 160, 164]);
    await brews([200, 204, 200], { recipeId: iced }); // 164 -> 200 isn't a change
    expect(await moves()).toEqual([...filter(4, 5), { method: "espresso", move: 1, changes: 5 }]);
  });

  it("test_USUAL_GRIND_4_brews_left_out_as_if_they_weren_t_there", async () => {
    const { brew, brews, moves, post } = await setup();
    const change = (id: string, set: Partial<typeof brewLogs.$inferInsert>) => db.update(brewLogs).set(set).where(eq(brewLogs.id, id));
    await brews([100, 103]);
    await brew(500, { recipeId: null });
    await brew(null);
    await change(await brew(500), { steeping: true });
    await change(await brew(500), { experimentOption: "a" });
    await change(await brew(500), { actualGrindSetting: 2.75 }); // an old setting
    const elsewhere = (await post("grinders", { name: "Other", ...K6 })).grinder.id as string;
    await brew(500, { grinderId: elsewhere });
    await brews([100, 103, 100]);
    await change(await brew(103), { experimentOption: "a", experimentCountsAsBrew: true }); // a cup that counts
    expect(await moves()).toEqual(filter(3, 5));
  });

  it("test_USUAL_GRIND_3_a_plain_number_rounds_to_the_step_and_never_below_one", async () => {
    const stepped = await setup({ stepSize: 0.5 });
    await stepped.brews([10, 10.7, 10, 10.8, 10, 10.7]); // 0.7, 0.7, 0.8, 0.8, 0.7
    expect(await stepped.moves()).toEqual(filter(0.5, 5));
    const small = await setup({ stepSize: 2 });
    await small.brews([10, 10.5, 10, 10.5, 10, 10.5]);
    expect(await small.moves()).toEqual(filter(2, 5));
    // No step size: to 0.01, without what floats add (10.3 - 10 is 0.30000000000000071).
    const free = await setup({});
    await free.brews([10, 10.3, 10, 10.3, 10, 10.3]);
    expect(await free.moves()).toEqual(filter(0.3, 5));
  });

  it("test_USUAL_GRIND_7_only_the_caller_s_own_brews", async () => {
    const { owner, ws, brews, moves } = await setup();
    const barista = await newUser();
    const viewer = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    await addMember(owner, ws.id, viewer, "viewer");
    await brews([100, 103, 100, 103, 100, 103]);
    await brews([100, 108, 100, 108, 100, 108], {}, barista);
    expect(await moves()).toEqual(filter(3, 5));
    expect(await moves(barista)).toEqual(filter(8, 5));
    expect(await moves(viewer)).toEqual([]);
  });

  it("another workspace's grinder is a 404, and so is the workspace for an outsider", async () => {
    const { owner, url } = await setup();
    const other = await setup();
    expect((await owner.agent.get(url(other.grinderId))).status).toBe(404);
    expect((await owner.agent.get(url(randomUUID()))).status).toBe(404);
    expect((await other.owner.agent.get(url())).status).toBe(404);
  });
});
