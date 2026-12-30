import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_AI_PREFERENCES } from "@barista/shared/aiPreferences";
import { experimentLines, experimentResults, type ResultRun } from "@barista/shared/experiments";
import { beans, brewers, brewLogs, experimentOptions, experiments, grinders, llmAnalyses, users, workspaceMembers, workspaces } from "@barista/shared/schema";
import { db } from "../src/db.js";
import { loadBrewContext } from "../src/context.js";
import { learnPreferences } from "../src/learnPreferences.js";
import { requestLearnedPreferences } from "../src/llm.js";
import { loadPeriodContext } from "../src/periodContext.js";
import { toLlmInput, toPeriodInput } from "../src/prompt.js";

// What the AI is told about experiments (docs/api/llm-contract.md §9, "Experiments").
vi.mock("../src/llm.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/llm.js")>()),
  requestLearnedPreferences: vi.fn(),
}));
vi.mock("../src/ai/resolve.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/ai/resolve.js")>()),
  resolveAi: vi.fn(async () => ({ models: { main: "test" } })),
}));
const llm = vi.mocked(requestLearnedPreferences);

const scores = { sweetness: null, acidity: null, body: null, bitterness: null, clarity: null };
const run = (over: Partial<ResultRun>): ResultRun => ({
  templateKey: "temperature",
  templateId: null,
  name: "Water temperature",
  variable: "temperature",
  roastLevel: "light",
  process: "Washed",
  brewerKind: "filter",
  preferredOption: "b",
  options: [{ key: "a", label: "88 °C", tempC: 88 }, { key: "b", label: "93 °C", tempC: 93 }],
  cups: [{ option: "a", rating: 3, ...scores }, { option: "b", rating: 4, ...scores, sweetness: 4 }],
  ...over,
});

describe("experimentLines", () => {
  it("one line per template: wins and scores, temperatures by value, winners where the roast differs", () => {
    const lines = experimentLines(experimentResults([run({}), run({ roastLevel: "dark", preferredOption: "a", options: [{ key: "a", label: "190 °F", tempC: 87.8 }, { key: "b", label: "200 °F", tempC: 93.3 }] })]));
    expect(lines).toEqual([
      "Water temperature (temperature), 2 finished runs: 88 °C preferred in 1 of 2, 2 cups (rating 3); 93 °C preferred in 1 of 2, 2 cups (rating 4, sweetness 4). By roast level: light 93 °C 1 of 1; dark 87.8 °C 1 of 1.",
    ]);
  });
});

