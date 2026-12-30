import { describe, expect, it } from "vitest";
import type { MethodKind, RecipeStyle } from "@barista/shared/schema";
import { typicalSettingFor } from "@barista/shared/typicalSettings";
import { addMember, newBrewer, newBean, newUser, newWorkspace, type TestUser } from "./helpers.js";

async function setup() {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}/grinders`;
  const grinder = async (name: string) => {
    const res = await owner.agent.post(base).send({ name });
    expect(res.status).toBe(201);
    return res.body.grinder.id as string;
  };
  return { owner, ws, base, grinder };
}

async function brew(user: TestUser, wsId: string, fields: Record<string, unknown>) {
  const res = await user.agent.post(`/api/workspaces/${wsId}/brew-logs`).send({ actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150, ...fields });
  return res;
}

describe("grinders", () => {
  it("create, list (active first), rename, notes; names unique per workspace", async () => {
    const { owner, base, grinder } = await setup();
    const c40 = await grinder("Comandante C40");
    const res = await owner.agent.post(base).send({ name: "  Timemore C3 ", notes: "  stepped " });
    expect(res.body.grinder).toMatchObject({ name: "Timemore C3", notes: "stepped", archivedAt: null });
    expect(typeof res.body.grinder.createdAt).toBe("string"); // date added, for sorting lists
    expect((await owner.agent.post(base).send({ name: "comandante c40" })).status).toBe(409);

    await owner.agent.patch(`${base}/${c40}`).send({ archived: true });
    const list = await owner.agent.get(base);
    expect(list.body.grinders.map((g: { name: string }) => g.name)).toEqual(["Timemore C3", "Comandante C40"]);

    const renamed = await owner.agent.patch(`${base}/${c40}`).send({ name: "C40 MK4", notes: "" });
    expect(renamed.body.grinder).toMatchObject({ name: "C40 MK4", notes: null });
  });

  it("archive keeps the first archive date; restore clears it", async () => {
    const { owner, base, grinder } = await setup();
    const id = await grinder("Ode");
    const first = (await owner.agent.patch(`${base}/${id}`).send({ archived: true })).body.grinder.archivedAt;
    expect(first).toEqual(expect.any(String));
    await new Promise((r) => setTimeout(r, 1100));
    expect((await owner.agent.patch(`${base}/${id}`).send({ archived: true })).body.grinder.archivedAt).toBe(first);
    expect((await owner.agent.patch(`${base}/${id}`).send({ archived: false })).body.grinder.archivedAt).toBeNull();
  });

  it("usage counts brews and recipes; delete unlinks them", async () => {
    const { owner, ws, base, grinder } = await setup();
    const unused = await grinder("Unused");
    expect((await owner.agent.get(`${base}/${unused}/usage`)).body).toEqual({ brewLogCount: 0, recipeCount: 0 });
    expect((await owner.agent.delete(`${base}/${unused}`)).status).toBe(204);
    const used = await grinder("Used");
    const bean = await newBean(owner, ws.id);
    const logged = await brew(owner, ws.id, { beanId: bean, grinderId: used });
    expect((await owner.agent.get(`${base}/${used}/usage`)).body.brewLogCount).toBe(1);
    expect((await owner.agent.delete(`${base}/${used}`)).status).toBe(204);
    const log = (await owner.agent.get(`/api/workspaces/${ws.id}/brew-logs/${logged.body.brewLog.id}`)).body.brewLog;
    expect(log).toMatchObject({ grinderId: null, grinder: null });
    expect((await owner.agent.get(`${base}/${used}/usage`)).status).toBe(404);
  });

  it("starting points: general, per method or style; methods it can't do (docs/api/grinders.md §3b)", async () => {
    const { owner, base } = await setup();
    const fresh = (await owner.agent.post(base).send({ name: "Fresh" })).body.grinder;
    expect(fresh).toMatchObject({ startingSetting: null, startingPoints: null, unavailableMethods: null });

    const points = [
      { method: "espresso", style: null, setting: 8 },
      { method: "filter", style: "cold_brew", setting: 30.5 },
    ];
    const res = await owner.agent.post(base).send({ name: "Niche", startingSetting: 20, startingPoints: points, unavailableMethods: ["stovetop"] });
    expect(res.status).toBe(201);
    expect(res.body.grinder).toMatchObject({ startingSetting: 20, startingPoints: points, unavailableMethods: ["stovetop"] });
    const id = res.body.grinder.id as string;

    // Empty lists are stored as null; a patch leaves fields it doesn't send.
    const cleared = await owner.agent.patch(`${base}/${id}`).send({ startingPoints: [], unavailableMethods: [] });
    expect(cleared.body.grinder).toMatchObject({ startingSetting: 20, startingPoints: null, unavailableMethods: null });

    for (const bad of [
      { startingPoints: [{ method: "espresso", style: "cold_brew", setting: 8 }] }, // not an espresso style
      { startingPoints: [{ method: "filter", style: "other", setting: 8 }] }, // "other" is the method's row
      { startingPoints: [{ method: "espresso", style: null, setting: 8 }, { method: "espresso", style: null, setting: 9 }] }, // twice
      { startingPoints: [{ method: "espresso", style: null, setting: -1 }] },
      { startingPoints: [{ method: "espresso", style: null }] },
      { unavailableMethods: ["espresso", "espresso"] },
      { unavailableMethods: ["siphon"] },
      { startingSetting: 10000 },
    ]) {
      expect((await owner.agent.patch(`${base}/${id}`).send(bad)).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("test_GRINDER_DATA_16_17_typical_settings_are_a_list_of_their_own", async () => {
    const { owner, base } = await setup();
    const url = "https://example.com/c40";
    const row = (change: Record<string, unknown> = {}) => ({ method: "filter", style: null, from: 22, to: 28.5, url: null, ...change });
    const rows = [row({ url }), row({ style: "cold_brew", from: 30, to: 34 }), row({ method: "espresso", from: 8, to: 12 })];
    const made = await owner.agent.post(base).send({ name: "C40", typicalSettings: rows });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.grinder).toMatchObject({ typicalSettings: rows, startingPoints: null });
    const patch = (typicalSettings: unknown) => owner.agent.patch(`${base}/${made.body.grinder.id}`).send({ typicalSettings });

    for (const bad of [
      [row({ from: 28.5 })], // from isn't lower than to
      [row({ from: 30 })],
      [row({ to: 10000 })],
      [row({ from: -1 })],
      [row(), row({ from: 20 })], // the method twice
      [row({ style: "cold_brew" }), row({ style: "cold_brew" })],
      [row({ style: "soup" })], // not a filter style
      [row({ style: "other" })],
      [row({ url: "javascript:alert(1)" })],
      [row({ url: "ftp://example.com/c40" })],
      [row({ url: "example.com" })],
      [{ method: "filter", style: null, from: 22, to: 28 }], // no url
      Array.from({ length: 21 }, () => row()),
    ]) {
      expect((await patch(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await patch([])).body.grinder.typicalSettings).toBeNull();
  });

  it("test_GRINDER_DATA_17_typical_settings_are_whole_clicks_on_a_dial_with_turns", async () => {
    const { owner, base } = await setup();
    const rows = (to: number) => [{ method: "filter", style: null, from: 120, to, url: null }];
    expect((await owner.agent.post(base).send({ name: "K6", ...K6, typicalSettings: rows(162) })).status).toBe(201);
    const bad = await owner.agent.post(base).send({ name: "K6 b", ...K6, typicalSettings: rows(162.5) });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/^typicalSettings\.0\.to: must be whole clicks/);
  });

  it("test_GRINDER_DATA_18_a_recipe_uses_its_styles_row_else_its_methods_and_a_cold_style_only_its_own", () => {
    const row = (method: MethodKind, style: RecipeStyle | null, from: number, to = from + 5) => ({ method, style, from, to, url: null });
    const [filter, immersion, coldBrew] = [row("filter", null, 22), row("filter", "immersion", 26), row("filter", "cold_brew", 32)];
    const grinder = { dialStyle: "plain" as const, typicalSettings: [filter, immersion, coldBrew] };
    expect(typicalSettingFor(grinder, "filter", "immersion")).toEqual(immersion);
    for (const style of ["pour_over", "other", null] as const) expect(typicalSettingFor(grinder, "filter", style), String(style)).toEqual(filter);
    expect(typicalSettingFor(grinder, "filter", "cold_brew")).toEqual(coldBrew);
    for (const style of ["kyoto_drip", "rapid_cold"] as const) expect(typicalSettingFor(grinder, "filter", style), style).toBeNull();
    expect(typicalSettingFor(grinder, "espresso", "standard")).toBeNull();
    expect(typicalSettingFor({ dialStyle: "plain", typicalSettings: null }, "filter", null)).toBeNull();
    // An old setting its dial can't read isn't used.
    expect(typicalSettingFor({ dialStyle: "turns", typicalSettings: [row("filter", "immersion", 2.75, 200), filter] }, "filter", "immersion")).toEqual(filter);
  });

  it("viewers read only; outsiders get 404", async () => {
    const { owner, ws, base, grinder } = await setup();
    const id = await grinder("Shared");
    const viewer = await newUser();
    const outsider = await newUser();
    await addMember(owner, ws.id, viewer, "viewer");
    expect((await viewer.agent.get(base)).status).toBe(200);
    expect((await viewer.agent.post(base).send({ name: "x" })).status).toBe(403);
    expect((await viewer.agent.patch(`${base}/${id}`).send({ archived: true })).status).toBe(403);
    expect((await outsider.agent.get(base)).status).toBe(404);
  });
});

const K6 = { dialStyle: "turns", clicksPerTurn: 60 };
const JX = { dialStyle: "numbers", clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };

describe("dial styles (docs/specs/features/F-GRIND-DIAL.md)", () => {
  it("test_GRIND_DIAL_1_2_3_4_each_style_and_the_fields_it_needs", async () => {
    const { owner, base } = await setup();
    const add = (body: Record<string, unknown>) => owner.agent.post(base).send({ name: `G${Math.random()}`, ...body });
    const none = { clicksPerTurn: null, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false };
    expect((await add({})).body.grinder).toMatchObject({ dialStyle: "plain", ...none });
    expect((await add(K6)).body.grinder).toMatchObject({ ...none, ...K6 });
    const jx = await add(JX);
    expect(jx.status, JSON.stringify(jx.body)).toBe(201);
    expect(jx.body.grinder).toMatchObject(JX);

    for (const [bad, error] of [
      [{ dialStyle: "rings" }, /^dialStyle/],
      [{ dialStyle: "turns" }, /^clicksPerTurn/],
      [{ dialStyle: "turns", clicksPerTurn: 1 }, /^clicksPerTurn/],
      [{ dialStyle: "turns", clicksPerTurn: 1001 }, /^clicksPerTurn/],
      [{ dialStyle: "turns", clicksPerTurn: 60.5 }, /^clicksPerTurn/],
      [{ ...K6, numbersPerTurn: 10 }, /^numbersPerTurn/],
      [{ ...K6, numbersBackwards: true }, /^numbersBackwards/],
      [{ ...JX, clicksPerTurn: 31 }, /^clicksPerTurn/],
      [{ ...JX, clicksPerNumber: null }, /^clicksPerNumber/],
      [{ clicksPerTurn: 60 }, /^clicksPerTurn/], // a plain number has none
    ] as const) {
      const res = await add(bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(res.body.error).toMatch(error);
    }
  });

  it("test_GRIND_DIAL_6_range_and_starting_points_are_whole_clicks_on_a_dial_with_turns", async () => {
    const { owner, base } = await setup();
    const points = (setting: number) => [{ method: "filter", style: null, setting }];
    const k6 = await owner.agent.post(base).send({ name: "K6", ...K6, settingMin: 0, settingMax: 240, startingSetting: 90, startingPoints: points(95) });
    expect(k6.status, JSON.stringify(k6.body)).toBe(201);
    const bads = [{ settingMin: 0.5, settingMax: 240 }, { settingMin: 0, settingMax: 2.4 }, { startingSetting: 2.42 }, { startingPoints: points(2.42) }, { startingSetting: 9999.5 }];
    for (const bad of bads) {
      expect((await owner.agent.patch(`${base}/${k6.body.grinder.id}`).send(bad)).status, JSON.stringify(bad)).toBe(400);
      expect((await owner.agent.post(base).send({ name: "Other", ...K6, ...bad })).status, JSON.stringify(bad)).toBe(400);
    }
    // A plain number keeps its decimals.
    expect((await owner.agent.post(base).send({ name: "Ode", startingSetting: 2.42 })).status).toBe(201);
  });

  it("test_GRIND_DIAL_18_without_history_any_dial_change_saves_and_clears_what_the_style_lacks", async () => {
    const { owner, base, grinder } = await setup();
    const id = await grinder("JX");
    const patch = async (body: Record<string, unknown>) => {
      const res = await owner.agent.patch(`${base}/${id}`).send(body);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body.grinder;
    };
    expect(await patch(JX)).toMatchObject(JX);
    expect(await patch({ name: "JX 2" })).toMatchObject({ ...JX, name: "JX 2" });
    expect(await patch({ dialStyle: "turns", clicksPerTurn: 40 })).toMatchObject({ dialStyle: "turns", clicksPerTurn: 40, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false });
    expect(await patch({ dialStyle: "plain" })).toMatchObject({ dialStyle: "plain", clicksPerTurn: null });
    // Checked against what's stored too.
    expect((await owner.agent.patch(`${base}/${id}`).send({ numbersBackwards: true })).status).toBe(400);
    expect((await owner.agent.patch(`${base}/${id}`).send({ dialStyle: "turns" })).status).toBe(400);
  });

  it("test_GRIND_DIAL_18_a_dial_change_on_a_grinder_with_history_needs_a_choice", async () => {
    const { owner, ws, base, grinder } = await setup();
    const bean = await newBean(owner, ws.id);
    const brewer = await newBrewer(owner, ws.id, "V60");
    const wsBase = `/api/workspaces/${ws.id}`;
    const recipe = { name: "House", brewerId: brewer, targetDoseGrams: 15, targetWaterGrams: 250 };
    const post = async (path: string, body: Record<string, unknown>) => {
      const res = await owner.agent.post(`${wsBase}/${path}`).send(body);
      expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
      return res.body;
    };
    const plainRecipe = (await post("recipes", { ...recipe, name: "No grind" })).recipe.id as string;
    const temps = [{ key: "a", label: "88 °C", tempC: 88 }, { key: "b", label: "93 °C", tempC: 93 }];
    const own = (body: Record<string, unknown>) => (id: string) => owner.agent.patch(`${base}/${id}`).send(body);
    const history: Record<string, (id: string) => PromiseLike<unknown>> = {
      brew: (grinderId) => post("brew-logs", { beanId: bean, grinderId, actualGrindSetting: 20, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 }),
      recipe: (grinderId) => post("recipes", { ...recipe, grindSettings: [{ grinderId, setting: 20 }] }),
      experiment: (grinderId) =>
        post("experiments", { templateKey: "temperature", beanId: bean, recipeId: plainRecipe, mode: "sideBySide", grinderId, baseline: { grindSetting: 20 }, options: temps }),
      range: own({ settingMin: 0, settingMax: 40 }),
      "general starting point": own({ startingSetting: 20 }),
      "starting point": own({ startingPoints: [{ method: "filter", style: null, setting: 20 }] }),
      "typical setting": own({ typicalSettings: [{ method: "filter", style: null, from: 20, to: 24, url: null }] }),
    };
    for (const [name, add] of Object.entries(history)) {
      const id = await grinder(name);
      await add(id);
      const res = await owner.agent.patch(`${base}/${id}`).send({ ...K6, name: `${name} renamed` });
      expect(res.status, name).toBe(409);
      expect(res.body.code, name).toBe("dial_needs_choice");
      const after = (await owner.agent.get(base)).body.grinders.find((g: { id: string }) => g.id === id);
      expect(after, name).toMatchObject({ name, dialStyle: "plain", clicksPerTurn: null }); // nothing saved
      // The rest still saves, also with the same dial sent along.
      expect((await owner.agent.patch(`${base}/${id}`).send({ dialStyle: "plain", notes: "x" })).status, name).toBe(200);
    }
    // A brew without a setting is no history.
    const unset = await grinder("Unset");
    await brew(owner, ws.id, { beanId: bean, grinderId: unset });
    expect((await owner.agent.patch(`${base}/${unset}`).send(K6)).status).toBe(200);
  });

  it("test_GRIND_DIAL_19_20_only_a_new_style_with_the_same_clicks_per_turn_saves_with_history", async () => {
    const { owner, base } = await setup();
    const id = (await owner.agent.post(base).send({ name: "JX", ...JX, startingSetting: 33 })).body.grinder.id as string;
    const patch = (body: Record<string, unknown>) => owner.agent.patch(`${base}/${id}`).send(body);
    for (const change of [
      { numbersBackwards: false },
      { numbersPerTurn: 6, clicksPerNumber: 5 }, // still 30 clicks per turn
      { clicksPerNumber: 4, clicksPerTurn: 40 },
      { dialStyle: "turns", clicksPerTurn: 40 },
      { dialStyle: "plain" },
    ]) {
      expect((await patch(change)).body.code, JSON.stringify(change)).toBe("dial_needs_choice");
    }
    const turns = await patch({ dialStyle: "turns" });
    expect(turns.status, JSON.stringify(turns.body)).toBe(200);
    expect(turns.body.grinder).toMatchObject({ dialStyle: "turns", clicksPerTurn: 30, numbersPerTurn: null, startingSetting: 33 });
    expect((await patch(JX)).body.grinder).toMatchObject({ ...JX, startingSetting: 33 });
  });
});

describe("new burrs (docs/specs/features/F-GRINDER-DATA.md)", () => {
  // What the grinder itself has, whatever burrs are in it.
  const BODY = {
    adjustment: "stepped", dialStyle: "numbers", clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true, settingMin: 30, settingMax: 120,
    stepSize: 1, power: "electric", variableSpeed: true, rpmMin: 300, rpmMax: 1500, unavailableMethods: ["stovetop"],
  };
  const BURRS = { name: "DF64 (SSP MP)", burrType: "flat", burrSizeMm: 64, archiveOld: true };
  async function df64() {
    const all = await setup();
    const res = await all.owner.agent.post(all.base).send({
      name: "DF64", ...BODY, burrType: "conical", burrSizeMm: 60, notes: "Stock burrs", usualAdjustment: 2, startingSetting: 40, startingPoints: [{ method: "espresso", style: null, setting: 36 }],
      typicalSettings: [{ method: "espresso", style: null, from: 33, to: 40, url: null }], offsetMode: "typed", offsetValue: 4,
    });
    expect(res.status).toBe(201);
    const list = async () => (await all.owner.agent.get(all.base)).body.grinders as Array<Record<string, unknown>>;
    return { ...all, old: res.body.grinder, list, url: `${all.base}/${res.body.grinder.id}/new-burrs` };
  }

  it("test_GRINDER_DATA_39_41_42_43_copies_the_grinder_and_leaves_the_rest_on_the_archived_old_entry", async () => {
    const { owner, ws, base, old, url, list } = await df64();
    const beanId = await newBean(owner, ws.id);
    expect((await brew(owner, ws.id, { beanId, grinderId: old.id, actualGrindSetting: 36 })).status).toBe(201);

    const res = await owner.agent.post(url).send({ ...BURRS, name: "  DF64 (SSP MP) " });
    expect(res.status).toBe(201);
    expect(res.body.grinder).toEqual({
      ...BODY, id: expect.any(String), name: "DF64 (SSP MP)", burrType: "flat", burrSizeMm: 64, createdAt: expect.any(String),
      notes: null, usualAdjustment: null, startingSetting: null, startingPoints: null, typicalSettings: null, offsetMode: "learned", offsetValue: null, archivedAt: null,
    });
    expect(res.body.grinder.id).not.toBe(old.id);
    expect(await list()).toEqual([res.body.grinder, { ...old, archivedAt: expect.any(String) }]);
    expect((await owner.agent.get(`${base}/${old.id}/usage`)).body.brewLogCount).toBe(1);
    expect((await owner.agent.get(`${base}/${res.body.grinder.id}/usage`)).body.brewLogCount).toBe(0);
  });

  it("test_GRINDER_DATA_43_the_old_entry_can_stay_active", async () => {
    const { owner, old, url, list } = await df64();
    const res = await owner.agent.post(url).send({ ...BURRS, burrType: null, burrSizeMm: null, archiveOld: false });
    expect(res.body.grinder).toMatchObject({ burrType: null, burrSizeMm: null });
    expect(await list()).toEqual([old, res.body.grinder]);
  });

  it("test_GRINDER_DATA_40_a_taken_name_changes_nothing", async () => {
    const { owner, old, url, list } = await df64();
    const res = await owner.agent.post(url).send({ ...BURRS, name: "df64" });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("A grinder with that name already exists");
    expect(await list()).toEqual([old]);
  });

  it("every field is required; viewers and other workspaces are refused", async () => {
    const { owner, ws, old, url, list } = await df64();
    for (const key of Object.keys(BURRS)) {
      expect((await owner.agent.post(url).send({ ...BURRS, [key]: undefined })).status, key).toBe(400);
    }
    for (const wrong of [{ name: " " }, { burrType: "round" }, { burrSizeMm: 9 }, { notes: "x" }]) {
      expect((await owner.agent.post(url).send({ ...BURRS, ...wrong })).status, JSON.stringify(wrong)).toBe(400);
    }
    const viewer = await newUser();
    await addMember(owner, ws.id, viewer, "viewer");
    expect((await viewer.agent.post(url).send(BURRS)).status).toBe(403);
    const other = await setup();
    expect((await other.owner.agent.post(url).send(BURRS)).status).toBe(404);
    expect((await other.owner.agent.post(`${other.base}/${old.id}/new-burrs`).send(BURRS)).status).toBe(404);
    expect(await list()).toEqual([old]);
    const barista = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    expect((await barista.agent.post(url).send(BURRS)).status).toBe(201);
  });
});

describe("brew logs with grinders", () => {
  it("record the grinder (archived ones included) and refuse another workspace's", async () => {
    const { owner, ws, base, grinder } = await setup();
    const bean = await newBean(owner, ws.id);
    const c40 = await grinder("Comandante C40");
    const created = await brew(owner, ws.id, { beanId: bean, grinderId: c40, actualGrindSetting: 20.5 });
    expect(created.body.brewLog).toMatchObject({ grinderId: c40, actualGrindSetting: 20.5, grinder: { id: c40, name: "Comandante C40" } });
    // The grind setting is a number on the dial (docs/api/brew-logs.md §6).
    for (const actualGrindSetting of ["20", "18 clicks", 20.125, -1]) {
      expect((await brew(owner, ws.id, { beanId: bean, grinderId: c40, actualGrindSetting })).status, String(actualGrindSetting)).toBe(400);
    }

    await owner.agent.patch(`${base}/${c40}`).send({ archived: true });
    const shown = await owner.agent.get(`/api/workspaces/${ws.id}/brew-logs/${created.body.brewLog.id}`);
    expect(shown.body.brewLog.grinder).toEqual({ id: c40, name: "Comandante C40", dialStyle: "plain", clicksPerTurn: null, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false }); // history keeps it
    expect((await brew(owner, ws.id, { beanId: bean, grinderId: c40 })).status).toBe(201); // backdated logging allowed

    const other = await newUser();
    const otherWs = await newWorkspace(other);
    const foreign = (await other.agent.post(`/api/workspaces/${otherWs.id}/grinders`).send({ name: "Theirs" })).body.grinder.id;
    const res = await brew(owner, ws.id, { beanId: bean, grinderId: foreign });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/grinderId/);

    const cleared = await owner.agent.patch(`/api/workspaces/${ws.id}/brew-logs/${created.body.brewLog.id}`).send({ grinderId: null });
    expect(cleared.body.brewLog).toMatchObject({ grinderId: null, grinder: null });
  });

  it("last-setting: newest brew with this grinder AND recipe that has a setting", async () => {
    const { owner, ws, base, grinder } = await setup();
    const bean = await newBean(owner, ws.id);
    const c40 = await grinder("C40");
    const ode = await grinder("Ode");
    const v60 = await newBrewer(owner, ws.id, "V60");
    const mk = async (name: string) =>
      (await owner.agent.post(`/api/workspaces/${ws.id}/recipes`).send({ name, brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250 })).body.recipe.id as string;
    const house = await mk("House");
    const iced = await mk("Iced");
    const at = (d: string) => `2026-10-${d}T08:00:00Z`;
    await brew(owner, ws.id, { beanId: bean, recipeId: house, grinderId: c40, actualGrindSetting: 22, timestamp: at("10") });
    await brew(owner, ws.id, { beanId: bean, recipeId: house, grinderId: c40, actualGrindSetting: 20, timestamp: at("12") });
    await brew(owner, ws.id, { beanId: bean, recipeId: house, grinderId: c40, timestamp: at("14") }); // no setting: skipped
    await brew(owner, ws.id, { beanId: bean, recipeId: house, grinderId: ode, actualGrindSetting: 4.2, timestamp: at("15") }); // other grinder
    await brew(owner, ws.id, { beanId: bean, recipeId: iced, grinderId: c40, actualGrindSetting: 16, timestamp: at("16") }); // other recipe

    const last = await owner.agent.get(`${base}/${c40}/last-setting?recipeId=${house}`);
    expect(last.body.lastSetting).toMatchObject({ grindSetting: 20, timestamp: "2026-10-12T08:00:00.000Z" });
    expect((await owner.agent.get(`${base}/${ode}/last-setting?recipeId=${house}`)).body.lastSetting.grindSetting).toBe(4.2);
    expect((await owner.agent.get(`${base}/${ode}/last-setting?recipeId=${iced}`)).body.lastSetting).toBeNull();
    expect((await owner.agent.get(`${base}/${c40}/last-setting`)).status).toBe(400);
  });
});

describe("recipe default grinder", () => {
  it("is optional, must be in the workspace, and clears when the grinder is deleted", async () => {
    const owner = await newUser("owner");
    const ws = await newWorkspace(owner);
    const v60 = await newBrewer(owner, ws.id, "V60");
    const grinder = (await owner.agent.post(`/api/workspaces/${ws.id}/grinders`).send({ name: "C40" })).body.grinder.id as string;
    const base = `/api/workspaces/${ws.id}/recipes`;
    const recipe = { name: "R", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250 };

    expect((await owner.agent.post(base).send(recipe)).body.recipe.defaultGrinderId).toBeNull();
    const created = await owner.agent.post(base).send({ ...recipe, defaultGrinderId: grinder });
    expect(created.body.recipe.defaultGrinderId).toBe(grinder);

    const other = await newWorkspace(owner);
    const foreign = (await owner.agent.post(`/api/workspaces/${other.id}/grinders`).send({ name: "Elsewhere" })).body.grinder.id;
    expect((await owner.agent.post(base).send({ ...recipe, defaultGrinderId: foreign })).body.error).toMatch(/defaultGrinderId/);
    const url = `${base}/${created.body.recipe.id}`;
    expect((await owner.agent.patch(url).send({ defaultGrinderId: foreign })).status).toBe(400);
    expect((await owner.agent.patch(url).send({ defaultGrinderId: null })).body.recipe.defaultGrinderId).toBeNull();

    await owner.agent.patch(url).send({ defaultGrinderId: grinder });
    expect((await owner.agent.delete(`/api/workspaces/${ws.id}/grinders/${grinder}`)).status).toBe(204); // a default doesn't block deleting
    expect((await owner.agent.get(base)).body.recipes.find((r: { id: string }) => r.id === created.body.recipe.id).defaultGrinderId).toBeNull();
  });
});

describe("grind speed", () => {
  it("grinders: variableSpeed with an optional RPM range, a pair, only when variable speed (docs/api/grinders.md §3b)", async () => {
    const { owner, base } = await setup();
    const created = await owner.agent.post(base).send({ name: "EK43", variableSpeed: true, rpmMin: 300, rpmMax: 1500 });
    expect(created.status).toBe(201);
    expect(created.body.grinder).toMatchObject({ variableSpeed: true, rpmMin: 300, rpmMax: 1500 });
    expect((await owner.agent.post(base).send({ name: "Plain" })).body.grinder).toMatchObject({ variableSpeed: false, rpmMin: null, rpmMax: null });

    expect((await owner.agent.post(base).send({ name: "A", variableSpeed: true, rpmMin: 300 })).status).toBe(400); // one end
    expect((await owner.agent.post(base).send({ name: "B", variableSpeed: true, rpmMin: 900, rpmMax: 600 })).status).toBe(400);
    expect((await owner.agent.post(base).send({ name: "C", variableSpeed: true, rpmMin: 10, rpmMax: 600 })).status).toBe(400);
    expect((await owner.agent.post(base).send({ name: "D", rpmMin: 300, rpmMax: 600 })).status).toBe(400); // not variable speed

    const url = `${base}/${created.body.grinder.id}`;
    expect((await owner.agent.patch(url).send({ rpmMin: 400, rpmMax: 1200 })).body.grinder).toMatchObject({ rpmMin: 400, rpmMax: 1200 });
    expect((await owner.agent.patch(url).send({ rpmMax: null })).body.grinder).toMatchObject({ variableSpeed: true, rpmMin: null, rpmMax: null });
    await owner.agent.patch(url).send({ rpmMin: 400, rpmMax: 1200 });
    // Switching it off clears the range; a range alone then needs it back on.
    expect((await owner.agent.patch(url).send({ variableSpeed: false })).body.grinder).toMatchObject({ variableSpeed: false, rpmMin: null, rpmMax: null });
    expect((await owner.agent.patch(url).send({ rpmMin: 400, rpmMax: 1200 })).status).toBe(400);
    expect((await owner.agent.patch(url).send({ variableSpeed: false, rpmMin: 400, rpmMax: 1200 })).status).toBe(400);
  });

  it("brews: grindRpm only with a variable-speed grinder, within its range when sent (docs/api/brew-logs.md §6)", async () => {
    const { owner, ws, base } = await setup();
    const bean = await newBean(owner, ws.id);
    const ek = (await owner.agent.post(base).send({ name: "EK43", variableSpeed: true, rpmMin: 300, rpmMax: 1500 })).body.grinder.id as string;
    const free = (await owner.agent.post(base).send({ name: "DF64V", variableSpeed: true })).body.grinder.id as string;
    const fixed = (await owner.agent.post(base).send({ name: "C40" })).body.grinder.id as string;

    const created = await brew(owner, ws.id, { beanId: bean, grinderId: ek, grindRpm: 900 });
    expect(created.status).toBe(201);
    expect(created.body.brewLog.grindRpm).toBe(900);
    expect((await brew(owner, ws.id, { beanId: bean, grinderId: free, grindRpm: 2000 })).status).toBe(201); // no range: any 50–5000
    expect((await brew(owner, ws.id, { beanId: bean, grinderId: fixed })).body.brewLog.grindRpm).toBeNull();

    expect((await brew(owner, ws.id, { beanId: bean, grinderId: ek, grindRpm: 1600 })).status).toBe(400); // outside the range
    expect((await brew(owner, ws.id, { beanId: bean, grinderId: fixed, grindRpm: 900 })).status).toBe(400);
    expect((await brew(owner, ws.id, { beanId: bean, grindRpm: 900 })).status).toBe(400); // no grinder
    expect((await brew(owner, ws.id, { beanId: bean, grinderId: free, grindRpm: 900.5 })).status).toBe(400);

    const url = `/api/workspaces/${ws.id}/brew-logs/${created.body.brewLog.id}`;
    // A narrower range later doesn't block editing the notes, only a new RPM.
    await owner.agent.patch(`${base}/${ek}`).send({ rpmMin: 1000, rpmMax: 1500 });
    expect((await owner.agent.patch(url).send({ tastingNotes: "sweet" })).status).toBe(200);
    expect((await owner.agent.patch(url).send({ grindRpm: 800 })).status).toBe(400);
    // Moving to a grinder without speed control needs the RPM cleared too.
    expect((await owner.agent.patch(url).send({ grinderId: fixed })).status).toBe(400);
    expect((await owner.agent.patch(url).send({ grinderId: fixed, grindRpm: null })).body.brewLog).toMatchObject({ grinderId: fixed, grindRpm: null });
  });
});
