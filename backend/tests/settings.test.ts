import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_BEAN_CARRY } from "@barista/shared/beanCarry";
import request from "supertest";
import { users } from "@barista/shared/schema";
import { eq, sql } from "drizzle-orm";
import { app } from "../src/app.js";
import { db } from "../src/db.js";
import { addMember, menuAdd, menuSection, newBean, newUser, newWorkspace } from "./helpers.js";

// Units and defaults (docs/api/workspaces.md §2 settings, docs/api/auth.md §1 preferences).
describe("workspace settings", () => {
  it("come with every workspace, defaults filled in", async () => {
    const owner = await newUser();
    const created = await owner.agent.post("/api/workspaces").send({ name: "Bar", slug: "settings-bar" });
    expect(created.body.workspace.settings).toEqual({ recipeRoastLevel: "light", roastScale: "names", ratingStep: "half", hiddenFields: [], aiChat: true, chatMaxAttachments: 50, chatPeriodMaxBrews: 60, aiHidden: [], aiPreferences: [], autoAnalyze: false, autoAnalyzeDelayMinutes: 10, autoAnalyzeDailyCap: null, suggestSource: "auto", suggestMaxBrews: 5, suggestAlternatives: [], beanReviews: true, beanReviewMaxBrews: 10, beanReviewRatedOnly: true, beanReviewBrewers: "all", readLabels: true, labelWebLookup: false, labelWebContext: "high", homeRoasting: false, homeRoasterName: "Home roast", restDays: { filter: 7, espresso: 14, omni: 10 }, defaultContainers: {}, roastedLowStockGrams: null, batchAddBeans: false, yearInCoffeeForViewers: true, beanCarryOver: DEFAULT_BEAN_CARRY, timeZone: null });
    const list = await owner.agent.get("/api/workspaces");
    expect(list.body.workspaces[0].settings).toEqual({ recipeRoastLevel: "light", roastScale: "names", ratingStep: "half", hiddenFields: [], aiChat: true, chatMaxAttachments: 50, chatPeriodMaxBrews: 60, aiHidden: [], aiPreferences: [], autoAnalyze: false, autoAnalyzeDelayMinutes: 10, autoAnalyzeDailyCap: null, suggestSource: "auto", suggestMaxBrews: 5, suggestAlternatives: [], beanReviews: true, beanReviewMaxBrews: 10, beanReviewRatedOnly: true, beanReviewBrewers: "all", readLabels: true, labelWebLookup: false, labelWebContext: "high", homeRoasting: false, homeRoasterName: "Home roast", restDays: { filter: 7, espresso: 14, omni: 10 }, defaultContainers: {}, roastedLowStockGrams: null, batchAddBeans: false, yearInCoffeeForViewers: true, beanCarryOver: DEFAULT_BEAN_CARRY, timeZone: null });
  });

  it("owners change them; others get 403; bad values 400", async () => {
    const owner = await newUser();
    const barista = await newUser();
    const ws = await newWorkspace(owner);
    await addMember(owner, ws.id, barista, "barista");
    const path = `/api/workspaces/${ws.id}/settings`;

    expect((await barista.agent.patch(path).send({ recipeRoastLevel: "dark" })).status).toBe(403);
    expect((await owner.agent.patch(path).send({ recipeRoastLevel: "burnt" })).status).toBe(400);
    expect((await owner.agent.patch(path).send({ somethingElse: true })).status).toBe(400);
    expect((await owner.agent.patch(path).send({})).status).toBe(400);

    const ok = await owner.agent.patch(path).send({ recipeRoastLevel: "medium" });
    expect(ok.status).toBe(200);
    expect(ok.body.settings).toEqual({ recipeRoastLevel: "medium", roastScale: "names", ratingStep: "half", hiddenFields: [], aiChat: true, chatMaxAttachments: 50, chatPeriodMaxBrews: 60, aiHidden: [], aiPreferences: [], autoAnalyze: false, autoAnalyzeDelayMinutes: 10, autoAnalyzeDailyCap: null, suggestSource: "auto", suggestMaxBrews: 5, suggestAlternatives: [], beanReviews: true, beanReviewMaxBrews: 10, beanReviewRatedOnly: true, beanReviewBrewers: "all", readLabels: true, labelWebLookup: false, labelWebContext: "high", homeRoasting: false, homeRoasterName: "Home roast", restDays: { filter: 7, espresso: 14, omni: 10 }, defaultContainers: {}, roastedLowStockGrams: null, batchAddBeans: false, yearInCoffeeForViewers: true, beanCarryOver: DEFAULT_BEAN_CARRY, timeZone: null });
    expect((await owner.agent.patch(path).send({ roastScale: "levels" })).body.settings).toEqual({ recipeRoastLevel: "medium", roastScale: "levels", ratingStep: "half", hiddenFields: [], aiChat: true, chatMaxAttachments: 50, chatPeriodMaxBrews: 60, aiHidden: [], aiPreferences: [], autoAnalyze: false, autoAnalyzeDelayMinutes: 10, autoAnalyzeDailyCap: null, suggestSource: "auto", suggestMaxBrews: 5, suggestAlternatives: [], beanReviews: true, beanReviewMaxBrews: 10, beanReviewRatedOnly: true, beanReviewBrewers: "all", readLabels: true, labelWebLookup: false, labelWebContext: "high", homeRoasting: false, homeRoasterName: "Home roast", restDays: { filter: 7, espresso: 14, omni: 10 }, defaultContainers: {}, roastedLowStockGrams: null, batchAddBeans: false, yearInCoffeeForViewers: true, beanCarryOver: DEFAULT_BEAN_CARRY, timeZone: null });
    expect((await owner.agent.patch(path).send({ roastScale: "agtron" })).status).toBe(400);
    expect((await owner.agent.patch(path).send({ ratingStep: "whole" })).body.settings.ratingStep).toBe("whole");
    expect((await owner.agent.patch(path).send({ ratingStep: "quarter" })).status).toBe(400);
    expect((await owner.agent.patch(path).send({ readLabels: "yes" })).status).toBe(400);
    expect((await owner.agent.patch(path).send({ readLabels: false })).body.settings.readLabels).toBe(false);
    expect((await owner.agent.patch(path).send({ labelWebLookup: "yes" })).status).toBe(400);
    expect((await owner.agent.patch(path).send({ labelWebLookup: true })).body.settings.labelWebLookup).toBe(true);
    expect((await owner.agent.patch(path).send({ labelWebContext: "huge" })).status).toBe(400);
    expect((await owner.agent.patch(path).send({ labelWebContext: "low" })).body.settings.labelWebContext).toBe("low");
    // Home roasting: on/off, the roaster name, rest days for every roast type.
    const roasting = await owner.agent.patch(path).send({ homeRoasting: true, homeRoasterName: "  Garage roast ", restDays: { filter: 5, espresso: 12, omni: 8 } });
    expect(roasting.body.settings).toMatchObject({ homeRoasting: true, homeRoasterName: "Garage roast", restDays: { filter: 5, espresso: 12, omni: 8 } });
    for (const bad of [{ homeRoasterName: " " }, { restDays: { filter: 5 } }, { restDays: { filter: 5, espresso: 61, omni: 8 } }, { restDays: { filter: 5, espresso: 12, omni: 8, cold: 1 } }, { homeRoasting: "on" }]) {
      expect((await owner.agent.patch(path).send(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    // Batch add on the Add bean page: off by default, a boolean.
    expect((await owner.agent.patch(path).send({ batchAddBeans: true })).body.settings.batchAddBeans).toBe(true);
    expect((await owner.agent.patch(path).send({ batchAddBeans: "on" })).status).toBe(400);
    // Its carry-over boxes: the whole list, known keys, each once.
    expect(DEFAULT_BEAN_CARRY).toContain("beanName");
    expect(DEFAULT_BEAN_CARRY).not.toContain("inventory");
    expect((await owner.agent.patch(path).send({ beanCarryOver: ["roasterName", "photos"] })).body.settings.beanCarryOver).toEqual(["roasterName", "photos"]);
    expect((await owner.agent.patch(path).send({ beanCarryOver: [] })).body.settings.beanCarryOver).toEqual([]);
    for (const bad of [["roasterName", "roasterName"], ["batchNumber"], "photos"]) {
      expect((await owner.agent.patch(path).send({ beanCarryOver: bad })).status, JSON.stringify(bad)).toBe(400);
    }
    // The workspace's time zone: an IANA name, or null for the server's.
    expect((await owner.agent.patch(path).send({ timeZone: "America/Los_Angeles" })).body.settings.timeZone).toBe("America/Los_Angeles");
    expect((await owner.agent.patch(path).send({ timeZone: "Mars/Olympus" })).status).toBe(400);
    expect((await owner.agent.patch(path).send({ timeZone: null })).body.settings.timeZone).toBeNull();
    const list = await barista.agent.get("/api/workspaces");
    expect(list.body.workspaces[0].settings.recipeRoastLevel).toBe("medium");
  });

  it("hiddenFields: field keys, each once; replaced as a whole (docs/api/workspaces.md §2)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const path = `/api/workspaces/${ws.id}/settings`;
    const ok = await owner.agent.patch(path).send({ hiddenFields: ["brew.tds", "bean.website", "recipe.flowUnit", "green.lot"] });
    expect(ok.body.settings).toMatchObject({ roastScale: "names", ratingStep: "half", hiddenFields: ["brew.tds", "bean.website", "recipe.flowUnit", "green.lot"] });
    expect((await owner.agent.patch(path).send({ hiddenFields: ["brew.tds"] })).body.settings.hiddenFields).toEqual(["brew.tds"]);
    for (const hiddenFields of [["tds"], ["menu.price"], ["brew.tds", "brew.tds"], "brew.tds", [3], Array.from({ length: 101 }, (_, i) => `brew.f${"x".repeat(i)}`)]) {
      expect((await owner.agent.patch(path).send({ hiddenFields })).status, JSON.stringify(hiddenFields).slice(0, 40)).toBe(400);
    }
    expect((await owner.agent.get("/api/workspaces")).body.workspaces[0].settings.hiddenFields).toEqual(["brew.tds"]);
  });

  it("auto-analyze: on/off, a wait of 0, 5, 10, 15 or 30 minutes, no cap or 1-500 a day (docs/api/analysis.md §8)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const path = `/api/workspaces/${ws.id}/settings`;
    const ok = await owner.agent.patch(path).send({ autoAnalyze: true, autoAnalyzeDelayMinutes: 15, autoAnalyzeDailyCap: 20 });
    expect(ok.status).toBe(200);
    expect(ok.body.settings).toMatchObject({ autoAnalyze: true, autoAnalyzeDelayMinutes: 15, autoAnalyzeDailyCap: 20 });
    expect((await owner.agent.patch(path).send({ autoAnalyzeDailyCap: null })).body.settings.autoAnalyzeDailyCap).toBeNull();
    expect((await owner.agent.patch(path).send({ autoAnalyzeDelayMinutes: 0 })).body.settings.autoAnalyzeDelayMinutes).toBe(0);
    for (const bad of [{ autoAnalyze: "yes" }, { autoAnalyzeDelayMinutes: 7 }, { autoAnalyzeDelayMinutes: -5 }, { autoAnalyzeDelayMinutes: "10" }, { autoAnalyzeDailyCap: 0 }, { autoAnalyzeDailyCap: 501 }, { autoAnalyzeDailyCap: 2.5 }]) {
      expect((await owner.agent.patch(path).send(bad)).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("aiHidden: AI_DETAILS keys, each once; replaced as a whole (docs/api/llm-contract.md §9)", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const path = `/api/workspaces/${ws.id}/settings`;
    const ok = await owner.agent.patch(path).send({ aiHidden: ["water", "origin", "analyzeUnrated"] });
    expect(ok.status).toBe(200);
    expect(ok.body.settings).toMatchObject({ hiddenFields: [], aiHidden: ["water", "origin", "analyzeUnrated"] });
    expect((await owner.agent.patch(path).send({ aiHidden: ["tds"] })).body.settings.aiHidden).toEqual(["tds"]);
    for (const aiHidden of [["price"], ["tds", "tds"], "tds", [3], null]) {
      expect((await owner.agent.patch(path).send({ aiHidden })).status, JSON.stringify(aiHidden)).toBe(400);
    }
    expect((await owner.agent.get("/api/workspaces")).body.workspaces[0].settings.aiHidden).toEqual(["tds"]);
  });
});

describe("roast scale", () => {
  it("light to dark: the public menu and preview leave roast names out, the bean keeps it", async () => {
    const owner = await newUser();
    const ws = await newWorkspace(owner);
    const W = `/api/workspaces/${ws.id}`;
    const bean = await newBean(owner, ws.id, { beanName: "Guji", detailedRoastLevel: "city_plus" });
    await menuAdd(owner, ws.id, await menuSection(owner, ws.id, "Coffee"), { itemType: "beans" });
    await owner.agent.patch(W).send({ isPublicMenuEnabled: true });
    const guestBean = async () => (await request(app).get(`/api/public/menu/${ws.slug}`)).body.sections[0].items[0].beans[0];

    expect(await guestBean()).toMatchObject({ roastLevel: "medium", detailedRoastLevel: "city_plus" });
    await owner.agent.patch(`${W}/settings`).send({ roastScale: "levels" });
    expect(await guestBean()).toMatchObject({ roastLevel: "medium", detailedRoastLevel: null });
    expect((await owner.agent.get(`${W}/menu/preview`)).body.sections[0].items[0].beans[0].detailedRoastLevel).toBeNull();
    const stored = (await owner.agent.get(`${W}/beans`)).body.beans.find((b: { id: string }) => b.id === bean);
    expect(stored.detailedRoastLevel).toBe("city_plus"); // kept, only hidden

    // Picking a different level in the form replaces the name (one PATCH).
    const changed = await owner.agent.patch(`${W}/beans/${bean}`).send({ detailedRoastLevel: null, roastLevel: "dark" });
    expect(changed.body.bean).toMatchObject({ detailedRoastLevel: null, roastLevel: "dark" });
  });
});

describe("preferences", () => {
  const ON = { weekly: true, monthly: true, yearly: true, yearInCoffee: true };
  const OFF = { weekly: false, monthly: false, yearly: false, yearInCoffee: false };
  const defaults = { volumeUnit: "fl_oz", showBothVolumes: false, altitudeUnit: "m", temperatureUnit: "c", theme: "system", rateReminders: true, rateReminderMinutes: 15, rateLaterDefault: false, repeatKeeps: ["bean", "recipe", "size", "doseWater", "temp", "grinder", "grind", "waterProfile", "dilution", "window", "forWho"], repeatButtonsBy: "made", rememberSetup: ["what", "brewer", "recipe", "bean", "grinder", "grind"], startDelays: {}, nudgeButtons: ["dose", "water"], quickEntry: { fields: [], nudges: ["water", "yield"], brewers: {}, recipes: {} }, steepReminders: true, restReminders: true, restReminderRepeatDays: null, restingInBrewPickerDefault: true, greenStockAlerts: true, showGreenStock: false, weekStartsOn: 1, recapBanners: ON, recapBannerDays: 3, recapPushes: ON, recapNotifyTime: "08:00", timeZone: null, recapAutoSummaries: OFF, recapSeen: {}, yearMusic: false, learnAboutMe: true, chatName: null, easyMode: false, easyEspressoBy: "weight" };

  it("come back on register and /me, defaults filled in", async () => {
    const user = await newUser();
    expect((await user.agent.get("/api/auth/me")).body.user.preferences).toEqual(defaults);
  });

  it("merge what's sent, are validated, and are per person", async () => {
    const a = await newUser();
    const b = await newUser();
    const path = "/api/auth/me/preferences";

    expect((await a.agent.patch(path).send({ temperatureUnit: "kelvin" })).status).toBe(400);
    expect((await a.agent.patch(path).send({ showBothVolumes: "yes" })).status).toBe(400);
    expect((await a.agent.patch(path).send({})).status).toBe(400);

    expect((await a.agent.patch(path).send({ temperatureUnit: "f" })).body.preferences).toEqual({ ...defaults, temperatureUnit: "f" });
    const both = await a.agent.patch(path).send({ altitudeUnit: "ft", volumeUnit: "ml", showBothVolumes: true });
    expect(both.body.preferences).toEqual({ volumeUnit: "ml", showBothVolumes: true, altitudeUnit: "ft", temperatureUnit: "f", theme: "system", rateReminders: true, rateReminderMinutes: 15, rateLaterDefault: false, repeatKeeps: ["bean", "recipe", "size", "doseWater", "temp", "grinder", "grind", "waterProfile", "dilution", "window", "forWho"], repeatButtonsBy: "made", rememberSetup: ["what", "brewer", "recipe", "bean", "grinder", "grind"], startDelays: {}, nudgeButtons: ["dose", "water"], quickEntry: { fields: [], nudges: ["water", "yield"], brewers: {}, recipes: {} }, steepReminders: true, restReminders: true, restReminderRepeatDays: null, restingInBrewPickerDefault: true, greenStockAlerts: true, showGreenStock: false, weekStartsOn: 1, recapBanners: ON, recapBannerDays: 3, recapPushes: ON, recapNotifyTime: "08:00", timeZone: null, recapAutoSummaries: OFF, recapSeen: {}, yearMusic: false, learnAboutMe: true, chatName: null, easyMode: false, easyEspressoBy: "weight" });
    expect((await a.agent.patch(path).send({ theme: "dark" })).body.preferences.theme).toBe("dark");
    expect((await a.agent.patch(path).send({ theme: "sepia" })).status).toBe(400);

    const login = await a.agent.post("/api/auth/login").send({ email: a.email, password: a.password });
    expect(login.body.user.preferences.altitudeUnit).toBe("ft");
    expect((await b.agent.get("/api/auth/me")).body.user.preferences).toEqual(defaults);
  });

  it("EASY-MODE-1, 2: easyMode is off by default, is saved per person, and an owner can't set or see a member's", async () => {
    const owner = await newUser();
    const member = await newUser();
    const path = "/api/auth/me/preferences";
    const easyMode = async (u: typeof owner) => (await u.agent.get("/api/auth/me")).body.user.preferences.easyMode;
    expect([await easyMode(owner), await easyMode(member)]).toEqual([false, false]);
    expect((await member.agent.patch(path).send({ easyMode: "yes" })).status).toBe(400);
    expect((await member.agent.patch(path).send({ easyMode: true })).body.preferences.easyMode).toBe(true);
    expect([await easyMode(owner), await easyMode(member)]).toEqual([false, true]);
    const ws = await newWorkspace(owner);
    await addMember(owner, ws.id, member, "barista");
    const members = await owner.agent.get(`/api/workspaces/${ws.id}/members`);
    expect(members.status).toBe(200);
    expect(members.text).not.toContain("easyMode");
    // The workspace's own settings can't carry it either.
    expect((await owner.agent.patch(`/api/workspaces/${ws.id}/settings`).send({ easyMode: true })).status).toBe(400);
  });

  it("EASY-MODE-3: espresso is measured by weight until volume is chosen", async () => {
    const me = await newUser();
    const path = "/api/auth/me/preferences";
    expect((await me.agent.patch(path).send({ easyEspressoBy: "ml" })).status).toBe(400);
    expect((await me.agent.patch(path).send({ easyEspressoBy: "volume" })).body.preferences).toEqual({ ...defaults, easyEspressoBy: "volume" });
  });

  it("startDelays: 0, 3 or 5 seconds per method, whole map replaced, per person (docs/api/auth.md §1)", async () => {
    const me = await newUser();
    const other = await newUser();
    const path = "/api/auth/me/preferences";
    const startDelays = { filter: 5, espresso: 0, stovetop: 3, other: 5 };
    const result = await me.agent.patch(path).send({ startDelays });
    expect(result.status).toBe(200);
    expect(result.body.preferences).toEqual({ ...defaults, startDelays });
    expect((await me.agent.get("/api/auth/me")).body.user.preferences.startDelays).toEqual(startDelays);
    expect((await other.agent.get("/api/auth/me")).body.user.preferences.startDelays).toEqual({});
    for (const startDelays of [{ filter: 1 }, { espresso: "3" }, { stovetop: null }, { other: 4 }, { siphon: 3 }, 3, null, []]) {
      expect((await me.agent.patch(path).send({ startDelays })).status, JSON.stringify(startDelays)).toBe(400);
    }
    const partial = await me.agent.patch(path).send({ startDelays: { espresso: 0 } });
    expect(partial.body.preferences.startDelays).toEqual({ espresso: 0 });
    await me.agent.patch(path).send({ temperatureUnit: "f" });
    expect((await me.agent.get("/api/auth/me")).body.user.preferences.startDelays).toEqual({ espresso: 0 });
    expect((await me.agent.patch(path).send({ startDelays: {} })).body.preferences.startDelays).toEqual({});
  });

  it("resting beans: the repeat (1–60 days or null) and the brew picker default (docs/api/auth.md §1)", async () => {
    const me = await newUser();
    const path = "/api/auth/me/preferences";
    const set = await me.agent.patch(path).send({ restReminderRepeatDays: 3, restingInBrewPickerDefault: false });
    expect(set.body.preferences).toEqual({ ...defaults, restReminderRepeatDays: 3, restingInBrewPickerDefault: false });
    expect((await me.agent.patch(path).send({ restReminderRepeatDays: null })).body.preferences.restReminderRepeatDays).toBeNull();
    for (const restReminderRepeatDays of [0, 61, 1.5, "3"]) {
      expect((await me.agent.patch(path).send({ restReminderRepeatDays })).status, String(restReminderRepeatDays)).toBe(400);
    }
  });

  it("recaps: per-kind switches, week start, banner days, notify time, time zone, seen (docs/api/recaps.md)", async () => {
    const me = await newUser();
    const path = "/api/auth/me/preferences";
    const set = { weekStartsOn: 0, recapBanners: { ...ON, weekly: false }, recapBannerDays: 14, recapPushes: OFF, recapNotifyTime: "21:45", timeZone: "America/Los_Angeles", recapAutoSummaries: { ...OFF, yearInCoffee: true }, recapSeen: { weekly: "2026-11-02" }, yearMusic: true };
    const result = await me.agent.patch(path).send(set);
    expect(result.status).toBe(200);
    expect(result.body.preferences).toEqual({ ...defaults, ...set });
    expect((await me.agent.patch(path).send({ timeZone: null })).body.preferences.timeZone).toBeNull();
    for (const bad of [
      { recaps: false },
      { recapPeriods: "weekly" },
      { recapAi: "auto" },
      { recapBanners: { weekly: false } }, // the whole object
      { recapPushes: { ...ON, daily: true } },
      { recapAutoSummaries: { ...ON, weekly: "yes" } },
      { weekStartsOn: 7 },
      { weekStartsOn: 1.5 },
      { recapBannerDays: 0 },
      { recapBannerDays: 15 },
      { recapNotifyTime: "8:00" },
      { recapNotifyTime: "08:10" },
      { recapNotifyTime: "24:00" },
      { timeZone: "Mars/Olympus" },
      { recapSeen: { daily: "2026-01-01" } },
      { recapSeen: { weekly: "2 Nov" } },
      { yearMusic: "loud" },
    ]) {
      expect((await me.agent.patch(path).send(bad)).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("recaps: old stored settings carry over to the per-kind switches, and go on the next save", async () => {
    const cases: Array<[Record<string, unknown>, Record<string, unknown>]> = [
      [{ recapAi: "auto" }, { recapBanners: ON, recapPushes: ON, recapAutoSummaries: ON }],
      [{ recapAi: "off" }, { recapBanners: ON, recapPushes: ON, recapAutoSummaries: OFF }],
      [{ recapPeriods: "weekly" }, { recapBanners: { ...ON, monthly: false }, recapPushes: { ...ON, monthly: false } }],
      [{ recapPeriods: "monthly", recapNotify: false }, { recapBanners: { ...ON, weekly: false }, recapPushes: OFF }],
      [{ recaps: false, recapAi: "auto" }, { recapBanners: OFF, recapPushes: OFF, recapAutoSummaries: OFF }],
      [{ recapBanner: false, recapPushes: { ...OFF, yearly: true } }, { recapBanners: OFF, recapPushes: { ...OFF, yearly: true } }],
    ];
    for (const [stored, expected] of cases) {
      const me = await newUser();
      await db.update(users).set({ preferences: stored as never }).where(eq(users.id, me.id));
      const prefs = (await me.agent.get("/api/auth/me")).body.user.preferences;
      expect(prefs, JSON.stringify(stored)).toMatchObject(expected);
      for (const gone of ["recaps", "recapPeriods", "recapBanner", "recapNotify", "recapAi"]) expect(prefs).not.toHaveProperty(gone);
      await me.agent.patch("/api/auth/me/preferences").send({ theme: "dark" });
      const [row] = await db.select({ preferences: users.preferences }).from(users).where(eq(users.id, me.id));
      expect(Object.keys(row!.preferences ?? {}).sort(), JSON.stringify(stored)).toEqual(["recapAutoSummaries", "recapBanners", "recapPushes", "theme"]);
    }
  });

  it("need a session", async () => {
    const { anonymous } = await import("./helpers.js");
    expect((await anonymous().patch("/api/auth/me/preferences").send({ temperatureUnit: "f" })).status).toBe(401);
  });

  it("repeatKeeps: what a repeat copies, each once, from the known list (docs/api/auth.md §1)", async () => {
    const me = await newUser();
    const path = "/api/auth/me/preferences";
    const ok = await me.agent.patch(path).send({ repeatKeeps: ["bean", "grind", "grinderWeights", "notes"] });
    expect(ok.body.preferences.repeatKeeps).toEqual(["bean", "grind", "grinderWeights", "notes"]);
    expect((await me.agent.patch(path).send({ repeatKeeps: [] })).body.preferences.repeatKeeps).toEqual([]);
    for (const repeatKeeps of [["rating"], ["grind", "grind"], "grind"]) {
      expect((await me.agent.patch(path).send({ repeatKeeps })).status, JSON.stringify(repeatKeeps)).toBe(400);
    }
  });

  it("repeatButtonsBy: what the quick repeat buttons tell apart (docs/api/auth.md §1)", async () => {
    const me = await newUser();
    const path = "/api/auth/me/preferences";
    expect((await me.agent.patch(path).send({ repeatButtonsBy: "recipe" })).body.preferences.repeatButtonsBy).toBe("recipe");
    for (const repeatButtonsBy of ["bean", null, 1]) {
      expect((await me.agent.patch(path).send({ repeatButtonsBy })).status, JSON.stringify(repeatButtonsBy)).toBe(400);
    }
  });

  it("migration 0100: saved repeat choices gain the bean and recipe, so a repeat keeps copying them", async () => {
    const saved = await newUser();
    const none = await newUser();
    const otherPrefs = await newUser();
    const already = await newUser();
    await db.update(users).set({ preferences: { repeatKeeps: ["grind", "notes"] } }).where(eq(users.id, saved.id));
    await db.update(users).set({ preferences: { temperatureUnit: "f" } }).where(eq(users.id, otherPrefs.id));
    await db.update(users).set({ preferences: { repeatKeeps: ["bean", "recipe", "temp"] } }).where(eq(users.id, already.id));
    const ids = [saved, none, otherPrefs, already].map((u) => `'${u.id}'`).join(", ");
    const statement = readFileSync(new URL("../drizzle/0100_repeat_bean_recipe.sql", import.meta.url), "utf8").trim().replace(/;$/, ` AND \`id\` IN (${ids})`);
    await db.execute(sql.raw(statement));
    const prefs = async (u: { agent: typeof saved.agent }) => (await u.agent.get("/api/auth/me")).body.user.preferences;
    expect((await prefs(saved)).repeatKeeps).toEqual(["bean", "recipe", "grind", "notes"]);
    expect((await prefs(none)).repeatKeeps).toEqual(defaults.repeatKeeps);
    expect(await prefs(otherPrefs)).toMatchObject({ temperatureUnit: "f", repeatKeeps: defaults.repeatKeeps });
    expect((await prefs(already)).repeatKeeps).toEqual(["bean", "recipe", "temp"]);
  });

  it("rememberSetup: what the brew page remembers, each once, from the known list (docs/api/auth.md §1)", async () => {
    const me = await newUser();
    const path = "/api/auth/me/preferences";
    const ok = await me.agent.patch(path).send({ rememberSetup: ["bean", "waterProfile", "size"] });
    expect(ok.body.preferences.rememberSetup).toEqual(["bean", "waterProfile", "size"]);
    expect(ok.body.preferences.repeatKeeps).toEqual(defaults.repeatKeeps);
    expect((await me.agent.patch(path).send({ rememberSetup: [] })).body.preferences.rememberSetup).toEqual([]);
    for (const rememberSetup of [["dose"], ["bean", "bean"], "bean"]) {
      expect((await me.agent.patch(path).send({ rememberSetup })).status, JSON.stringify(rememberSetup)).toBe(400);
    }
  });

  it("nudgeButtons: brew-log fields with -/+ buttons, each once, from the known list (docs/api/auth.md §1)", async () => {
    const me = await newUser();
    const other = await newUser();
    const path = "/api/auth/me/preferences";
    const ok = await me.agent.patch(path).send({ nudgeButtons: ["tds", "time", "dose"] });
    expect(ok.status).toBe(200);
    expect(ok.body.preferences).toEqual({ ...defaults, nudgeButtons: ["tds", "time", "dose"] });
    expect((await me.agent.get("/api/auth/me")).body.user.preferences.nudgeButtons).toEqual(["tds", "time", "dose"]);
    expect((await other.agent.get("/api/auth/me")).body.user.preferences.nudgeButtons).toEqual(["dose", "water"]);
    expect((await me.agent.patch(path).send({ nudgeButtons: [] })).body.preferences.nudgeButtons).toEqual([]);
    for (const nudgeButtons of [["bean"], ["dose", "dose"], "dose", null, [1]]) {
      expect((await me.agent.patch(path).send({ nudgeButtons })).status, JSON.stringify(nudgeButtons)).toBe(400);
    }
  });

  it("quickEntry: lists of known fields, each once, sent whole; brewers' and recipes' by id (docs/api/auth.md §1)", async () => {
    const me = await newUser();
    const path = "/api/auth/me/preferences";
    const b = "11111111-1111-4111-8111-111111111111";
    const quickEntry = { fields: ["time", "water", "forWho", "rating"], nudges: ["water"], brewers: { [b]: ["yield", "brix"] }, recipes: {} };
    const ok = await me.agent.patch(path).send({ quickEntry });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.preferences).toEqual({ ...defaults, quickEntry });
    const bad = [
      { ...quickEntry, fields: ["dose"] },
      { ...quickEntry, fields: ["time", "time"] },
      { ...quickEntry, nudges: ["rating"] },
      { ...quickEntry, brewers: { "not-an-id": ["time"] } },
      { ...quickEntry, recipes: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`11111111-1111-4111-8111-${String(i).padStart(12, "0")}`, ["time"]])) },
      { fields: ["time"] },
    ];
    for (const q of bad) expect((await me.agent.patch(path).send({ quickEntry: q })).status, JSON.stringify(q).slice(0, 80)).toBe(400);
  });
});
