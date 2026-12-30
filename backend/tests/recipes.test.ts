import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLAIN_DIAL } from "@barista/shared/grindDial";
import { recipeSteps } from "@barista/shared/schema";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "../src/db.js";
import { newBrewer, newBean, newBrewLog, newUser, newWorkspace, styleId } from "./helpers.js";

async function setup() {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}/recipes`;
  const v60 = await newBrewer(owner, ws.id, "V60");
  const recipe = { name: "House V60", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250 };
  const grinder = async (name: string) =>
    (await owner.agent.post(`/api/workspaces/${ws.id}/grinders`).send({ name })).body.grinder.id as string;
  return { owner, ws, base, recipe, grinder };
}

describe("recipe fields", () => {
  it("water is required; expected yield, finish time and temp are optional and nullable", async () => {
    const { owner, base, recipe } = await setup();
    const { targetWaterGrams: _omit, ...noWater } = recipe;
    expect((await owner.agent.post(base).send(noWater)).body.error).toMatch(/targetWaterGrams/);

    const full = await owner.agent.post(base).send({ ...recipe, expectedYieldGrams: 220, expectedFinishMinSec: 165, expectedFinishMaxSec: 195, targetTempC: 94 });
    expect(full.body.recipe).toMatchObject({ targetWaterGrams: 250, expectedYieldGrams: 220, expectedFinishMinSec: 165, expectedFinishMaxSec: 195, targetTempC: 94, grindSettings: [], steps: [] });
    const cleared = await owner.agent.patch(`${base}/${full.body.recipe.id}`).send({ expectedYieldGrams: null, expectedFinishMaxSec: null });
    expect(cleared.body.recipe).toMatchObject({ expectedYieldGrams: null, expectedFinishMinSec: null, expectedFinishMaxSec: null, targetTempC: 94 });
    expect((await owner.agent.post(base).send({ ...recipe, targetGrindSetting: "20" })).status).toBe(201); // unknown keys ignored on create
    expect((await owner.agent.patch(`${base}/${full.body.recipe.id}`).send({ targetGrindSetting: "20" })).status).toBe(400); // rejected on PATCH
  });
});

describe("finish offset (docs/api/recipes.md §5)", () => {
  it("optional whole seconds 0-60; null = the brewer's, 0 kept as none", async () => {
    const { owner, base, recipe } = await setup();
    expect((await owner.agent.post(base).send(recipe)).body.recipe.finishOffsetSec).toBeNull();
    const created = await owner.agent.post(base).send({ ...recipe, finishOffsetSec: 0 });
    expect(created.body.recipe.finishOffsetSec).toBe(0);
    const url = `${base}/${created.body.recipe.id}`;
    expect((await owner.agent.patch(url).send({ finishOffsetSec: 5 })).body.recipe.finishOffsetSec).toBe(5);
    expect((await owner.agent.get(base)).body.recipes.find((r: { id: string }) => r.id === created.body.recipe.id).finishOffsetSec).toBe(5);
    expect((await owner.agent.patch(url).send({ finishOffsetSec: -3 })).body.recipe.finishOffsetSec).toBe(-3);
    expect((await owner.agent.patch(url).send({ finishOffsetSec: null })).body.recipe.finishOffsetSec).toBeNull();
    for (const bad of [61, -61, 2.5, "4"]) {
      expect((await owner.agent.post(base).send({ ...recipe, finishOffsetSec: bad })).status, JSON.stringify(bad)).toBe(400);
      expect((await owner.agent.patch(url).send({ finishOffsetSec: bad })).status, JSON.stringify(bad)).toBe(400);
    }
  });
});

describe("start trigger (docs/api/recipes.md §5)", () => {
  it("SCALE-START-7: one of the four, nullable; null = the brewer's", async () => {
    const { owner, base, recipe } = await setup();
    expect((await owner.agent.post(base).send(recipe)).body.recipe.startTrigger).toBeNull();
    const created = await owner.agent.post(base).send({ ...recipe, startTrigger: "either" });
    expect(created.body.recipe.startTrigger).toBe("either");
    const url = `${base}/${created.body.recipe.id}`;
    for (const startTrigger of ["button", "pour", null, "lift"]) {
      expect((await owner.agent.patch(url).send({ startTrigger })).body.recipe.startTrigger, `${startTrigger}`).toBe(startTrigger);
    }
    expect((await owner.agent.get(base)).body.recipes.find((r: { id: string }) => r.id === created.body.recipe.id).startTrigger).toBe("lift");
    for (const bad of ["drop", "", 1, true]) {
      expect((await owner.agent.post(base).send({ ...recipe, startTrigger: bad })).status, JSON.stringify(bad)).toBe(400);
      expect((await owner.agent.patch(url).send({ startTrigger: bad })).status, JSON.stringify(bad)).toBe(400);
    }
  });
});

describe("a prep step that records a weight (docs/api/recipes.md §5)", () => {
  const prep = (fields: Record<string, unknown> = {}) => ({ stepType: "prep", label: "Weigh", ...fields });
  const bloom = { stepType: "bloom", durationSec: 30, targetWaterGrams: 45 };

  it("PREP-WEIGH-1: Beans in, Grounds out, or null for nothing", async () => {
    const { owner, base, recipe } = await setup();
    const steps = [prep({ records: "beans_in" }), prep({ records: "grounds_out" }), prep({ records: null }), prep(), bloom];
    const created = await owner.agent.post(base).send({ ...recipe, steps });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const records = (r: { steps: Array<{ records: string | null }> }) => r.steps.map((s) => s.records);
    expect(records(created.body.recipe)).toEqual(["beans_in", "grounds_out", null, null, null]);
    expect(records((await owner.agent.get(base)).body.recipes[0])).toEqual(["beans_in", "grounds_out", null, null, null]);
    const url = `${base}/${created.body.recipe.id}`;
    expect(records((await owner.agent.patch(url).send({ steps: [prep({ records: "grounds_out" }), bloom] })).body.recipe)).toEqual(["grounds_out", null]);
    expect(records((await owner.agent.patch(url).send({ targetTempC: 93 })).body.recipe)).toEqual(["grounds_out", null]);
  });

  it.each([
    ["another value", [prep({ records: "water" })], /records/],
    ["a step that isn't prep", [{ ...bloom, records: "beans_in" }], /records: isn't allowed for a bloom step/],
    ["the same weight twice", [prep({ records: "beans_in" }), prep({ records: "beans_in" })], /steps\.1\.records: only one step can record beans_in/],
  ])("PREP-WEIGH-1, 2: rejects %s", async (_label, steps, error) => {
    const { owner, base, recipe } = await setup();
    const { id } = (await owner.agent.post(base).send(recipe)).body.recipe;
    for (const res of [await owner.agent.post(base).send({ ...recipe, steps }), await owner.agent.patch(`${base}/${id}`).send({ steps })]) {
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(error);
    }
  });
});

describe("date added", () => {
  it("is set on create, returned in the list, and can't be sent", async () => {
    const { owner, base, recipe } = await setup();
    const before = Date.now() - 2000;
    const made = (await owner.agent.post(base).send(recipe)).body.recipe;
    expect(new Date(made.createdAt).getTime()).toBeGreaterThanOrEqual(before);
    const listed = (await owner.agent.get(base)).body.recipes[0];
    expect(listed.createdAt).toBe(made.createdAt);
    expect((await owner.agent.patch(`${base}/${made.id}`).send({ createdAt: "2020-01-01T00:00:00.000Z" })).status).toBe(400);
  });
});

describe("target finish window", () => {
  it("one end alone defaults the other to ±15 s (never below 0); both must be in order", async () => {
    const { owner, base, recipe } = await setup();
    const window = async (body: Record<string, unknown>) => {
      const res = await owner.agent.post(base).send({ ...recipe, ...body });
      return res.status === 201 ? [res.body.recipe.expectedFinishMinSec, res.body.recipe.expectedFinishMaxSec] : res.body.error;
    };
    expect(await window({ expectedFinishMinSec: 165 })).toEqual([165, 180]);
    expect(await window({ expectedFinishMaxSec: 195 })).toEqual([180, 195]);
    expect(await window({ expectedFinishMaxSec: 10 })).toEqual([0, 10]);
    expect(await window({ expectedFinishMinSec: 86395 })).toEqual([86395, 86400]);
    expect(await window({ expectedFinishMinSec: 180, expectedFinishMaxSec: 180 })).toEqual([180, 180]);
    expect(await window({})).toEqual([null, null]);
    expect(await window({ expectedFinishMinSec: 200, expectedFinishMaxSec: 190 })).toMatch(/must not be after/);
  });

  it("PATCH: one end re-derives the other; omitting both leaves it alone", async () => {
    const { owner, base, recipe } = await setup();
    const id = (await owner.agent.post(base).send({ ...recipe, expectedFinishMinSec: 165, expectedFinishMaxSec: 195 })).body.recipe.id;
    const patch = async (body: Record<string, unknown>) => {
      const r = (await owner.agent.patch(`${base}/${id}`).send(body)).body.recipe;
      return [r.expectedFinishMinSec, r.expectedFinishMaxSec];
    };
    expect(await patch({ name: "Renamed" })).toEqual([165, 195]);
    expect(await patch({ expectedFinishMinSec: 200 })).toEqual([200, 215]);
  });

  it("espresso's shot time defaults to ±3 s, on POST and PATCH", async () => {
    const { owner, ws, base, recipe } = await setup();
    const gaggia = (await owner.agent.post(`/api/workspaces/${ws.id}/brewers`).send({ name: "Gaggia", kind: "espresso" })).body.brewer.id;
    const shot = { name: "Shot", brewerId: gaggia, targetDoseGrams: 18, expectedYieldGrams: 36 };
    const created = (await owner.agent.post(base).send({ ...shot, expectedFinishMinSec: 25 })).body.recipe;
    expect([created.expectedFinishMinSec, created.expectedFinishMaxSec]).toEqual([25, 28]);
    const patched = (await owner.agent.patch(`${base}/${created.id}`).send({ expectedFinishMaxSec: 32 })).body.recipe;
    expect([patched.expectedFinishMinSec, patched.expectedFinishMaxSec]).toEqual([29, 32]);
    // Moving a filter recipe to the espresso brewer uses the brewer it moves to.
    const v60 = (await owner.agent.post(base).send(recipe)).body.recipe.id;
    const moved = (await owner.agent.patch(`${base}/${v60}`).send({ brewerId: gaggia, targetWaterGrams: null, expectedYieldGrams: 36, expectedFinishMinSec: 25 })).body.recipe;
    expect([moved.expectedFinishMinSec, moved.expectedFinishMaxSec]).toEqual([25, 28]);
  });
});

describe("grind starting points", () => {
  it("one per grinder, named, sorted, replaced as a whole on PATCH", async () => {
    const { owner, base, recipe, grinder } = await setup();
    const ode = await grinder("Ode");
    const c40 = await grinder("Comandante C40");
    const res = await owner.agent.post(base).send({ ...recipe, grindSettings: [{ grinderId: ode, setting: 4.2 }, { grinderId: c40, setting: 20 }] });
    expect(res.body.recipe.grindSettings).toEqual([
      { grinderId: c40, grinderName: "Comandante C40", setting: 20, ...PLAIN_DIAL },
      { grinderId: ode, grinderName: "Ode", setting: 4.2, ...PLAIN_DIAL },
    ]);
    const replaced = await owner.agent.patch(`${base}/${res.body.recipe.id}`).send({ grindSettings: [{ grinderId: ode, setting: 5 }] });
    expect(replaced.body.recipe.grindSettings).toEqual([{ grinderId: ode, grinderName: "Ode", setting: 5, ...PLAIN_DIAL }]);
    const untouched = await owner.agent.patch(`${base}/${res.body.recipe.id}`).send({ name: "Renamed" });
    expect(untouched.body.recipe.grindSettings).toHaveLength(1);    // A number on the dial (docs/api/recipes.md §5): no text, at most 2 decimals.
    for (const setting of ["20", "18 clicks", 20.125, -1, 10000]) {
      const bad = await owner.agent.post(base).send({ ...recipe, grindSettings: [{ grinderId: ode, setting }] });
      expect(bad.status, String(setting)).toBe(400);
    }
  });

  it("GRIND-DIAL-6, 17: a setting is whole clicks from 0 to 9999 on a dial with turns, and comes with the dial", async () => {
    const { owner, ws, base, recipe, grinder } = await setup();
    const c40 = await grinder("C40");
    const k6 = (await owner.agent.post(`/api/workspaces/${ws.id}/grinders`).send({ name: "K6", dialStyle: "turns", clicksPerTurn: 60 })).body.grinder.id as string;
    const settings = (setting: number) => ({ grindSettings: [{ grinderId: c40, setting: 2.42 }, { grinderId: k6, setting }] });
    const created = await owner.agent.post(base).send({ ...recipe, ...settings(162) });
    expect(created.body.recipe.grindSettings).toEqual([
      { grinderId: c40, grinderName: "C40", setting: 2.42, ...PLAIN_DIAL },
      { grinderId: k6, grinderName: "K6", setting: 162, ...PLAIN_DIAL, dialStyle: "turns", clicksPerTurn: 60 },
    ]);
    const one = `${base}/${created.body.recipe.id}`;
    for (const bad of [2.42, -1, 10000]) {
      for (const refused of [await owner.agent.post(base).send({ ...recipe, ...settings(bad) }), await owner.agent.patch(one).send(settings(bad))]) {
        expect(refused.status, String(bad)).toBe(400);
        expect(refused.body.error).toMatch(/^grindSettings\.1\.setting/);
      }
    }
    for (const good of [0, 9999]) expect((await owner.agent.patch(one).send(settings(good))).body.recipe.grindSettings[1].setting).toBe(good);
  });

  it("refuses duplicates and other workspaces' grinders; survives archiving, goes with grinder deletion", async () => {
    const { owner, ws, base, recipe, grinder } = await setup();
    const c40 = await grinder("C40");
    expect((await owner.agent.post(base).send({ ...recipe, grindSettings: [{ grinderId: c40, setting: 20 }, { grinderId: c40, setting: 21 }] })).body.error).toMatch(/more than once/);
    const other = await newUser();
    const otherWs = await newWorkspace(other);
    const foreign = (await other.agent.post(`/api/workspaces/${otherWs.id}/grinders`).send({ name: "Theirs" })).body.grinder.id;
    expect((await owner.agent.post(base).send({ ...recipe, grindSettings: [{ grinderId: foreign, setting: 1 }] })).body.error).toMatch(/grinderId/);

    const id = (await owner.agent.post(base).send({ ...recipe, grindSettings: [{ grinderId: c40, setting: 20 }] })).body.recipe.id;
    await owner.agent.patch(`/api/workspaces/${ws.id}/grinders/${c40}`).send({ archived: true });
    expect((await owner.agent.get(base)).body.recipes.find((r: { id: string }) => r.id === id).grindSettings).toHaveLength(1);
    await owner.agent.delete(`/api/workspaces/${ws.id}/grinders/${c40}`); // unused by brews, so deletable
    expect((await owner.agent.get(base)).body.recipes.find((r: { id: string }) => r.id === id).grindSettings).toEqual([]);
  });
});

describe("default prep (docs/api/recipes.md §5 prepToolIds)", () => {
  it("in checklist order, replaced as a whole on PATCH; only this workspace's tools; a deleted tool drops off", async () => {
    const { owner, ws, base, recipe } = await setup();
    const tools = `/api/workspaces/${ws.id}/prep-tools`;
    const byName = async (w: string, name: string) => ((await owner.agent.get(`/api/workspaces/${w}/prep-tools`)).body.tools as Array<{ id: string; name: string }>).find((t) => t.name === name)!.id;
    const [rinsed, rdt] = [await byName(ws.id, "Rinsed paper filter"), await byName(ws.id, "RDT")];

    expect((await owner.agent.post(base).send(recipe)).body.recipe.prepToolIds).toEqual([]);
    const res = await owner.agent.post(base).send({ ...recipe, name: "Prepped", prepToolIds: [rdt, rinsed] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.recipe.prepToolIds).toEqual([rinsed, rdt]); // the tools' order, not the sent one
    const id = res.body.recipe.id as string;
    expect((await owner.agent.patch(`${base}/${id}`).send({ targetTempC: 93 })).body.recipe.prepToolIds).toHaveLength(2);
    expect((await owner.agent.patch(`${base}/${id}`).send({ prepToolIds: [rdt] })).body.recipe.prepToolIds).toEqual([rdt]);

    const other = await newWorkspace(owner);
    const theirs = await byName(other.id, "RDT");
    const foreign = await owner.agent.patch(`${base}/${id}`).send({ prepToolIds: [theirs] });
    expect(foreign.status).toBe(400);
    expect(foreign.body.error).toMatch(/prepToolIds/);
    expect((await owner.agent.post(base).send({ ...recipe, name: "Twice", prepToolIds: [rdt, rdt] })).status).toBe(400);

    expect((await owner.agent.get(`${tools}/${rdt}/usage`)).body).toEqual({ brewLogCount: 0, recipeCount: 1 });
    expect((await owner.agent.delete(`${tools}/${rdt}`)).status).toBe(204);
    expect((await owner.agent.get(base)).body.recipes.find((r: { id: string }) => r.id === id).prepToolIds).toEqual([]);
  });
});

describe("recipe steps", () => {
  const bloom = { stepType: "bloom", durationSec: 10, targetWaterGrams: 45 };

  it("stores typed steps back to back: duration, how each moves on, values", async () => {
    const { owner, base, recipe } = await setup();
    const steps = [
      { ...bloom, advance: "tap", targetTempC: 85 }, // waits for the kettle
      { stepType: "swirl", durationSec: 0 }, // instant
      { stepType: "wait", durationSec: 20 },
      { stepType: "bloom", label: " Second bloom ", durationSec: 10, advance: "auto_log", targetWaterGrams: 90 },
      { stepType: "pour", durationSec: 60, targetWaterGrams: 250, targetTempC: 93 },
      { stepType: "wait", label: "Drawdown", durationSec: null }, // until you finish
    ];
    const res = await owner.agent.post(base).send({ ...recipe, steps });
    expect(res.status).toBe(201);
    const shape = (s: Record<string, unknown>) => [s.stepOrder, s.stepType, s.label, s.durationSec, s.advance, s.targetWaterGrams, s.targetTempC];
    expect(res.body.recipe.steps.map(shape)).toEqual([
      [1, "bloom", null, 10, "tap", 45, 85],
      [2, "swirl", null, 0, "auto", null, null],
      [3, "wait", null, 20, "auto", null, null],
      [4, "bloom", "Second bloom", 10, "auto_log", 90, null],
      [5, "pour", null, 60, "auto", 250, 93],
      [6, "wait", "Drawdown", null, "auto", null, null],
    ]);
    expect(res.body.recipe).toMatchObject({ flowUnit: "g_s" });
    // A tap step's duration is only a guide, so it can be left out.
    expect((await owner.agent.post(base).send({ ...recipe, steps: [{ ...bloom, durationSec: undefined, advance: "tap" }] })).status).toBe(201);
  });

  it.each([
    ["water missing on a pour", [{ stepType: "pour", durationSec: 30 }], /required for a pour step/],
    ["water on a swirl", [{ stepType: "swirl", durationSec: 5, targetWaterGrams: 50 }], /isn't allowed for a swirl step/],
    ["an auto step without a duration", [{ stepType: "stir" }], /durationSec/],
    ["open-ended before the last step", [{ stepType: "wait", durationSec: null }, bloom], /only the last step/],
    ["an open-ended auto_log step", [{ stepType: "wait", durationSec: null, advance: "auto_log" }], /auto_log/],
    ["pour-to going down", [bloom, { stepType: "pour", durationSec: 20, targetWaterGrams: 40 }], /less than an earlier step/],
    ["pressure on a pour-over", [{ stepType: "other", label: "x", durationSec: 5, pressureBar: 9 }], /espresso/],
    ["first drop on a pour-over", [{ ...bloom, advance: "first_drop" }], /espresso/],
    ["an espresso step type", [{ stepType: "soak", durationSec: 10 }], /espresso/],
    ["unknown type", [{ stepType: "flip", durationSec: 5 }], /stepType/],
  ])("rejects %s", async (_label, steps, error) => {
    const { owner, base, recipe } = await setup();
    const res = await owner.agent.post(base).send({ ...recipe, steps });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(error);
  });

  it("stores the kettle setting, pour style and rate, and the notes before and after (docs/api/recipes.md §5)", async () => {
    const { owner, ws, base, recipe } = await setup();
    const steps = [
      { stepType: "prep", label: "Heat the kettle", kettleSetC: 86 },
      { ...bloom, targetTempC: 86, pourStyle: "spiral", pourRateGs: 4, noteBefore: "Close switch" },
      { stepType: "wait", durationSec: 20, kettleSetC: 92, noteBefore: " Open switch ", noteAfter: "Close switch" },
      { stepType: "pour", durationSec: 30, targetWaterGrams: 145, targetTempC: 89, pourStyle: "laminar" },
    ];
    const res = await owner.agent.post(base).send({ ...recipe, steps });
    expect(res.status).toBe(201);
    const shape = (s: Record<string, unknown>) => [s.kettleSetC, s.pourStyle, s.pourRateGs, s.noteBefore, s.noteAfter];
    expect(res.body.recipe.steps.map(shape)).toEqual([
      [86, null, null, null, null],
      [null, "spiral", 4, "Close switch", null],
      [92, null, null, "Open switch", "Close switch"],
      [null, "laminar", null, null, null],
    ]);
    const id = res.body.recipe.id;
    expect((await owner.agent.get(base)).body.recipes.find((r: { id: string }) => r.id === id).steps[2]).toMatchObject({ kettleSetC: 92, noteAfter: "Close switch" });
    // No kettle on an espresso recipe.
    const gaggia = (await owner.agent.post(`/api/workspaces/${ws.id}/brewers`).send({ name: "Gaggia", kind: "espresso" })).body.brewer.id;
    const shot = { name: "Shot", brewerId: gaggia, targetDoseGrams: 18, expectedYieldGrams: 36 };
    const bad = await owner.agent.post(base).send({ ...shot, steps: [{ stepType: "pressure", durationSec: 25, pressureBar: 9, kettleSetC: 93 }] });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/kettleSetC/);
  });

  it("STEP-TEMPS-14: refuses a pour temp on a step type that doesn't pour, and takes a kettle setting there", async () => {
    const { owner, ws, base, recipe } = await setup();
    const id = (await owner.agent.post(base).send(recipe)).body.recipe.id;
    const gaggia = (await owner.agent.post(`/api/workspaces/${ws.id}/brewers`).send({ name: "Gaggia", kind: "espresso" })).body.brewer.id;
    const shot = { name: "Shot", brewerId: gaggia, targetDoseGrams: 18, expectedYieldGrams: 36 };
    const shotId = (await owner.agent.post(base).send(shot)).body.recipe.id;
    for (const [stepType, body, to] of [
      ...["prep", "swirl", "stir", "wait", "press"].map((t) => [t, recipe, id] as const),
      ...["prep", "soak"].map((t) => [t, shot, shotId] as const),
    ]) {
      const steps = [{ stepType, label: "x", durationSec: 10, targetTempC: 90 }];
      for (const res of [await owner.agent.post(base).send({ ...body, steps }), await owner.agent.patch(`${base}/${to}`).send({ steps })]) {
        expect(res.status, stepType).toBe(400);
        expect(res.body.error).toMatch(new RegExp(`targetTempC.*isn't allowed for a ${stepType} step`));
      }
    }
    const temps = (res: { body: { recipe: { steps: Array<{ targetTempC: number | null; kettleSetC: number | null }> } } }) => res.body.recipe.steps.map((s) => [s.targetTempC, s.kettleSetC]);
    const filter = await owner.agent.patch(`${base}/${id}`).send({
      steps: [
        { stepType: "prep", label: "Heat", kettleSetC: 90 },
        { ...bloom, targetTempC: 85 },
        { stepType: "wait", durationSec: 20, kettleSetC: 92, targetTempC: null },
        { stepType: "pour", durationSec: 30, targetWaterGrams: 250, targetTempC: 93 },
        { stepType: "other", durationSec: 5, targetTempC: 94 },
      ],
    });
    expect(temps(filter)).toEqual([[null, 90], [85, null], [null, 92], [93, null], [94, null]]);
    const espresso = await owner.agent.patch(`${base}/${shotId}`).send({
      steps: [
        { stepType: "preinfusion", durationSec: 5, targetTempC: 90 },
        { stepType: "pressure", durationSec: 5, pressureBar: 9, targetTempC: 91 },
        { stepType: "flow", durationSec: 5, flowRate: 2, targetTempC: 92 },
        { stepType: "other", durationSec: 5, targetTempC: 93 },
      ],
    });
    expect(temps(espresso)).toEqual([[90, null], [91, null], [92, null], [93, null]]);
  });

  it("STEP-TEMPS-15: migration 0154 moves a pour temp off steps that don't pour", async () => {
    const { owner, ws, base, recipe } = await setup();
    const gaggia = (await owner.agent.post(`/api/workspaces/${ws.id}/brewers`).send({ name: "Gaggia", kind: "espresso" })).body.brewer.id;
    const filterId = (await owner.agent.post(base).send(recipe)).body.recipe.id as string;
    const shotId = (await owner.agent.post(base).send({ name: "Shot", brewerId: gaggia, targetDoseGrams: 18, expectedYieldGrams: 36 })).body.recipe.id as string;
    const insert = (recipeId: string, steps: Array<[(typeof recipeSteps.$inferInsert)["stepType"], number | null, number | null]>) =>
      db.insert(recipeSteps).values(steps.map(([stepType, targetTempC, kettleSetC], i) => ({ id: crypto.randomUUID(), recipeId, stepOrder: i + 1, stepType, durationSec: 10, targetTempC, kettleSetC })));
    await insert(filterId, [["prep", 88, null], ["bloom", 85, null], ["swirl", 90, 92], ["stir", 89, null], ["wait", 90, null], ["wait", null, 91], ["press", 87.5, null], ["pour", 93, null], ["other", 94, null]]);
    await insert(shotId, [["prep", 95, null], ["preinfusion", 90, null], ["soak", 91, null], ["pressure", 93, null]]);
    const temps = async (id: string) => (await db.select().from(recipeSteps).where(eq(recipeSteps.recipeId, id)).orderBy(asc(recipeSteps.stepOrder))).map((s) => [s.stepType, s.targetTempC, s.kettleSetC]);
    const migration = readFileSync(new URL("../drizzle/0154_pour_temp_steps.sql", import.meta.url), "utf8");
    for (let run = 0; run < 2; run++) {
      for (const statement of migration.split("--> statement-breakpoint")) await db.execute(sql.raw(statement));
      expect(await temps(filterId)).toEqual([
        ["prep", null, 88], ["bloom", 85, null], ["swirl", null, 92], ["stir", null, 89], ["wait", null, 90], ["wait", null, 91], ["press", null, 87.5], ["pour", 93, null], ["other", 94, null],
      ]);
      expect(await temps(shotId)).toEqual([["prep", null, null], ["preinfusion", 90, null], ["soak", null, null], ["pressure", 93, null]]);
    }
  });

  it("STEP-TEMPS-12: migration 0155 turns the temps of a recipe that followed into offsets", async () => {
    const { owner, base, recipe } = await setup();
    const make = async (targetTempC: number | null) => (await owner.agent.post(base).send({ ...recipe, targetTempC })).body.recipe.id as string;
    const ids = { on: await make(94), off: await make(94), noTarget: await make(null) };
    const insert = (recipeId: string) =>
      db.insert(recipeSteps).values(
        ([["bloom", 85, null], ["wait", null, 90], ["pour", 93, 94], ["stir", null, null]] as const).map(([stepType, targetTempC, kettleSetC], i) => ({
          id: crypto.randomUUID(), recipeId, stepOrder: i + 1, stepType, durationSec: 10, targetTempC, kettleSetC,
        })),
      );
    for (const id of Object.values(ids)) await insert(id);
    const temps = async (id: string) =>
      (await db.select().from(recipeSteps).where(eq(recipeSteps.recipeId, id)).orderBy(asc(recipeSteps.stepOrder))).map((s) => [s.targetTempC, s.tempOffsetC, s.kettleSetC, s.kettleOffsetC]);
    // The columns are already as 0155 leaves them: run what's between adding and dropping, on the old one put back.
    const migration = readFileSync(new URL("../drizzle/0155_step_temp_offsets.sql", import.meta.url), "utf8").split("--> statement-breakpoint").map((x) => x.trim());
    expect(migration.map((x) => /(ALTER TABLE|UPDATE) /.exec(x)?.[1])).toEqual(["ALTER TABLE", "ALTER TABLE", "UPDATE", "UPDATE", "UPDATE", "ALTER TABLE"]);
    await db.execute(sql.raw("ALTER TABLE `recipes` ADD `step_temps_follow_brew` boolean DEFAULT false NOT NULL"));
    try {
      await db.execute(sql`UPDATE recipes SET step_temps_follow_brew = true WHERE id IN (${ids.on}, ${ids.noTarget})`);
      for (const statement of migration.filter((x) => x.includes("UPDATE "))) await db.execute(sql.raw(statement));
    } finally {
      await db.execute(sql.raw(migration.at(-1)!));
    }
    const asWritten = [[85, null, null, null], [null, null, 90, null], [93, null, 94, null], [null, null, null, null]];
    expect(await temps(ids.on)).toEqual([[null, -9, null, null], [null, null, null, -4], [null, -1, null, 0], [null, null, null, null]]);
    expect(await temps(ids.off)).toEqual(asWritten);
    expect(await temps(ids.noTarget)).toEqual(asWritten);
  });

  it.each([
    ["a pour style on a wait", [{ stepType: "wait", durationSec: 20, pourStyle: "laminar" }], /pourStyle/],
    ["a pour rate on a stir", [{ stepType: "stir", durationSec: 5, pourRateGs: 3 }], /pourRateGs/],
    ["an unknown pour style", [{ ...bloom, pourStyle: "waterfall" }], /pourStyle/],
  ])("rejects %s", async (_label, steps, error) => {
    const { owner, base, recipe } = await setup();
    const res = await owner.agent.post(base).send({ ...recipe, steps });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(error);
  });

  it("pour-to is compared across water steps only (non-water steps in between are fine)", async () => {
    const { owner, base, recipe } = await setup();
    const steps = [bloom, { stepType: "stir", durationSec: 5 }, { stepType: "pour", durationSec: 25, targetWaterGrams: 45 }];
    expect((await owner.agent.post(base).send({ ...recipe, steps })).status).toBe(201);
  });

  it("prep steps come first: a label and an optional countdown, on any method (docs/api/recipes.md §5)", async () => {
    const { owner, ws, base, recipe } = await setup();
    const prep = [
      { stepType: "prep", label: "Rinse the filter" }, // no time: a checklist item
      { stepType: "prep", label: "Preheat", durationSec: 120 },
    ];
    const res = await owner.agent.post(base).send({ ...recipe, steps: [...prep, bloom, { stepType: "wait", durationSec: null }] });
    expect(res.status).toBe(201);
    const shape = (s: Record<string, unknown>) => [s.stepOrder, s.stepType, s.label, s.durationSec, s.advance];
    expect(res.body.recipe.steps.map(shape)).toEqual([
      [1, "prep", "Rinse the filter", null, "auto"],
      [2, "prep", "Preheat", 120, "auto"],
      [3, "bloom", null, 10, "auto"],
      [4, "wait", null, null, "auto"],
    ]);
    // Only prep steps is fine too (the timer is then a stopwatch).
    expect((await owner.agent.post(base).send({ ...recipe, name: "Prep only", steps: prep })).status).toBe(201);
    const gaggia = (await owner.agent.post(`/api/workspaces/${ws.id}/brewers`).send({ name: "Gaggia", kind: "espresso" })).body.brewer.id;
    const shot = { name: "Shot", brewerId: gaggia, targetDoseGrams: 18, expectedYieldGrams: 36 };
    expect((await owner.agent.post(base).send({ ...shot, steps: [{ stepType: "prep", label: "Warm the cup" }, { stepType: "pressure", durationSec: 25, pressureBar: 9 }] })).status).toBe(201);
  });

  it.each([
    ["after a brew step", [bloom, { stepType: "prep", label: "Rinse" }], /prep steps go before/],
    ["without a label", [{ stepType: "prep", durationSec: 30 }], /label/],
    ["with a temperature", [{ stepType: "prep", label: "Preheat", targetTempC: 95 }], /targetTempC/],
    ["with water", [{ stepType: "prep", label: "Preheat", targetWaterGrams: 100 }], /targetWaterGrams/],
    ["with pressure", [{ stepType: "prep", label: "Flush", pressureBar: 9 }], /pressureBar/],
    ["moving on by tap", [{ stepType: "prep", label: "Rinse", advance: "tap" }], /advance/],
  ])("rejects a prep step %s", async (_label, steps, error) => {
    const { owner, base, recipe } = await setup();
    const res = await owner.agent.post(base).send({ ...recipe, steps });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(error);
  });
});

