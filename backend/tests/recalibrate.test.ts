// Shifting a grinder's saved settings after its zero point moved
// (docs/specs/features/F-GRINDER-DATA.md, docs/api/grinders.md §3b).
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { brewLogs, experiments, recipeGrindSettings, workspaces } from "@barista/shared/schema";
import { db } from "../src/db.js";
import { rewriteHeld } from "../src/grinderRewrite.js";
import { addMember, newBean, newBrewer, newBrewLog, newUser, newWorkspace, type TestUser } from "./helpers.js";

// The real one, which a test can make fail after it has written.
vi.mock("../src/grinderRewrite.js", async (original) => {
  const real = await original<typeof import("../src/grinderRewrite.js")>();
  return { ...real, rewriteHeld: vi.fn(real.rewriteHeld) };
});

const K6 = { dialStyle: "turns", clicksPerTurn: 60 };
const all = { from: null, to: null, includeRecipes: true };

async function setup(fields: Record<string, unknown> = {}, timeZone?: string) {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  const post = async (path: string, body: Record<string, unknown>) => {
    const res = await owner.agent.post(`${base}/${path}`).send(body);
    expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body;
  };
  if (timeZone) await db.update(workspaces).set({ settings: { timeZone } }).where(eq(workspaces.id, ws.id));
  const id = (await post("grinders", { name: "K6", ...fields })).grinder.id as string;
  const bean = await newBean(owner, ws.id);
  const v60 = await newBrewer(owner, ws.id, "V60");
  const brew = (actualGrindSetting: number, by: TestUser = owner, more: Record<string, unknown> = {}) => newBrewLog(by, ws.id, bean, { grinderId: id, actualGrindSetting, ...more });
  const recipe = async (setting: number, name = "House") =>
    (await post("recipes", { name, brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250, grindSettings: [{ grinderId: id, setting }] })).recipe.id as string;
  const experiment = async (grindSetting: number, status = "open") => {
    const options = [{ key: "a", label: "88 °C", tempC: 88 }, { key: "b", label: "93 °C", tempC: 93 }];
    const run = (await post("experiments", { templateKey: "temperature", beanId: bean, brewerId: v60, mode: "sideBySide", grinderId: id, baseline: { grindSetting }, options })).experiment.id as string;
    await db.update(experiments).set({ status: status as "open" }).where(eq(experiments.id, run));
    return run;
  };
  const shift = (body: Record<string, unknown>, by: TestUser = owner) => by.agent.post(`${base}/grinders/${id}/recalibrate`).send({ ...all, dryRun: false, ...body });
  const dry = (body: Record<string, unknown>, by: TestUser = owner) => shift({ ...body, dryRun: true }, by);
  const settingOf = async (log: string) => (await db.select({ s: brewLogs.actualGrindSetting }).from(brewLogs).where(eq(brewLogs.id, log)))[0]!.s;
  const recipeSetting = async (r: string) => (await db.select({ s: recipeGrindSettings.setting }).from(recipeGrindSettings).where(eq(recipeGrindSettings.recipeId, r)))[0]!.s;
  const baseGrind = async (run: string) => (await db.select({ s: experiments.baseGrindSetting }).from(experiments).where(eq(experiments.id, run)))[0]!.s;
  const grinder = async () => (await owner.agent.get(`${base}/grinders`)).body.grinders.find((g: { id: string }) => g.id === id);
  return { owner, ws, base, id, bean, brew, recipe, experiment, shift, dry, settingOf, recipeSetting, baseGrind, grinder };
}

