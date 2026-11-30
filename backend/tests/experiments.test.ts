import { describe, expect, it } from "vitest";
import { BUILT_IN_TEMPLATES, optionsError, VARIABLE_FIELD } from "@barista/shared/experiments";
import { RESEARCH_FINDINGS } from "@barista/shared/research";
import { addMember, brewerId, newBean, newBrewLog, newUser, newWorkspace, type TestUser } from "./helpers.js";

const temps = [
  { key: "a", label: "88 °C", tempC: 88 },
  { key: "b", label: "93 °C", tempC: 93 },
];

async function setup() {
  const owner = await newUser("owner");
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  const bean = await newBean(owner, ws.id);
  const v60 = await brewerId(owner, ws.id, "V60");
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
    expect((await start(owner, { templateId: "00000000-0000-4000-8000-000000000000" })).body.error).toMatch(/templateKey or templateId/);
    expect((await start(owner, { templateKey: "rest", options: [{ key: "a", label: "7", restDays: 7 }, { key: "b", label: "14", restDays: 14 }] })).body.error).toMatch(/spread only/);
    expect((await start(owner, { mode: "spread", blind: true })).body.error).toMatch(/blind/);
    const bloom = [{ key: "a", label: "30 s", recipeId: recipe }, { key: "b", label: "90 s" }];
    expect((await start(owner, { templateKey: "bloomLength", options: bloom })).body.error).toMatch(/needs recipeId/);

    const other = await newWorkspace(owner);
    const foreignBean = await newBean(owner, other.id);
    expect((await start(owner, { beanId: foreignBean })).body.error).toMatch(/beanId/);
    const foreignV60 = await brewerId(owner, other.id, "V60");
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
    const all = (await owner.agent.get(logs)).body.brewLogs as Array<{ experimentId: string | null; experimentOption: string | null }>;
    expect(all).toHaveLength(2);
    expect(all.every((l) => l.experimentId === null && l.experimentOption === null)).toBe(true);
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
    expect(stats.experimentCups).toEqual([{ id: apart, timestamp: "2026-10-11T08:00:00.000Z", utcOffsetMinutes: null, userId: owner.id, experimentId: id }]);
    expect((await owner.agent.get(`${base}/stats?from=2026-10-12`)).body.experimentCups).toEqual([]); // dates apply to them too

    // The experiment's finer grind isn't where the next brew starts.
    expect((await owner.agent.get(`${base}/grinders/${c40}/last-setting?recipeId=${recipe}`)).body.lastSetting.grindSetting).toBe(20);
  });
});