describe("experiments in the AI's input", () => {
  let workspaceId: string;
  let userId: string;
  let beanId: string;
  let cupId: string;
  let experimentId: string;

  beforeEach(async () => {
    llm.mockReset();
    workspaceId = randomUUID();
    userId = randomUUID();
    beanId = randomUUID();
    cupId = randomUUID();
    experimentId = randomUUID();
    const brewerId = randomUUID();
    await db.insert(users).values({ id: userId, email: `x-${userId}@example.com`, passwordHash: "x", aiPreferences: { ...EMPTY_AI_PREFERENCES, learn: "auto" } });
    await db.insert(workspaces).values({ id: workspaceId, name: "W", slug: `w-${workspaceId}` });
    await db.insert(workspaceMembers).values({ userId, workspaceId, role: "barista" });
    await db.insert(brewers).values({ id: brewerId, workspaceId, name: "V60" });
    await db.insert(beans).values({ id: beanId, workspaceId, roasterName: "Onyx", beanName: "Guji", roastLevel: "light" });
    await db.insert(experiments).values({
      id: experimentId, workspaceId, userId, templateKey: "temperature", name: "Water temperature", variable: "temperature", mode: "sideBySide",
      beanId, brewerId, baseRatio: 16, status: "concluded", preferredOption: "b", note: "93 sweeter", concludedAt: new Date(Date.now() - 60_000),
    });
    await db.insert(experimentOptions).values([
      { experimentId, key: "a", label: "88 °C", tempC: 88 },
      { experimentId, key: "b", label: "93 °C", tempC: 93 },
    ]);
    const cup = { workspaceId, userId, beanId, brewerId, experimentId, actualDoseGrams: 15, actualWaterGrams: 240, actualTimeSec: 170, timestamp: new Date(Date.now() - 3600_000) };
    await db.insert(brewLogs).values([
      { ...cup, id: cupId, experimentOption: "b", rating: 4, sweetness: 4 },
      { ...cup, id: randomUUID(), experimentOption: "a", rating: 3 },
    ]);
  });

  it("an experiment cup's analysis knows its run and option, and the barista's results; the key drops both", async () => {
    const context = (await loadBrewContext(cupId, { profile: new Set() }))!;
    expect(context.experiment).toEqual({ name: "Water temperature", variable: "temperature", option: "93 °C", otherOptions: ["88 °C"], heldSteady: { ratio: 16 }, status: "concluded" });
    expect(context.experiments).toEqual([expect.stringMatching(/^Water temperature \(temperature\), 1 finished run: 88 °C preferred in 0 of 1/)]);
    const hidden = new Set(["experiments"] as const);
    expect((await loadBrewContext(cupId, { profile: hidden }))!.experiments).toBeNull();
    expect(toLlmInput(context, hidden)).not.toHaveProperty("experiment");
  });

  it("GRIND-DIAL-24, 28: the base grind on a dial with turns has its unit, and an old one is left out", async () => {
    const grinderId = randomUUID();
    await db.insert(grinders).values({ id: grinderId, workspaceId, name: "K6", dialStyle: "turns", clicksPerTurn: 60 });
    const held = async (baseGrindSetting: number) => {
      await db.update(experiments).set({ grinderId, baseGrindSetting }).where(eq(experiments.id, experimentId));
      return (await loadBrewContext(cupId))!.experiment!.heldSteady;
    };
    expect(await held(162)).toEqual({ ratio: 16, grindSetting: 162, settingUnit: "clicks from zero" });
    expect(await held(2.75)).toEqual({ ratio: 16 });
  });

  it("learning gets a finished run, even with nothing else new; not when experiments is hidden", async () => {
    await db.delete(brewLogs).where(eq(brewLogs.experimentId, experimentId)); // cups aren't brews to learn from anyway
    await db.update(experiments).set({ concludedAt: new Date() }).where(eq(experiments.id, experimentId));
    // Apply on, but a run that saw an experiment only proposes.
    await db.update(users).set({ aiPreferences: { ...EMPTY_AI_PREFERENCES, learn: "auto", apply: "apply" } }).where(eq(users.id, userId));
    llm.mockResolvedValue({ changes: [{ change: "add", id: null, text: "Prefers 93 °C on light roasts", basis: 2, why: "Won the test.", dislikeRef: null }], usage: null });
    expect(await learnPreferences({ userId, workspaceId })).toEqual({ status: "saved", changes: 1 });
    const [after] = await db.select({ p: users.aiPreferences }).from(users).where(eq(users.id, userId));
    expect(after!.p).toMatchObject({ apply: "apply", items: [], proposals: [expect.objectContaining({ text: "Prefers 93 °C on light roasts" })] });
    expect(llm.mock.calls[0]![1].experiments).toEqual([
      expect.objectContaining({ name: "Water temperature", preferred: "93 °C", note: "93 sweeter", roastLevel: "light", brewerKind: "filter", options: [expect.objectContaining({ label: "88 °C" }), expect.objectContaining({ label: "93 °C" })] }),
    ]);

    await db.update(users).set({ aiPreferences: { ...EMPTY_AI_PREFERENCES, learn: "auto" } }).where(eq(users.id, userId)); // through cleared
    await db.update(workspaces).set({ settings: { aiHidden: ["experiments"] } }).where(eq(workspaces.id, workspaceId));
    expect(await learnPreferences({ userId, workspaceId })).toEqual({ status: "skipped", reason: "nothing new" });
  });

  it("learning dates a brew without an offset by the workspace's day (CLAUDE.md rule 16)", async () => {
    // 20:00 UTC on 1 Nov is 2 Nov in Auckland; analyzed just now, so it's new.
    const brewId = randomUUID();
    await db.insert(brewLogs).values({ id: brewId, workspaceId, userId, beanId, rating: 4, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 180, timestamp: new Date("2026-11-01T20:00:00Z") });
    await db.insert(llmAnalyses).values({ id: randomUUID(), brewLogId: brewId, reasoning: "Good.", suggestedGrindDelta: "no_change", suggestedTempDelta: 0, nextStep: "Keep it." });
    await db.update(workspaces).set({ settings: { timeZone: "Pacific/Auckland", aiHidden: ["experiments"] } }).where(eq(workspaces.id, workspaceId));
    llm.mockResolvedValue({ changes: [], usage: null });
    await learnPreferences({ userId, workspaceId });
    expect(llm.mock.calls[0]![1].brews).toEqual([expect.objectContaining({ day: "2026-11-02" })]);
  });

  it("a period counts its experiment cups apart, with the runs finished in it", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const context = await loadPeriodContext({ workspaceId, userId, kind: "custom", period: { start: yesterday, end: today }, previous: null });
    expect(context.figures.brews).toBe(0);
    expect(context.experiments).toEqual({ cups: 2, concluded: [{ name: "Water temperature", preferred: "93 °C" }] });
    expect(toPeriodInput(context, new Set(["experiments"]))).not.toHaveProperty("experiments");
  });

  it("a run belongs to the day it was finished in the workspace's time zone", async () => {
    // 20:00 UTC on 1 Nov is 09:00 on 2 Nov in Auckland (UTC+13).
    await db.update(experiments).set({ concludedAt: new Date("2026-11-01T20:00:00Z") }).where(eq(experiments.id, experimentId));
    await db.update(workspaces).set({ settings: { timeZone: "Pacific/Auckland" } }).where(eq(workspaces.id, workspaceId));
    const on = async (day: string) => (await loadPeriodContext({ workspaceId, userId, kind: "custom", period: { start: day, end: day }, previous: null })).experiments?.concluded ?? [];
    expect(await on("2026-11-01")).toEqual([]);
    expect(await on("2026-11-02")).toEqual([{ name: "Water temperature", preferred: "93 °C" }]);
  });
});