describe("recalibrate", () => {
  it("test_GRINDER_DATA_33_34_35_minus_3_then_plus_3_restores_every_setting", async () => {
    const own = { settingMin: 0, settingMax: 40, startingSetting: 20.55, startingPoints: [{ method: "filter", style: null, setting: 22 }, { method: "espresso", style: null, setting: 8.1 }], stepSize: 0.1, usualAdjustment: 2, typicalSettings: [{ method: "filter", style: null, from: 1, to: 28, url: null }] };
    const s = await setup(own);
    const logs = [await s.brew(20), await s.brew(17), await s.brew(18.35)]; // 20 becomes 17, and 17 becomes 14: each once
    const other = (await s.owner.agent.post(`${s.base}/grinders`).send({ name: "Ode" })).body.grinder.id as string;
    const elsewhere = await newBrewLog(s.owner, s.ws.id, s.bean, { grinderId: other, actualGrindSetting: 20 });
    const recipe = await s.recipe(20.1);
    const runs = [await s.experiment(20), await s.experiment(20, "concluded"), await s.experiment(20, "abandoned")];
    const now = async () => [...(await Promise.all(logs.map(s.settingOf))), await s.recipeSetting(recipe), ...(await Promise.all(runs.map(s.baseGrind)))];
    const before = await now();

    const res = await s.shift({ shift: -3 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.counts).toEqual({ brews: 3, othersBrews: 0, recipes: 1, startingPoints: 3, experiments: 1 });
    // Only the open experiment moves.
    expect(await now()).toEqual([17, 14, 15.35, 17.1, 17, 20, 20]);
    expect(await s.grinder()).toMatchObject({ ...own, startingSetting: 17.55, startingPoints: [{ method: "filter", style: null, setting: 19 }, { method: "espresso", style: null, setting: 5.1 }] });
    expect(await s.settingOf(elsewhere)).toBe(20);

    expect((await s.shift({ shift: 3 })).status).toBe(200);
    expect(await now()).toEqual(before);
    expect(await s.grinder()).toMatchObject(own);
  });

  it("test_GRINDER_DATA_35_a_brew_at_2_stops_everything_and_is_listed", async () => {
    const s = await setup({ startingSetting: 1 });
    const [a, b] = [await s.brew(20, s.owner, { timestamp: "2026-10-13T08:00:00Z" }), await s.brew(18, s.owner, { timestamp: "2026-10-14T08:00:00Z" })];
    const low = await s.brew(2, s.owner, { timestamp: "2026-10-12T08:00:00Z" });
    const inTheWay = [
      { kind: "brew", id: low, name: "Onyx Southern Weather", day: "2026-10-12", setting: 2 },
      { kind: "startingSetting", id: null, name: null, day: null, setting: 1 },
    ];
    const res = await s.shift({ shift: -3 });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "recalibrate_out_of_range", inTheWay });
    expect(await Promise.all([a, b, low].map(s.settingOf))).toEqual([20, 18, 2]);
    // A dry run lists them too, and gives no example of what can't be.
    const preview = await s.dry({ shift: -3 });
    expect(preview.status).toBe(200);
    expect(preview.body.inTheWay).toEqual(inTheWay);
    expect(preview.body.examples).toEqual([{ before: 18, after: 15 }, { before: 20, after: 17 }]);
    // To exactly 0 is fine, and 9999 is the most.
    expect((await s.shift({ shift: -1 })).status).toBe(200);
    expect((await s.shift({ shift: 9980 })).status).toBe(200);
    expect((await s.shift({ shift: 1 })).status).toBe(409);
    expect(await s.settingOf(a)).toBe(9999);
  });

  it("test_GRINDER_DATA_32_33_a_date_range_goes_by_local_days_and_covers_brews_only_in_part", async () => {
    const s = await setup({ startingSetting: 20 }, "Pacific/Kiritimati"); // UTC+14
    const at = (timestamp: string, utcOffsetMinutes: number | null = null) => s.brew(20, s.owner, { timestamp, utcOffsetMinutes });
    const logs = [
      await at("2025-11-30T09:59:00Z"), // 30 November 23:59
      await at("2025-11-30T10:00:00Z"), // 1 December 00:00
      await at("2025-12-31T09:59:00Z"), // 31 December 23:59
      await at("2025-12-31T10:00:00Z"), // 1 January
      await at("2025-12-01T09:00:00Z", -600), // its own day: 30 November 23:00
      await at("2026-01-01T09:00:00Z", -600), // its own day: 31 December 23:00
    ];
    const recipe = await s.recipe(20);
    const december = { from: "2025-12-01", to: "2025-12-31" };
    const now = () => Promise.all(logs.map(s.settingOf));
    const res = await s.shift({ shift: -3, ...december });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.counts).toMatchObject({ brews: 3, recipes: 1, startingPoints: 1 });
    expect(await now()).toEqual([20, 17, 17, 20, 20, 17]);
    // All recipes and starting points, whatever the range.
    expect([await s.recipeSetting(recipe), (await s.grinder()).startingSetting]).toEqual([17, 17]);
    expect((await s.shift({ shift: 3, ...december })).status).toBe(200);
    expect(await now()).toEqual([20, 20, 20, 20, 20, 20]);
    // What's in the way is listed with that same day.
    const listed = (await s.dry({ shift: -21, ...december })).body.inTheWay as Array<{ kind: string; day: string }>;
    expect(listed.filter((h) => h.kind === "brew").map((h) => h.day)).toEqual(["2025-12-31", "2025-12-31", "2025-12-01"]);
    // One end only.
    expect((await s.dry({ shift: 1, from: "2026-01-01" })).body.counts.brews).toBe(1);
    expect((await s.dry({ shift: 1, to: "2025-11-30" })).body.counts.brews).toBe(2);
  });

  it("test_GRINDER_DATA_33_without_recipes_only_brews_move", async () => {
    const s = await setup({ startingSetting: 1 }); // not covered, so not in the way
    const log = await s.brew(20);
    const [recipe, run] = [await s.recipe(20), await s.experiment(20)];
    const res = await s.shift({ shift: -3, includeRecipes: false });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.counts).toEqual({ brews: 1, othersBrews: 0, recipes: 0, startingPoints: 0, experiments: 0 });
    expect([await s.settingOf(log), await s.recipeSetting(recipe), await s.baseGrind(run), (await s.grinder()).startingSetting]).toEqual([17, 20, 20, 1]);
  });

  it("test_GRINDER_DATA_38_old_settings_that_couldnt_be_read_are_left_alone", async () => {
    const s = await setup();
    const odd = [await s.brew(2.75), await s.brew(0.75)];
    const good = await s.brew(2.42);
    const recipe = await s.recipe(2.75);
    expect((await s.owner.agent.patch(`${s.base}/grinders/${s.id}`).send({ ...K6, oldSettings: "read" })).status).toBe(200);
    const res = await s.shift({ shift: -3 }); // 0.75 isn't in the way either
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ counts: { brews: 1, recipes: 0 }, examples: [{ before: 162, after: 159 }] });
    expect(await Promise.all([...odd, good].map(s.settingOf))).toEqual([2.75, 0.75, 159]);
    expect(await s.recipeSetting(recipe)).toBe(2.75);
  });

  it("test_GRINDER_DATA_37_a_barista_only_with_their_own_brews_and_experiments", async () => {
    const s = await setup();
    const [barista, viewer, outsider] = [await newUser(), await newUser(), await newUser()];
    await addMember(s.owner, s.ws.id, barista, "barista");
    await addMember(s.owner, s.ws.id, viewer, "viewer");
    expect((await s.dry({ shift: -3 }, viewer)).status).toBe(403);
    expect((await s.dry({ shift: -3 }, outsider)).status).toBe(404);

    const mine = await s.brew(20, barista, { timestamp: "2026-12-10T12:00:00Z" });
    expect((await s.dry({ shift: -3 }, barista)).body).toMatchObject({ mayApply: true, counts: { othersBrews: 0 } });
    // Someone else's since the dry run: worked out again.
    const theirs = await s.brew(20, s.owner, { timestamp: "2026-11-10T12:00:00Z" });
    const refused = await s.shift({ shift: -3 }, barista);
    expect(refused.status).toBe(403);
    expect(refused.body.error).toMatch(/owner/);
    expect((await s.dry({ shift: -3 }, barista)).body).toMatchObject({ mayApply: false, counts: { brews: 2, othersBrews: 1 } });
    expect(await Promise.all([mine, theirs].map(s.settingOf))).toEqual([20, 20]);
    // Only the brews it covers count.
    expect((await s.shift({ shift: -3, from: "2026-12-01" }, barista)).status).toBe(200);
    expect(await Promise.all([mine, theirs].map(s.settingOf))).toEqual([17, 20]);

    // A brew of someone who deleted their account isn't the barista's either.
    await db.update(brewLogs).set({ userId: null }).where(eq(brewLogs.id, theirs));
    expect((await s.shift({ shift: -3 }, barista)).status).toBe(403);
    expect((await s.dry({ shift: -3 })).body).toMatchObject({ mayApply: true, counts: { othersBrews: 2 } });
    // Of someone else's experiments, only one it would change counts.
    const recent = { shift: -3, from: "2026-12-01" };
    for (const status of ["concluded", "abandoned"]) await s.experiment(20, status);
    expect((await s.dry(recent, barista)).body.mayApply).toBe(true);
    const open = await s.experiment(20);
    expect((await s.shift(recent, barista)).status).toBe(403);
    expect((await s.shift({ ...recent, includeRecipes: false }, barista)).status).toBe(200);
    expect([await s.settingOf(mine), await s.baseGrind(open)]).toEqual([14, 20]);
    expect((await s.shift({ shift: -3 })).status).toBe(200);
  });

  it("test_GRINDER_DATA_38_a_failure_halfway_changes_nothing", async () => {
    const s = await setup({ startingSetting: 20 });
    const [log, recipe, run] = [await s.brew(20), await s.recipe(20), await s.experiment(20)];
    const real = vi.mocked(rewriteHeld).getMockImplementation()!;
    vi.mocked(rewriteHeld).mockImplementationOnce(async (...args) => {
      await real(...args);
      throw new Error("halfway");
    });
    expect((await s.shift({ shift: -3 })).status).toBe(500);
    expect([await s.settingOf(log), await s.recipeSetting(recipe), await s.baseGrind(run), (await s.grinder()).startingSetting]).toEqual([20, 20, 20, 20]);
  });

  it("test_GRINDER_DATA_31_a_dry_run_answers_the_same_and_writes_nothing", async () => {
    const s = await setup({ startingSetting: 30 });
    const logs = [];
    for (const [i, setting] of [11, 12, 13, 14, 15, 15, 16].entries()) logs.push(await s.brew(setting, s.owner, { timestamp: `2026-10-1${i}T08:00:00Z` }));
    const res = await s.dry({ shift: 2 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      counts: { brews: 7, othersBrews: 0, recipes: 0, startingPoints: 1, experiments: 0 },
      examples: [16, 15, 14, 13, 12].map((before) => ({ before, after: before + 2 })), // the newest brews' first, each once
      inTheWay: [],
      mayApply: true,
    });
    expect([await s.settingOf(logs[0]!), (await s.grinder()).startingSetting]).toEqual([11, 30]);
    expect((await s.shift({ shift: 2 })).body).toEqual(res.body);
    expect(await s.settingOf(logs[0]!)).toBe(13);
  });

  it("test_GRINDER_DATA_30_checks_the_body_and_the_grinder_is_this_workspaces", async () => {
    const s = await setup(K6);
    for (const bad of [{ shift: 0 }, { shift: 1.5 }, { shift: "3" }, { shift: 10000 }, { shift: 3, from: "2026-12-31", to: "2026-12-01" }, { shift: 3, from: "December" }, { shift: 3, from: undefined }, { shift: 3, includeRecipes: undefined }, { shift: 3, dryRun: undefined }]) {
      expect((await s.shift(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    const plain = await setup();
    expect((await plain.dry({ shift: 1.5 })).status).toBe(200);
    expect((await plain.dry({ shift: 1.555 })).status).toBe(400);
    expect((await s.owner.agent.post(`${s.base}/grinders/${plain.id}/recalibrate`).send({ ...all, shift: 3, dryRun: true })).status).toBe(404);
  });
});
