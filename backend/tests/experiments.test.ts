import { describe, expect, it } from "vitest";
import { BUILT_IN_TEMPLATES, optionsError, VARIABLE_FIELD } from "@barista/shared/experiments";
import { PLAIN_DIAL } from "@barista/shared/grindDial";
import { RESEARCH_FINDINGS } from "@barista/shared/research";
import { EMPTY_AI_PREFERENCES } from "@barista/shared/aiPreferences";
import { preferencesJobId } from "@barista/shared/jobs";
import { experiments, users } from "@barista/shared/schema";
import { eq } from "drizzle-orm";
import { db } from "../src/db.js";
import { preferencesQueue } from "../src/queue.js";
import { addMember, newBrewer, newBean, newBrewLog, newUser, newWorkspace, type TestUser } from "./helpers.js";

const temps = [
  { key: "a", label: "88 °C", tempC: 88 },
  { key: "b", label: "93 °C", tempC: 93 },
];

async function setup() {
  const owner = await newUser("owner");
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  const bean = await newBean(owner, ws.id);
  const v60 = await newBrewer(owner, ws.id, "V60");
  const recipe = (await owner.agent.post(`${base}/recipes`).send({ name: "Base", brewerId: v60, targetDoseGrams: 15, targetWaterGrams: 250 })).body.recipe.id as string;
  const start = (user: TestUser, body: Record<string, unknown>) =>
    user.agent.post(`${base}/experiments`).send({ templateKey: "temperature", beanId: bean, recipeId: recipe, mode: "sideBySide", options: temps, ...body });
  return { owner, ws, base, bean, v60, recipe, start };
}