describe("brew logs: water vs measured yield", () => {
  it("water is required; measured yield optional and nullable", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    expect((await owner.agent.post(base).send({ beanId: bean, actualDoseGrams: 15, actualTimeSec: 150 })).body.error).toMatch(/actualWaterGrams/);
    const id = await newBrewLog(owner, ws.id, bean, { actualYieldGrams: 225 });
    const log = (await owner.agent.get(`${base}/${id}`)).body.brewLog;
    expect(log).toMatchObject({ actualWaterGrams: 250, actualYieldGrams: 225 });
    expect((await owner.agent.patch(`${base}/${id}`).send({ actualYieldGrams: null })).body.brewLog.actualYieldGrams).toBeNull();
  });

  it("brew logs carry the recipe's expected yield for comparison", async () => {
    const { owner, ws, base: recipesBase, recipe } = await setup();
    const bean = await newBean(owner, ws.id);
    const pourOver = await styleId(owner, ws.id, "filter", "pour_over");
    const r = (await owner.agent.post(recipesBase).send({ ...recipe, styleId: pourOver, expectedYieldGrams: 220 })).body.recipe.id;
    const id = await newBrewLog(owner, ws.id, bean, { recipeId: r, actualYieldGrams: 226 });
    const log = (await owner.agent.get(`/api/workspaces/${ws.id}/brew-logs/${id}`)).body.brewLog;
    expect(log.recipe).toEqual({ id: r, name: "House V60", expectedYieldGrams: 220, style: { id: pourOver, name: "Pour over", brewsLike: "pour_over" }, methodKind: "filter" });
    expect(log.actualYieldGrams).toBe(226);
  });

  it("TDS is optional: > 0, at most 30, two decimals; PATCH clears it (docs/api/brew-logs.md §6)", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    const id = await newBrewLog(owner, ws.id, bean, { actualYieldGrams: 220, tdsPercent: 1.38 });
    expect((await owner.agent.get(`${base}/${id}`)).body.brewLog.tdsPercent).toBe(1.38);
    expect((await owner.agent.get(base)).body.brewLogs[0].tdsPercent).toBe(1.38);
    expect((await owner.agent.patch(`${base}/${id}`).send({ tdsPercent: 9.75 })).body.brewLog.tdsPercent).toBe(9.75);
    expect((await owner.agent.patch(`${base}/${id}`).send({ tdsPercent: null })).body.brewLog.tdsPercent).toBeNull();
    for (const tdsPercent of [0, -1, 30.01, 1.385, "1.38"]) {
      const res = await owner.agent.post(base).send({ beanId: bean, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150, tdsPercent });
      expect(res.status, String(tdsPercent)).toBe(400);
    }
  });

  it("bean weight in and ground coffee out are optional; out can't be more than in (docs/api/brew-logs.md §6)", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const base = `/api/workspaces/${ws.id}/brew-logs`;
    const id = await newBrewLog(owner, ws.id, bean, { beanWeightInGrams: 18.2, groundWeightOutGrams: 17.95 });
    expect((await owner.agent.get(`${base}/${id}`)).body.brewLog).toMatchObject({ beanWeightInGrams: 18.2, groundWeightOutGrams: 17.95, actualDoseGrams: 15 });
    expect((await owner.agent.get(base)).body.brewLogs[0]).toMatchObject({ beanWeightInGrams: 18.2 });
    await newBrewLog(owner, ws.id, bean, { beanWeightInGrams: 18 }); // one alone is fine (newBrewLog expects 201)
    await newBrewLog(owner, ws.id, bean, { groundWeightOutGrams: 18 });

    const post = (fields: Record<string, unknown>) =>
      owner.agent.post(base).send({ beanId: bean, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150, ...fields });
    expect((await post({ beanWeightInGrams: 18, groundWeightOutGrams: 18.1 })).status).toBe(400);
    for (const beanWeightInGrams of [0, -1, 1000, 18.005, "18"]) {
      expect((await post({ beanWeightInGrams })).status, String(beanWeightInGrams)).toBe(400);
    }

    // PATCH checks the pair after the change.
    expect((await owner.agent.patch(`${base}/${id}`).send({ beanWeightInGrams: 17.9 })).status).toBe(400);
    expect((await owner.agent.patch(`${base}/${id}`).send({ groundWeightOutGrams: 18 })).body.brewLog).toMatchObject({ beanWeightInGrams: 18.2, groundWeightOutGrams: 18 });
    expect((await owner.agent.patch(`${base}/${id}`).send({ beanWeightInGrams: null })).body.brewLog).toMatchObject({ beanWeightInGrams: null, groundWeightOutGrams: 18 });
  });
});

describe("cold styles (docs/api/recipes.md §5)", () => {
  it("steep window in hours (a pair), fridge or room, and the serving dilution", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const base = `/api/workspaces/${ws.id}/recipes`;
    const brewer = await newBrewer(owner, ws.id, "V60");
    const cold = await styleId(owner, ws.id, "filter", "cold_brew");
    const recipe = { name: "Fridge cold brew", brewerId: brewer, targetDoseGrams: 100, targetWaterGrams: 800, styleId: cold };
    const made = await owner.agent.post(base).send({ ...recipe, steepMinHours: 12, steepMaxHours: 18, steepTemp: "fridge", dilutionRatio: 1, dilutionWith: "water" });
    expect(made.status).toBe(201);
    expect(made.body.recipe).toMatchObject({ steepMinHours: 12, steepMaxHours: 18, steepTemp: "fridge", dilutionRatio: 1, dilutionWith: "water" });
    const url = `${base}/${made.body.recipe.id}`;
    expect((await owner.agent.patch(url).send({ steepMaxHours: 20 })).status).toBe(400); // one end alone
    expect((await owner.agent.patch(url).send({ steepMinHours: 10, steepMaxHours: 16.5 })).body.recipe).toMatchObject({ steepMinHours: 10, steepMaxHours: 16.5 });
    expect((await owner.agent.patch(url).send({ steepMinHours: null })).body.recipe).toMatchObject({ steepMinHours: null, steepMaxHours: null });
    for (const bad of [
      { steepMinHours: 18, steepMaxHours: 12 },
      { steepMinHours: 0.2, steepMaxHours: 12 },
      { steepMinHours: 12, steepMaxHours: 80 },
      { steepTemp: "freezer" },
      { dilutionRatio: 0 },
      { dilutionRatio: 1.25 },
      { dilutionWith: "juice" },
    ]) {
      expect((await owner.agent.post(base).send({ ...recipe, name: "x", ...bad })).status, JSON.stringify(bad)).toBe(400);
    }
    // A new workspace has the new built-ins.
    expect((await owner.agent.get(`/api/workspaces/${ws.id}/recipe-styles`)).body.styles.map((s: { builtin: string | null }) => s.builtin)).toEqual(
      expect.arrayContaining(["rapid_cold", "kyoto_drip"]),
    );
  });
});