describe("built-in templates (docs/api/experiments.md §6d)", () => {
  it("are valid, uniquely keyed, and cite research that exists", () => {
    expect(new Set(BUILT_IN_TEMPLATES.map((t) => t.key)).size).toBe(BUILT_IN_TEMPLATES.length);
    const findings = new Set(RESEARCH_FINDINGS.map((f) => f.key));
    for (const t of BUILT_IN_TEMPLATES) {
      expect(optionsError(t.variable, t.options, false), t.key).toBeNull();
      for (const key of t.researchKeys) expect(findings.has(key), `${t.key}: ${key}`).toBe(true);
    }
  });

  it("optionsError: count, keys, labels, and the variable's field only", () => {
    expect(optionsError("temperature", [temps[0]!], false)).toMatch(/2 to 4/);
    expect(optionsError("temperature", [temps[1]!, temps[0]!], false)).toMatch(/keys/);
    expect(optionsError("temperature", [temps[0]!, { ...temps[1]!, label: "88 °c" }], false)).toMatch(/labels/);
    expect(optionsError("temperature", [temps[0]!, { key: "b", label: "1:16", ratio: 16 }], false)).toMatch(/only tempC/);
    expect(optionsError("mixed", [{ key: "a", label: "A", ratio: 15 }, { key: "b", label: "B" }], false)).toMatch(/change something/);
    // Recipe options name their recipe only in a run.
    const recipes = [{ key: "a", label: "A" }, { key: "b", label: "B" }];
    expect(optionsError("recipe", recipes, false)).toBeNull();
    expect(optionsError("recipe", recipes, true)).toMatch(/needs recipeId/);
    expect(optionsError("recipe", [{ key: "a", label: "A", recipeId: "x" }, { key: "b", label: "B" }], false)).toMatch(/doesn't name/);
    expect(VARIABLE_FIELD.rest).toBe("restDays");
  });

  it("are listed with the workspace's own", async () => {
    const { owner, base } = await setup();
    const res = await owner.agent.get(`${base}/experiment-templates`);
    expect(res.status).toBe(200);
    expect(res.body.builtIn.map((t: { key: string }) => t.key)).toContain("temperature");
    expect(res.body.templates).toEqual([]);
  });
});

describe("custom templates", () => {
  it("are checked, unique by name, archived, and deleting one keeps its runs", async () => {
    const { owner, base, start } = await setup();
    const url = `${base}/experiment-templates`;
    expect((await owner.agent.post(url).send({ name: "Bad", variable: "ratio", options: temps })).body.error).toMatch(/only ratio/);
    const created = await owner.agent.post(url).send({ name: "Hot", variable: "temperature", options: temps, notes: " Same grind " });
    expect(created.status).toBe(201);
    expect(created.body.template).toMatchObject({ name: "Hot", variable: "temperature", options: temps, notes: "Same grind", archivedAt: null });
    expect((await owner.agent.post(url).send({ name: "hot", variable: "temperature", options: temps })).status).toBe(409);
    const id = created.body.template.id as string;
    expect((await owner.agent.patch(`${url}/${id}`).send({ variable: "ratio" })).status).toBe(400); // its options are temperatures
    expect((await owner.agent.patch(`${url}/${id}`).send({ archived: true })).body.template.archivedAt).not.toBeNull();

    const run = (await start(owner, { templateKey: undefined, templateId: id })).body.experiment;
    expect(run).toMatchObject({ name: "Hot", templateId: id, variable: "temperature" });
    expect((await owner.agent.get(`${url}/${id}/usage`)).body).toEqual({ experimentCount: 1 });
    expect((await owner.agent.delete(`${url}/${id}`)).status).toBe(204);
    const after = (await owner.agent.get(`${base}/experiments/${run.id}`)).body.experiment;
    expect(after).toMatchObject({ name: "Hot", templateId: null, options: temps });
  });
});

describe("experiments", () => {
  it("start from a template with the run's own options, brewer from the base recipe", async () => {
    const { owner, base, bean, v60, recipe, start } = await setup();
    const res = await start(owner, { blind: true });
    expect(res.status).toBe(201);
    expect(res.body.experiment).toMatchObject({
      name: "Water temperature",
      templateKey: "temperature",
      variable: "temperature",
      mode: "sideBySide",
      blind: true,
      status: "open",
      userId: owner.id,
      bean: { id: bean },
      brewer: { id: v60, name: "V60" },
      recipe: { id: recipe, name: "Base" },
      options: temps,
      brewCount: 0,
    });
    // Tweaked values are fine; the variable's field isn't optional.
    expect((await start(owner, { options: [{ key: "a", label: "90 °C", tempC: 90 }, { key: "b", label: "94 °C", tempC: 94 }] })).status).toBe(201);
    expect((await start(owner, { options: [{ key: "a", label: "A" }, temps[1]] })).body.error).toMatch(/needs tempC/);
    expect((await owner.agent.get(`${base}/experiments`)).body.experiments).toHaveLength(2);
  });

  it("refuses what doesn't fit: template, mode, blind, references", async () => {
    const { owner, recipe, start } = await setup();
    expect((await start(owner, { templateKey: "nope" })).body.error).toMatch(/templateKey/);
    expect((await start(owner, { templateId: "00000000-0000-4000-8000-000000000000" })).body.error).toMatch(/templateKey, templateId or variationOfId/);
    expect((await start(owner, { templateKey: "rest", options: [{ key: "a", label: "7", restDays: 7 }, { key: "b", label: "14", restDays: 14 }] })).body.error).toMatch(/spread only/);
    expect((await start(owner, { mode: "spread", blind: true })).body.error).toMatch(/blind/);
    const bloom = [{ key: "a", label: "30 s", recipeId: recipe }, { key: "b", label: "90 s" }];
    expect((await start(owner, { templateKey: "bloomLength", options: bloom })).body.error).toMatch(/needs recipeId/);

    const other = await newWorkspace(owner);
    const foreignBean = await newBean(owner, other.id);
    expect((await start(owner, { beanId: foreignBean })).body.error).toMatch(/beanId/);
    const foreignV60 = await newBrewer(owner, other.id, "V60");
    expect((await start(owner, { brewerId: foreignV60 })).body.error).toMatch(/brewerId/);
    const foreignRecipe = (await owner.agent.post(`/api/workspaces/${other.id}/recipes`).send({ name: "R", brewerId: foreignV60, targetDoseGrams: 15, targetWaterGrams: 250 })).body.recipe.id;
    expect((await start(owner, { templateKey: "bloomLength", options: [bloom[0], { key: "b", label: "90 s", recipeId: foreignRecipe }] })).body.error).toMatch(/recipeId/);
  });

  it("only mine, and only its person or the owner changes it", async () => {
    const { owner, ws, base, start } = await setup();
    const barista = await newUser("barista");
    const viewer = await newUser("viewer");
    await addMember(owner, ws.id, barista, "barista");
    await addMember(owner, ws.id, viewer, "viewer");
    const mine = (await start(barista, {})).body.experiment.id as string;
    const owners = (await start(owner, {})).body.experiment.id as string;
    expect((await start(viewer, {})).status).toBe(403);

    expect((await barista.agent.get(`${base}/experiments`)).body.experiments).toHaveLength(2);
    expect((await barista.agent.get(`${base}/experiments?mine=1`)).body.experiments.map((e: { id: string }) => e.id)).toEqual([mine]);
    expect((await barista.agent.patch(`${base}/experiments/${owners}`).send({ note: "x" })).status).toBe(403);
    expect((await barista.agent.delete(`${base}/experiments/${owners}`)).status).toBe(403);
    expect((await owner.agent.patch(`${base}/experiments/${mine}`).send({ note: "Owner's note" })).status).toBe(200);
  });

  it("conclude with a preferred option, abandon, reopen", async () => {
    const { owner, base, start } = await setup();
    const id = (await start(owner, {})).body.experiment.id as string;
    const url = `${base}/experiments/${id}`;
    expect((await owner.agent.patch(url).send({ status: "concluded", preferredOption: "c" })).body.error).toMatch(/preferredOption/);
    const done = (await owner.agent.patch(url).send({ status: "concluded", preferredOption: "b", note: " Hotter was sweeter " })).body.experiment;
    expect(done).toMatchObject({ status: "concluded", preferredOption: "b", note: "Hotter was sweeter" });
    expect(done.concludedAt).not.toBeNull();
    expect((await owner.agent.patch(url).send({ status: "abandoned" })).body.experiment).toMatchObject({ status: "abandoned", concludedAt: null });
    expect((await owner.agent.patch(url).send({ status: "open" })).body.experiment.status).toBe("open");
    expect((await owner.agent.get(`${base}/experiments?status=open`)).body.experiments).toHaveLength(1);
  });
});

describe("brews in an experiment (docs/api/brew-logs.md §6)", () => {
  it("name its experiment and option, with taste attributes; deleting it keeps the brews", async () => {
    const { owner, ws, base, bean, start } = await setup();
    const id = (await start(owner, {})).body.experiment.id as string;
    const logs = `${base}/brew-logs`;
    const brew = { beanId: bean, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 };
    expect((await owner.agent.post(logs).send({ ...brew, experimentId: id })).body.error).toMatch(/together/);
    expect((await owner.agent.post(logs).send({ ...brew, experimentId: id, experimentOption: null })).body.error).toMatch(/both/);
    expect((await owner.agent.post(logs).send({ ...brew, experimentId: id, experimentOption: "c" })).body.error).toMatch(/experimentOption/);
    expect((await owner.agent.post(logs).send({ ...brew, sweetness: 6 })).status).toBe(400);
    expect((await owner.agent.post(logs).send({ ...brew, sweetness: 2.5 })).status).toBe(400);

    const a = await newBrewLog(owner, ws.id, bean, { experimentId: id, experimentOption: "a", experimentCountsAsBrew: true, actualTempC: 88, rating: 3, sweetness: 2, acidity: 4, body: 3, bitterness: 2, clarity: 4 });
    await newBrewLog(owner, ws.id, bean, { experimentId: id, experimentOption: "b", actualTempC: 93, rating: 4 });
    const one = (await owner.agent.get(`${logs}/${a}`)).body.brewLog;
    expect(one).toMatchObject({ experimentId: id, experimentOption: "a", experimentCountsAsBrew: true, sweetness: 2, acidity: 4, body: 3, bitterness: 2, clarity: 4 });

    const detail = (await owner.agent.get(`${base}/experiments/${id}`)).body;
    expect(detail.experiment.brewCount).toBe(2);
    expect(detail.brews.map((b: { experimentOption: string }) => b.experimentOption).sort()).toEqual(["a", "b"]);
    expect(detail.brews.find((b: { id: string }) => b.id === a)).toMatchObject({ rating: 3, sweetness: 2, actualTempC: 88, experimentCountsAsBrew: true });
    expect(detail.brews.find((b: { id: string }) => b.id !== a).experimentCountsAsBrew).toBe(false); // kept apart by default

    // Moving a brew out of it, then deleting the experiment.
    expect((await owner.agent.patch(`${logs}/${a}`).send({ experimentId: null, experimentOption: null })).body.brewLog).toMatchObject({ experimentId: null, experimentOption: null });
    expect((await owner.agent.get(`${base}/experiments/${id}/usage`)).body).toEqual({ brewLogCount: 1 });
    expect((await owner.agent.delete(`${base}/experiments/${id}`)).status).toBe(204);
    // Its cup stays an experiment cup (the option kept); the one moved out doesn't.
    const all = (await owner.agent.get(logs)).body.brewLogs as Array<{ id: string; experimentId: string | null; experimentOption: string | null }>;
    expect(all.map((l) => [l.id === a, l.experimentId, l.experimentOption]).sort()).toEqual([[false, null, "b"], [true, null, null]]);
  });

  it("only the experiment's own person brews into it", async () => {
    const { owner, ws, bean, start } = await setup();
    const barista = await newUser("barista");
    await addMember(owner, ws.id, barista, "barista");
    const id = (await start(owner, {})).body.experiment.id as string;
    const res = await barista.agent.post(`/api/workspaces/${ws.id}/brew-logs`).send({ beanId: bean, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150, experimentId: id, experimentOption: "a" });
    expect(res.body.error).toMatch(/someone else's/);
  });
});

describe("experiment cups kept apart from brews (docs/api/experiments.md §6d)", () => {
  it("Insights rows and the grinder's last setting count only brews; stats list the rest as experiment cups", async () => {
    const { owner, ws, base, bean, recipe, start } = await setup();
    const id = (await start(owner, { mode: "spread" })).body.experiment.id as string;
    const c40 = (await owner.agent.post(`${base}/grinders`).send({ name: "C40" })).body.grinder.id as string;
    const at = (d: string) => `2026-10-${d}T08:00:00Z`;
    const plain = await newBrewLog(owner, ws.id, bean, { recipeId: recipe, grinderId: c40, actualGrindSetting: 20, timestamp: at("10") });
    const apart = await newBrewLog(owner, ws.id, bean, { recipeId: recipe, grinderId: c40, actualGrindSetting: 18, timestamp: at("11"), experimentId: id, experimentOption: "a" });
    const counted = await newBrewLog(owner, ws.id, bean, { recipeId: recipe, timestamp: at("12"), experimentId: id, experimentOption: "b", experimentCountsAsBrew: true });

    const stats = (await owner.agent.get(`${base}/stats?from=2026-10-01`)).body;
    expect(stats.brews.map((b: { id: string }) => b.id)).toEqual([plain, counted]);
    expect(stats.brews.find((b: { id: string }) => b.id === counted).experimentId).toBe(id);
    expect(stats.brews.find((b: { id: string }) => b.id === plain).experimentId).toBeNull();
    expect(stats.experimentCups).toEqual([{ id: apart, timestamp: "2026-10-11T08:00:00.000Z", utcOffsetMinutes: 0, userId: owner.id, experimentId: id }]);
    expect((await owner.agent.get(`${base}/stats?from=2026-10-12`)).body.experimentCups).toEqual([]); // dates apply to them too

    // The experiment's finer grind isn't where the next brew starts.
    expect((await owner.agent.get(`${base}/grinders/${c40}/last-setting?recipeId=${recipe}`)).body.lastSetting.grindSetting).toBe(20);

    // Deleted, its cups stay apart: the ticked one still counts, the other doesn't.
    expect((await owner.agent.delete(`${base}/experiments/${id}`)).status).toBe(204);
    const after = (await owner.agent.get(`${base}/stats?from=2026-10-01`)).body;
    expect(after.brews.map((b: { id: string; experimentId: string | null; experimentOption: string | null }) => [b.id, b.experimentId, b.experimentOption])).toEqual([[plain, null, null], [counted, null, "b"]]);
    expect(after.experimentCups).toEqual([{ id: apart, timestamp: "2026-10-11T08:00:00.000Z", utcOffsetMinutes: 0, userId: owner.id, experimentId: null }]);
    expect((await owner.agent.get(`${base}/grinders/${c40}/last-setting?recipeId=${recipe}`)).body.lastSetting.grindSetting).toBe(20);

    // Its leftover cup can still be ticked to count (the Journal entry).
    expect((await owner.agent.patch(`${base}/brew-logs/${apart}`).send({ experimentCountsAsBrew: true })).body.brewLog).toMatchObject({ experimentId: null, experimentOption: "a", experimentCountsAsBrew: true });
    expect((await owner.agent.get(`${base}/stats?from=2026-10-01`)).body.experimentCups).toEqual([]);
  });
});

describe("baseline, grinder and variations (docs/api/experiments.md §6d)", () => {
  it("records the baseline, needs a grinder and base grind to step the grind, and varies a run", async () => {
    const { owner, ws, base, recipe, start } = await setup();
    const c40 = (await owner.agent.post(`${base}/grinders`).send({ name: "C40" })).body.grinder.id as string;
    const water = (await owner.agent.post(`${base}/water-profiles`).send({ name: "Lake" })).body.waterProfile.id as string;

    // The varied field isn't kept as a baseline; the others are.
    const temp = (await start(owner, { grinderId: c40, baseline: { tempC: 99, ratio: 16, doseGrams: 15, grindSetting: 20, waterProfileId: water } })).body.experiment;
    expect(temp.grinder).toEqual({ id: c40, name: "C40", ...PLAIN_DIAL });
    expect(temp.baseline).toEqual({ tempC: null, ratio: 16, doseGrams: 15, grindSetting: 20, waterProfile: { id: water, name: "Lake" } });
    expect(temp.bean.roastDate === null || typeof temp.bean.roastDate === "string").toBe(true);

    const grind = { templateKey: "grind", options: [{ key: "a", label: "Finer", grindSteps: -1 }, { key: "b", label: "Base", grindSteps: 0 }] };
    expect((await start(owner, { ...grind, baseline: { grindSetting: 20 } })).body.error).toMatch(/grinderId and baseline.grindSetting/);
    expect((await start(owner, { ...grind, grinderId: c40 })).body.error).toMatch(/grinderId and baseline.grindSetting/);
    const other = await newWorkspace(owner);
    const elsewhere = (await owner.agent.post(`/api/workspaces/${other.id}/grinders`).send({ name: "Ode" })).body.grinder.id as string;
    expect((await start(owner, { ...grind, grinderId: elsewhere, baseline: { grindSetting: 20 } })).body.error).toMatch(/grinderId: not a grinder/);
    const run = (await start(owner, { ...grind, grinderId: c40, baseline: { tempC: 93, grindSetting: 20 } })).body.experiment;
    expect(run.baseline).toMatchObject({ tempC: 93, grindSetting: 20 });

    // A variation: the run's template and variable, its own baseline.
    const both = { variationOfId: run.id, templateKey: "grind" };
    expect((await start(owner, both)).body.error).toMatch(/send one of/);
    const { templateKey: _k, ...noTemplate } = grind;
    const vary = (body: Record<string, unknown>) => owner.agent.post(`${base}/experiments`).send({ beanId: run.bean.id, recipeId: recipe, mode: "sideBySide", ...noTemplate, ...body });
    expect((await vary({ variationOfId: "00000000-0000-4000-8000-000000000000", grinderId: c40, baseline: { grindSetting: 20 } })).body.error).toMatch(/variationOfId/);
    const variation = (await vary({ variationOfId: run.id, grinderId: c40, baseline: { tempC: 90, grindSetting: 20 } })).body.experiment;
    expect(variation).toMatchObject({ templateKey: "grind", variable: "grind", name: "Grind, variation", variationOf: { id: run.id, name: "Grind" } });
    expect(variation.baseline.tempC).toBe(90);

    // Deleting the run it varies clears the link.
    expect((await owner.agent.delete(`${base}/experiments/${run.id}`)).status).toBe(204);
    expect((await owner.agent.get(`/api/workspaces/${ws.id}/experiments/${variation.id}`)).body.experiment.variationOf).toBeNull();
  });

  it("GRIND-DIAL-6, 17: the base grind is whole clicks from 0 to 9999 on a dial with turns; the run and its cups come with the dial", async () => {
    const { owner, ws, base, bean, start } = await setup();
    const c40 = (await owner.agent.post(`${base}/grinders`).send({ name: "C40" })).body.grinder.id as string;
    const k6 = (await owner.agent.post(`${base}/grinders`).send({ name: "K6", dialStyle: "turns", clicksPerTurn: 60 })).body.grinder.id as string;
    const grind = (grinderId: string | null, grindSetting: number) =>
      start(owner, { templateKey: "grind", grinderId, baseline: { grindSetting }, options: [{ key: "a", label: "Finer", grindSteps: -1 }, { key: "b", label: "Base", grindSteps: 0 }] });
    for (const bad of [2.42, -1, 10000]) {
      const refused = await grind(k6, bad);
      expect(refused.status, String(bad)).toBe(400);
      expect(refused.body.error).toMatch(/^baseline\.grindSetting/);
    }
    for (const good of [0, 9999]) expect((await grind(k6, good)).status, String(good)).toBe(201);
    expect((await grind(c40, 2.42)).body.experiment.baseline.grindSetting).toBe(2.42);

    const run = (await grind(k6, 162)).body.experiment;
    const dial = { ...PLAIN_DIAL, dialStyle: "turns", clicksPerTurn: 60 };
    expect(run).toMatchObject({ baseline: { grindSetting: 162 }, grinder: { id: k6, name: "K6", ...dial } });
    // A cup carries its own grinder's dial, or null.
    await newBrewLog(owner, ws.id, bean, { experimentId: run.id, experimentOption: "a", grinderId: k6, actualGrindSetting: 161 });
    await newBrewLog(owner, ws.id, bean, { experimentId: run.id, experimentOption: "b" });
    const { brews } = (await owner.agent.get(`${base}/experiments/${run.id}`)).body;
    const cup = (key: string) => brews.find((b: { experimentOption: string }) => b.experimentOption === key);
    expect(cup("a")).toMatchObject({ actualGrindSetting: 161, grinderId: k6, grinder: { id: k6, name: "K6", ...dial } });
    expect(cup("b").grinder).toBeNull();
  });
});

describe("results across runs (docs/api/experiments.md §6d Results)", () => {
  it("tally finished runs per template by option value: wins, cups, means, split by roast; open runs and others' left out with mine=1", async () => {
    const { owner, ws, base, bean, start } = await setup();
    const dark = await newBean(owner, ws.id, { beanName: "Dark one", roastLevel: "dark" });
    await owner.agent.patch(`${base}/beans/${bean}`).send({ roastLevel: "light" });
    const run = async (beanId: string, preferred: string | null, cups: Array<[string, number]>, options = temps) => {
      const id = (await start(owner, { beanId, options })).body.experiment.id as string;
      for (const [option, rating] of cups) await newBrewLog(owner, ws.id, beanId, { experimentId: id, experimentOption: option, rating, sweetness: rating });
      expect((await owner.agent.patch(`${base}/experiments/${id}`).send({ status: "concluded", preferredOption: preferred })).status).toBe(200);
      return id;
    };
    await run(bean, "b", [["a", 3], ["b", 4]]);
    await run(dark, "a", [["a", 5], ["b", 2]]);
    // Named in °F: matched by value, not name.
    const newest = await run(dark, null, [["a", 4]], [{ key: "a", label: "190 °F", tempC: 87.8 }, { key: "b", label: "200 °F", tempC: 93.3 }]);
    // The newest run names the options; runs within one second would tie.
    await db.update(experiments).set({ concludedAt: new Date(Date.now() + 60_000) }).where(eq(experiments.id, newest));
    await start(owner, {}); // open: not counted
    const barista = await newUser("barista");
    await addMember(owner, ws.id, barista, "barista");
    const theirs = (await start(barista, {})).body.experiment.id as string;
    await barista.agent.patch(`${base}/experiments/${theirs}`).send({ status: "concluded", preferredOption: "a" });

    const mine = (await owner.agent.get(`${base}/experiments/results?mine=1`)).body.results;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ templateKey: "temperature", runs: 3, noPreference: 1 });
    expect(mine[0].options).toEqual([
      { label: "190 °F", option: { tempC: 87.8 }, runs: 3, wins: 1, cups: 3, rating: 4, attributes: { sweetness: 4, acidity: null, body: null, bitterness: null, clarity: null } },
      { label: "200 °F", option: { tempC: 93.3 }, runs: 3, wins: 1, cups: 2, rating: 3, attributes: { sweetness: 3, acidity: null, body: null, bitterness: null, clarity: null } },
    ]);
    const byRoast = Object.fromEntries(mine[0].by.roastLevel.map((s: { value: string; runs: number; options: Array<{ wins: number }> }) => [s.value, [s.runs, s.options.map((o) => o.wins)]]));
    expect(byRoast).toEqual({ light: [1, [0, 1]], dark: [2, [1, 0]] });
    expect(mine[0].by.brewerKind).toMatchObject([{ value: "filter", runs: 3 }]);

    expect((await owner.agent.get(`${base}/experiments/results`)).body.results[0].runs).toBe(4);
    expect((await owner.agent.get(`${base}/experiments/results?mine=2`)).status).toBe(400);
  });
});

describe("learning from a finished run (docs/api/llm-contract.md §9g)", () => {
  it("concluding queues learning for the run's person when they learn automatically", async () => {
    const { owner, ws, base, start } = await setup();
    const jobId = preferencesJobId(owner.id, ws.id);
    const conclude = async (learn: "auto" | "manual") => {
      await db.update(users).set({ aiPreferences: { ...EMPTY_AI_PREFERENCES, learn } }).where(eq(users.id, owner.id));
      await preferencesQueue.remove(jobId);
      const id = (await start(owner, {})).body.experiment.id as string;
      expect((await owner.agent.patch(`${base}/experiments/${id}`).send({ status: "concluded", preferredOption: "a" })).status).toBe(200);
      return preferencesQueue.getJob(jobId);
    };
    expect(await conclude("manual")).toBeUndefined();
    expect((await conclude("auto"))?.data).toEqual({ userId: owner.id, workspaceId: ws.id });
    await preferencesQueue.remove(jobId);
  });
});