describe("flash chilled: brewed onto ice (docs/api/recipes.md §5, brew-logs.md §6)", () => {
  it("recipes and brews keep their ice, optional and nullable; not for espresso", async () => {
    const { owner, ws, base, recipe } = await setup();
    const bean = await newBean(owner, ws.id);
    const logs = `/api/workspaces/${ws.id}/brew-logs`;
    const iced = await owner.agent.post(base).send({ ...recipe, targetWaterGrams: 150, targetIceGrams: 100, expectedYieldGrams: 225 });
    expect(iced.body.recipe).toMatchObject({ targetWaterGrams: 150, targetIceGrams: 100, expectedYieldGrams: 225 });
    expect((await owner.agent.post(base).send(recipe)).body.recipe.targetIceGrams).toBeNull();
    expect((await owner.agent.patch(`${base}/${iced.body.recipe.id}`).send({ targetIceGrams: null })).body.recipe.targetIceGrams).toBeNull();
    expect((await owner.agent.post(base).send({ ...recipe, targetIceGrams: 0 })).status).toBe(400);

    const id = await newBrewLog(owner, ws.id, bean, { recipeId: iced.body.recipe.id, actualWaterGrams: 150, actualIceGrams: 100, actualYieldGrams: 228 });
    expect((await owner.agent.get(`${logs}/${id}`)).body.brewLog).toMatchObject({ actualWaterGrams: 150, actualIceGrams: 100, actualYieldGrams: 228 });
    expect((await owner.agent.patch(`${logs}/${id}`).send({ actualIceGrams: null })).body.brewLog.actualIceGrams).toBeNull();

    const gaggia = (await owner.agent.post(`/api/workspaces/${ws.id}/brewers`).send({ name: "Gaggia", kind: "espresso" })).body.brewer.id;
    const shot = { name: "Shot", brewerId: gaggia, targetDoseGrams: 18, expectedYieldGrams: 36 };
    expect((await owner.agent.post(base).send({ ...shot, targetIceGrams: 50 })).body.error).toMatch(/targetIceGrams/);
    // Moving an iced recipe to an espresso brewer needs its ice cleared too.
    const moved = await owner.agent.patch(`${base}/${iced.body.recipe.id}`).send({ targetIceGrams: 100 });
    expect(moved.status).toBe(200);
    expect((await owner.agent.patch(`${base}/${iced.body.recipe.id}`).send({ brewerId: gaggia, targetWaterGrams: null, expectedYieldGrams: 36 })).body.error).toMatch(/targetIceGrams/);
    const shotId = (await owner.agent.post(base).send(shot)).body.recipe.id;
    const espressoLog = { beanId: bean, recipeId: shotId, actualDoseGrams: 18, actualWaterGrams: null, actualYieldGrams: 36, actualTimeSec: 28 };
    expect((await owner.agent.post(logs).send({ ...espressoLog, actualIceGrams: 50 })).body.error).toMatch(/actualIceGrams/);
  });

  it("a brew made onto ice takes no TDS reading, checked after a PATCH", async () => {
    const { owner, ws } = await setup();
    const bean = await newBean(owner, ws.id);
    const logs = `/api/workspaces/${ws.id}/brew-logs`;
    const res = await owner.agent.post(logs).send({ beanId: bean, actualDoseGrams: 15, actualWaterGrams: 150, actualIceGrams: 100, actualTimeSec: 150, tdsPercent: 1.3 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/tdsPercent/);

    const iced = await newBrewLog(owner, ws.id, bean, { actualWaterGrams: 150, actualIceGrams: 100 });
    expect((await owner.agent.patch(`${logs}/${iced}`).send({ tdsPercent: 1.3 })).status).toBe(400);
    const measured = await newBrewLog(owner, ws.id, bean, { actualYieldGrams: 220, tdsPercent: 1.38 });
    expect((await owner.agent.patch(`${logs}/${measured}`).send({ actualIceGrams: 100 })).status).toBe(400);
    // Both at once: ice in, TDS out.
    expect((await owner.agent.patch(`${logs}/${measured}`).send({ actualIceGrams: 100, tdsPercent: null })).body.brewLog).toMatchObject({ actualIceGrams: 100, tdsPercent: null });
  });
});

describe("step times with the batch (docs/api/recipes.md §5)", () => {
  it("STEP-TEMPS-1, 3: a step temp is fixed or an offset from the target", async () => {
    const { owner, ws, base, recipe } = await setup();
    const wait = { stepType: "wait", durationSec: 20 };
    const pour = { stepType: "pour", durationSec: 30, targetWaterGrams: 100 };
    const steps = [{ stepType: "prep", label: "Boil", kettleOffsetC: 1 }, { ...pour, tempOffsetC: -3.33, kettleOffsetC: 0 }, { ...wait, kettleSetC: 80 }];
    const post = (fields: object) => owner.agent.post(base).send({ ...recipe, targetTempC: 92, ...fields });
    const made = await post({ steps });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const temps = (body: { recipe: { steps: Array<Record<string, unknown>> } }) => body.recipe.steps.map((s) => [s.targetTempC, s.tempOffsetC, s.kettleSetC, s.kettleOffsetC]);
    expect(temps(made.body)).toEqual([[null, null, null, 1], [null, -3.33, null, 0], [null, null, 80, null]]);
    expect(made.body.recipe).not.toHaveProperty("stepTempsFollowBrew");

    const refused: Array<[string, object, RegExp]> = [
      ["a pour temp beside its offset", { steps: [{ ...pour, targetTempC: 90, tempOffsetC: -2 }] }, /steps\.0: tempOffsetC/],
      ["a kettle setting beside its offset", { steps: [{ ...wait, kettleSetC: 90, kettleOffsetC: 0 }] }, /steps\.0: kettleOffsetC/],
      ["an offset without a target", { targetTempC: null, steps }, /steps\.0: kettleOffsetC needs the recipe's targetTempC/],
      ["an offset on a step that doesn't pour", { steps: [{ ...wait, tempOffsetC: -2 }] }, /tempOffsetC/],
      ["more than 100 degrees", { steps: [{ ...pour, tempOffsetC: -100.5 }] }, /tempOffsetC/],
      ["three decimals", { steps: [{ ...pour, kettleOffsetC: 1.234 }] }, /kettleOffsetC/],
    ];
    for (const [name, fields, error] of refused) {
      const res = await post(fields);
      expect(res.status, name).toBe(400);
      expect(res.body.error, name).toMatch(error);
    }
    const gaggia = (await owner.agent.post(`/api/workspaces/${ws.id}/brewers`).send({ name: "Gaggia", kind: "espresso" })).body.brewer.id;
    const shot = { name: "Shot", brewerId: gaggia, targetDoseGrams: 18, expectedYieldGrams: 36, targetTempC: 93 };
    const pressure = { stepType: "pressure", durationSec: 25, pressureBar: 9 };
    expect((await owner.agent.post(base).send({ ...shot, steps: [{ ...pressure, tempOffsetC: -1 }] })).status).toBe(201);
    expect((await owner.agent.post(base).send({ ...shot, steps: [{ ...pressure, kettleOffsetC: -1 }] })).body.error).toMatch(/filter recipes/);
  });

  it("STEP-TEMPS-3: a PATCH can't leave saved offsets without a target, and refuses the old checkbox", async () => {
    const { owner, base, recipe } = await setup();
    const steps = [{ stepType: "wait", durationSec: 20, kettleOffsetC: -2 }];
    const id = (await owner.agent.post(base).send({ ...recipe, targetTempC: 92, steps })).body.recipe.id as string;
    const patch = (body: object) => owner.agent.patch(`${base}/${id}`).send(body);
    expect((await patch({ targetTempC: null })).body.error).toMatch(/kettleOffsetC needs the recipe's targetTempC/);
    expect((await patch({ targetTempC: 90 })).body.recipe.steps[0]).toMatchObject({ kettleSetC: null, kettleOffsetC: -2 });
    expect((await patch({ steps: [{ ...steps[0], kettleSetC: 90 }] })).status).toBe(400);
    expect((await patch({ targetTempC: null, steps: [{ stepType: "wait", durationSec: 20, kettleSetC: 90 }] })).status).toBe(200);
    expect((await patch({ steps })).status).toBe(400); // no target any more
    // An app still open on the old version.
    const old = await patch({ targetTempC: 90, stepTempsFollowBrew: true });
    expect(old.status).toBe(400);
    expect(old.body.error).toMatch(/stepTempsFollowBrew/);
    expect((await owner.agent.post(base).send({ ...recipe, stepTempsFollowBrew: true })).status).toBe(201);
  });

  it("scalesWithBatch: the type's default unless a step says, kept as sent (docs/api/recipes.md §5)", async () => {
    const { owner, base, recipe } = await setup();
    const omitted = [
      { stepType: "bloom", durationSec: 30, targetWaterGrams: 50 },
      { stepType: "pour", durationSec: 30, targetWaterGrams: 100 },
      { stepType: "swirl", durationSec: 5 },
      { stepType: "stir", durationSec: 5 },
      { stepType: "wait", durationSec: 5 },
      { stepType: "press", durationSec: 5 },
      { stepType: "other", durationSec: 5 },
    ];
    const made = await owner.agent.post(base).send({ ...recipe, steps: omitted });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.recipe.steps.map((s: { scalesWithBatch: boolean }) => s.scalesWithBatch)).toEqual([true, true, false, false, true, true, false]);
    const sent = await owner.agent.post(base).send({
      ...recipe,
      steps: [{ stepType: "pour", durationSec: 30, targetWaterGrams: 100, scalesWithBatch: false }, { stepType: "stir", durationSec: 5, scalesWithBatch: true }],
    });
    expect(sent.body.recipe.steps.map((s: { scalesWithBatch: boolean }) => s.scalesWithBatch)).toEqual([false, true]);
    expect((await owner.agent.post(base).send({ ...recipe, steps: [{ stepType: "stir", durationSec: 5, scalesWithBatch: "yes" }] })).status).toBe(400);
  });

  it("stepTimeScaling: optional, nullable, above 0 to 1, filter only", async () => {
    const { owner, ws, base, recipe } = await setup();
    const scaled = await owner.agent.post(base).send({ ...recipe, stepTimeScaling: 0.5 });
    expect(scaled.status).toBe(201);
    expect(scaled.body.recipe.stepTimeScaling).toBe(0.5);
    expect((await owner.agent.post(base).send(recipe)).body.recipe.stepTimeScaling).toBeNull();
    const id = scaled.body.recipe.id;
    expect((await owner.agent.patch(`${base}/${id}`).send({ stepTimeScaling: 1 })).body.recipe.stepTimeScaling).toBe(1);
    expect((await owner.agent.patch(`${base}/${id}`).send({ stepTimeScaling: null })).body.recipe.stepTimeScaling).toBeNull();
    for (const bad of [0, -0.5, 1.01, 0.555, "0.5"]) {
      expect((await owner.agent.post(base).send({ ...recipe, stepTimeScaling: bad })).status, JSON.stringify(bad)).toBe(400);
    }

    const gaggia = (await owner.agent.post(`/api/workspaces/${ws.id}/brewers`).send({ name: "Gaggia", kind: "espresso" })).body.brewer.id;
    const shot = { name: "Shot", brewerId: gaggia, targetDoseGrams: 18, expectedYieldGrams: 36 };
    expect((await owner.agent.post(base).send({ ...shot, stepTimeScaling: 0.5 })).body.error).toMatch(/stepTimeScaling/);
    // Moving a scaling recipe to an espresso brewer needs it cleared too.
    await owner.agent.patch(`${base}/${id}`).send({ stepTimeScaling: 0.5 });
    expect((await owner.agent.patch(`${base}/${id}`).send({ brewerId: gaggia, targetWaterGrams: null, expectedYieldGrams: 36 })).body.error).toMatch(/stepTimeScaling/);
    expect((await owner.agent.patch(`${base}/${id}`).send({ brewerId: gaggia, targetWaterGrams: null, expectedYieldGrams: 36, stepTimeScaling: null })).status).toBe(200);
  });
});

describe("recipe variants (docs/api/recipes.md §5)", () => {
  it("link to a parent at any depth, list their variants, and can't form loops", async () => {
    const { owner, base, recipe } = await setup();
    const post = async (name: string, parentRecipeId?: string) => (await owner.agent.post(base).send({ ...recipe, name, parentRecipeId })).body.recipe;
    const house = await post("House V60");
    const finer = await post("House V60, finer", house.id);
    const pours = await post("House V60, finer, 4 pours", finer.id);
    expect(finer.parent).toEqual({ id: house.id, name: "House V60" });

    const byId = async () => new Map(((await owner.agent.get(base)).body.recipes as Array<{ id: string }>).map((r) => [r.id, r]));
    expect((await byId()).get(house.id)).toMatchObject({ parent: null, variants: [{ id: finer.id, name: "House V60, finer" }] });
    expect((await byId()).get(finer.id)).toMatchObject({ variants: [{ id: pours.id, name: "House V60, finer, 4 pours" }] });

    const patchParent = (id: string, parentRecipeId: string | null) => owner.agent.patch(`${base}/${id}`).send({ parentRecipeId });
    expect((await patchParent(house.id, house.id)).body.error).toMatch(/variant of itself/);
    expect((await patchParent(house.id, pours.id)).body.error).toMatch(/its own variants/);
    expect((await patchParent(pours.id, house.id)).body.recipe.parent).toEqual({ id: house.id, name: "House V60" });
    expect((await patchParent(pours.id, null)).body.recipe.parent).toBeNull();

    const other = await newWorkspace(owner);
    const otherV60 = await newBrewer(owner, other.id, "V60");
    const elsewhere = (await owner.agent.post(`/api/workspaces/${other.id}/recipes`).send({ ...recipe, brewerId: otherV60 })).body.recipe.id as string;
    expect((await owner.agent.post(base).send({ ...recipe, parentRecipeId: elsewhere })).body.error).toMatch(/not a recipe in this workspace/);
    expect((await patchParent(pours.id, elsewhere)).body.error).toMatch(/not a recipe in this workspace/);
  });

  it("deleting a recipe moves its variants up to its parent; usage counts them", async () => {
    const { owner, base, recipe } = await setup();
    const post = async (name: string, parentRecipeId?: string) => (await owner.agent.post(base).send({ ...recipe, name, parentRecipeId })).body.recipe.id as string;
    const house = await post("House V60");
    const finer = await post("Finer", house);
    const pours = await post("4 pours", finer);
    const hotter = await post("Hotter", finer);

    expect((await owner.agent.get(`${base}/${finer}/usage`)).body).toEqual({ brewLogCount: 0, drinkCount: 0, variantCount: 2 });
    expect((await owner.agent.delete(`${base}/${finer}`)).status).toBe(204);
    const list = (await owner.agent.get(base)).body.recipes as Array<{ id: string; parent: { id: string } | null; variants: Array<{ id: string }> }>;
    expect(list.find((r) => r.id === pours)?.parent?.id).toBe(house);
    expect(list.find((r) => r.id === hotter)?.parent?.id).toBe(house);
    expect(list.find((r) => r.id === house)?.variants.map((v) => v.id).sort()).toEqual([pours, hotter].sort());

    expect((await owner.agent.delete(`${base}/${house}`)).status).toBe(204);
    const roots = (await owner.agent.get(base)).body.recipes as Array<{ parent: unknown }>;
    expect(roots.map((r) => r.parent)).toEqual([null, null]);
  });
});
