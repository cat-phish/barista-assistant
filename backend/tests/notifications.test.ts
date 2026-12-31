import { afterEach, describe, expect, it, vi } from "vitest";
import { rateReminderJobId, steepReminderJobId } from "@barista/shared/jobs";
import { createPinnedLookup } from "@barista/shared/outbound";
import { reminderQueue } from "../src/queue.js";
import { anonymous, newBean, newBrewer, newUser, newWorkspace } from "./helpers.js";

// Deterministic DNS for synthetic test domains while preserving real fail-closed behavior for unresolvable names.
vi.mock("node:dns/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:dns/promises")>();
  const KNOWN: Record<string, Array<{ address: string; family: 4 | 6 }>> = {
    "ntfy.sh": [{ address: "93.184.216.34", family: 4 }],
    "ntfy.example": [{ address: "93.184.216.34", family: 4 }],
    "gotify.example": [{ address: "93.184.216.34", family: 4 }],
    "discord.com": [{ address: "93.184.216.34", family: 4 }],
    "api.pushover.net": [{ address: "93.184.216.34", family: 4 }],
    "api.telegram.org": [{ address: "93.184.216.34", family: 4 }],
  };
  return {
    ...real,
    lookup: vi.fn(async (host: string, opts?: unknown) => {
      const hit = KNOWN[host.toLowerCase()];
      if (hit) return opts && typeof opts === "object" && "all" in opts && opts.all ? hit : hit[0]!;
      const err = new Error(`getaddrinfo ENOTFOUND ${host}`) as NodeJS.ErrnoException;
      err.code = "ENOTFOUND";
      throw err;
    }),
  };
});

// docs/api/notifications.md §1b
const BASE = "/api/auth/me/notifications";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("notification channels", () => {
  it("are per person: set up, list with secrets masked, switch off, remove", async () => {
    const me = await newUser();
    const other = await newUser();
    expect((await me.agent.get(BASE)).body.channels).toEqual([]);

    const saved = await me.agent.put(`${BASE}/ntfy`).send({ config: { topic: "my-coffee", token: "fake-token-1234" } });
    expect(saved.status).toBe(200);
    expect(saved.body.channel).toMatchObject({ kind: "ntfy", enabled: true, config: { server: "https://ntfy.sh", topic: "my-coffee", token: "••••1234" } });
    await me.agent.put(`${BASE}/discord`).send({ enabled: false, config: { url: "https://discord.com/api/webhooks/1/secret-part-9999" } });

    const list = (await me.agent.get(BASE)).body.channels;
    expect(list.map((c: { kind: string; enabled: boolean }) => [c.kind, c.enabled])).toEqual([["ntfy", true], ["discord", false]]);
    expect(list[1].config.url).toBe("••••9999");
    expect((await other.agent.get(BASE)).body.channels).toEqual([]); // nobody else's

    expect((await me.agent.delete(`${BASE}/discord`)).status).toBe(204);
    expect((await me.agent.delete(`${BASE}/discord`)).status).toBe(404);
    expect((await anonymous().get(BASE)).status).toBe(401);
  });

  it("sending a masked secret back keeps the stored one; a new value replaces it", async () => {
    const me = await newUser();
    await me.agent.put(`${BASE}/pushover`).send({ config: { userKey: "fake-user-key-0001", appToken: "fake-app-token-0002" } });
    const masked = (await me.agent.get(BASE)).body.channels[0].config;
    const again = await me.agent.put(`${BASE}/pushover`).send({ enabled: false, config: masked });
    expect(again.status).toBe(200);
    expect(again.body.channel).toMatchObject({ enabled: false, config: masked });

    let sent: unknown = null;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => ((sent = JSON.parse(String(init.body))), new Response(null, { status: 200 }))));
    expect((await me.agent.post(`${BASE}/pushover/test`)).status).toBe(204);
    expect(sent).toMatchObject({ user: "fake-user-key-0001", token: "fake-app-token-0002", title: "Test from Barista-Assistant" });
  });

  it("validates each service's settings", async () => {
    const me = await newUser();
    for (const [kind, config] of [
      ["ntfy", { topic: "has spaces" }],
      ["ntfy", { server: "ftp://ntfy.example", topic: "ok" }],
      ["gotify", { server: "https://gotify.example" }],
      ["discord", { url: "not a url" }],
      ["webhook", { url: "file:///etc/passwd" }],
      ["telegram", { botToken: "123:abc" }],
      ["telegram", { botToken: "123:short", chatId: "42" }],
      ["telegram", { botToken: "123456:ABCDEFGHIJ0123456789/../getMe", chatId: "42" }],
      ["telegram", { botToken: "123456:ABCDEFGHIJ0123456789?foo=bar", chatId: "42" }],
    ] as const) {
      expect((await me.agent.put(`${BASE}/${kind}`).send({ config })).status, `${kind} ${JSON.stringify(config)}`).toBe(400);
    }
    expect((await me.agent.put(`${BASE}/carrier-pigeon`).send({ config: {} })).status).toBe(404);
  });

  it("Send test reports the service's answer, or that it couldn't be reached", async () => {
    const me = await newUser();
    await me.agent.put(`${BASE}/gotify`).send({ config: { server: "https://gotify.example", appToken: "fake-gotify" } });
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string> });
      return new Response("nope", { status: 401, statusText: "Unauthorized" });
    }));
    const failed = await me.agent.post(`${BASE}/gotify/test`);
    expect(failed.status).toBe(502);
    expect(failed.body.error).toBe("The service answered 401 Unauthorized");
    expect(calls[0]).toMatchObject({ url: "https://gotify.example/message", headers: { "X-Gotify-Key": "fake-gotify" } });

    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("connect ECONNREFUSED 10.0.0.5:8080");
    }));
    const unreachable = await me.agent.post(`${BASE}/gotify/test`);
    expect(unreachable.status).toBe(502);
    expect(unreachable.body.error).toBe("The service couldn't reach it");
    expect(unreachable.body.error).not.toContain("10.0.0.5");
    expect((await me.agent.post(`${BASE}/slack/test`)).status).toBe(404); // not set up
  });

  it("blocks unresolvable hosts, IPv6 transition/reserved ranges, and pins validated IPs (S2)", async () => {
    const me = await newUser();
    for (const url of [
      "https://does-not-exist.invalid/hook",
      "http://[::127.0.0.1]/hook",
      "http://[::ffff:0:127.0.0.1]/hook",
      "http://[2002:7f00:0001::]/hook",
      "http://[2001:db8::1]/hook",
      "http://[100::1]/hook",
      "http://[64:ff9b::127.0.0.1]/hook",
    ]) {
      expect((await me.agent.put(`${BASE}/webhook`).send({ config: { url } })).status, url).toBe(400);
    }
    const pinned = createPinnedLookup({
      host: "hooks.example",
      addresses: [
        { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
        { address: "93.184.216.34", family: 4 },
      ],
    });
    await new Promise<void>((resolve, reject) => {
      pinned("hooks.example", { all: true }, (err, addrs) => {
        if (err) return reject(err);
        expect(addrs).toEqual([
          { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
          { address: "93.184.216.34", family: 4 },
        ]);
        resolve();
      });
    });
    await new Promise<void>((resolve, reject) => {
      pinned("hooks.example", { family: 4 }, (err, addr, family) => {
        if (err) return reject(err);
        expect(addr).toBe("93.184.216.34");
        expect(family).toBe(4);
        resolve();
      });
    });
    const v4Only = createPinnedLookup({ host: "hooks.example", addresses: [{ address: "93.184.216.34", family: 4 }] });
    await new Promise<void>((resolve) => {
      v4Only("hooks.example", { family: 6 }, (err) => {
        expect(err?.code).toBe("ENOTFOUND");
        resolve();
      });
    });
    await new Promise<void>((resolve) => {
      pinned("other.example", {}, (err) => {
        expect(err).toBeTruthy();
        resolve();
      });
    });
  });
});

describe("what each service is sent", () => {
  it("ntfy publishes JSON to the server root with the topic; Telegram goes to the bot's sendMessage", async () => {
    const me = await newUser();
    await me.agent.put(`${BASE}/ntfy`).send({ config: { server: "https://ntfy.example/", topic: "beans", token: "fake-token" } });
    const tgToken = "123456:ABCdefGHIjklMNOpqrSTUvwx";
    await me.agent.put(`${BASE}/telegram`).send({ config: { botToken: tgToken, chatId: "42" } });
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response(null, { status: 200 }))));
    await me.agent.post(`${BASE}/ntfy/test`);
    await me.agent.post(`${BASE}/telegram/test`);
    expect(calls[0]?.url).toBe("https://ntfy.example");
    expect(calls[0]?.init.headers).toMatchObject({ Authorization: "Bearer fake-token" });
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({ topic: "beans", title: "Test from Barista-Assistant" });
    expect(calls[0]?.init.redirect).toBe("manual");
    expect(calls[1]?.url).toBe(`https://api.telegram.org/bot${tgToken}/sendMessage`);
    expect(JSON.parse(String(calls[1]?.init.body))).toMatchObject({ chat_id: "42" });
  });
});

describe("rate later (docs/api/brew-logs.md §6)", () => {
  const brew = { actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 150 };

  it("queues a delayed reminder only with reminders on and an enabled channel", async () => {
    const me = await newUser();
    const ws = await newWorkspace(me);
    const beanId = await newBean(me, ws.id);
    const url = `/api/workspaces/${ws.id}/brew-logs`;

    const none = await me.agent.post(url).send({ beanId, ...brew, remindToRate: true });
    expect(none.status).toBe(201);
    expect(none.body.reminder).toBe("off"); // no channel yet
    expect(none.body.brewLog).not.toHaveProperty("remindToRate");

    await me.agent.put(`${BASE}/ntfy`).send({ config: { topic: "coffee" } });
    await me.agent.patch("/api/auth/me/preferences").send({ rateReminderMinutes: 20 });
    const queued = await me.agent.post(url).send({ beanId, ...brew, remindToRate: true });
    expect(queued.body.reminder).toBe("queued");
    const job = await reminderQueue.getJob(rateReminderJobId(queued.body.brewLog.id));
    expect(job?.data).toEqual({ brewLogId: queued.body.brewLog.id, userId: me.id });
    expect(job?.opts.delay).toBe(20 * 60_000);

    expect((await me.agent.post(url).send({ beanId, ...brew })).body).not.toHaveProperty("reminder"); // not asked
    await me.agent.patch("/api/auth/me/preferences").send({ rateReminders: false });
    expect((await me.agent.post(url).send({ beanId, ...brew, remindToRate: true })).body.reminder).toBe("off");
    // Not a PATCH field.
    expect((await me.agent.patch(`${url}/${queued.body.brewLog.id}`).send({ remindToRate: true })).status).toBe(400);
  });

  it("adding a guest to a brew that had none cancels its reminder; one asked for with a guest stays", async () => {
    const me = await newUser();
    const ws = await newWorkspace(me);
    const beanId = await newBean(me, ws.id);
    const url = `/api/workspaces/${ws.id}/brew-logs`;
    const guestId = (await me.agent.post(`/api/workspaces/${ws.id}/guests`).send({ name: "Sam" })).body.guest.id as string;
    await me.agent.put(`${BASE}/ntfy`).send({ config: { topic: "coffee" } });
    const queued = async (fields = {}) => (await me.agent.post(url).send({ beanId, ...brew, ...fields, remindToRate: true })).body.brewLog.id as string;
    const waiting = async (id: string) => !!(await reminderQueue.getJob(rateReminderJobId(id)));

    for (const guest of [{ guestIds: [guestId] }, { unnamedGuests: 1 }]) {
      const id = await queued();
      expect((await me.agent.patch(`${url}/${id}`).send({ forMe: true, guestIds: [], unnamedGuests: 0, tastingNotes: "Nice" })).status).toBe(200);
      expect(await waiting(id)).toBe(true);
      expect((await me.agent.patch(`${url}/${id}`).send(guest)).status).toBe(200);
      expect(await waiting(id)).toBe(false);
    }
    const asked = await queued({ guestIds: [guestId] }); // Rate later ticked by hand
    expect((await me.agent.patch(`${url}/${asked}`).send({ guestIds: [guestId], unnamedGuests: 1 })).status).toBe(200);
    expect(await waiting(asked)).toBe(true);
  });

  it("validates the reminder preferences", async () => {
    const me = await newUser();
    expect((await me.agent.get("/api/auth/me")).body.user.preferences).toMatchObject({ rateReminders: true, rateReminderMinutes: 15, rateLaterDefault: false });
    for (const rateReminderMinutes of [4, 241, 10.5]) {
      expect((await me.agent.patch("/api/auth/me/preferences").send({ rateReminderMinutes })).status).toBe(400);
    }
    expect((await me.agent.patch("/api/auth/me/preferences").send({ rateLaterDefault: "yes" })).status).toBe(400);
    expect((await me.agent.patch("/api/auth/me/preferences").send({ rateLaterDefault: true })).body.preferences.rateLaterDefault).toBe(true);
  });
});

describe("cold brew: steeping, finishing and the steep reminder (docs/api/brew-logs.md §6)", () => {
  async function coldBrewSetup(steepWindow: { steepMinHours: number; steepMaxHours: number } | null) {
    const me = await newUser();
    const ws = await newWorkspace(me);
    const beanId = await newBean(me, ws.id);
    const filter = await newBrewer(me, ws.id, "Filter brewer");
    const styles = (await me.agent.get(`/api/workspaces/${ws.id}/recipe-styles`)).body.styles as Array<{ id: string; builtin: string | null }>;
    const cold = styles.find((s) => s.builtin === "cold_brew")!.id;
    const recipe = (
      await me.agent.post(`/api/workspaces/${ws.id}/recipes`).send({ name: "Fridge", brewerId: filter, targetDoseGrams: 100, targetWaterGrams: 800, styleId: cold, ...(steepWindow ?? {}) })
    ).body.recipe;
    return { me, ws, beanId, brewerId: filter, recipeId: recipe.id as string, url: `/api/workspaces/${ws.id}/brew-logs` };
  }

  it("starts steeping, can't be analyzed until finished, then finishes with its time and dilution", async () => {
    const { me, beanId, recipeId, url } = await coldBrewSetup({ steepMinHours: 12, steepMaxHours: 18 });
    const started = await me.agent.post(url).send({ beanId, recipeId, actualDoseGrams: 100, actualWaterGrams: 800, actualTimeSec: 0, steeping: true, steepTemp: "fridge" });
    expect(started.status).toBe(201);
    expect(started.body.brewLog).toMatchObject({ steeping: true, steepTemp: "fridge", actualTimeSec: 0, rating: null });
    expect(started.body.steepReminder).toBe("off"); // no channel
    const id = started.body.brewLog.id as string;
    expect((await me.agent.post(`/api/brew-logs/${id}/analyze`)).status).toBe(409);

    const finished = await me.agent.patch(`${url}/${id}`).send({ steeping: false, actualTimeSec: 16 * 3600, actualYieldGrams: 600, tdsPercent: 4.1, dilutionRatio: 1, dilutedWith: "water", rating: 4 });
    expect(finished.status).toBe(200);
    expect(finished.body.brewLog).toMatchObject({ steeping: false, actualTimeSec: 57600, dilutionRatio: 1, dilutedWith: "water", rating: 4 });
    // Up to 7 days, no longer.
    expect((await me.agent.patch(`${url}/${id}`).send({ actualTimeSec: 7 * 24 * 3600 + 1 })).status).toBe(400);
    expect((await me.agent.patch(`${url}/${id}`).send({ dilutedWith: "juice" })).status).toBe(400);
  });

  it("queues the steep reminder for the start of the window, only with a window, steep reminders on and a channel", async () => {
    const { me, beanId, recipeId, url } = await coldBrewSetup({ steepMinHours: 12, steepMaxHours: 18 });
    await me.agent.put(`${BASE}/ntfy`).send({ config: { topic: "coffee" } });
    const start = { beanId, recipeId, actualDoseGrams: 100, actualWaterGrams: 800, actualTimeSec: 0, steeping: true };
    const queued = await me.agent.post(url).send(start);
    expect(queued.body.steepReminder).toBe("queued");
    const job = await reminderQueue.getJob(steepReminderJobId(queued.body.brewLog.id));
    expect(job?.name).toBe("steep-done");
    expect(job?.opts.delay).toBeGreaterThan(12 * 3600_000 - 60_000);
    expect(job?.opts.delay).toBeLessThanOrEqual(12 * 3600_000);

    await me.agent.patch("/api/auth/me/preferences").send({ steepReminders: false });
    expect((await me.agent.post(url).send(start)).body.steepReminder).toBe("off");
    expect((await me.agent.post(url).send({ ...start, steeping: false, actualTimeSec: 60 })).body).not.toHaveProperty("steepReminder");

    const noWindow = await coldBrewSetup(null);
    await noWindow.me.agent.put(`${BASE}/ntfy`).send({ config: { topic: "coffee" } });
    expect((await noWindow.me.agent.post(noWindow.url).send({ ...start, beanId: noWindow.beanId, recipeId: noWindow.recipeId })).body).not.toHaveProperty("steepReminder");
  });

  it("keeps the brew's own window: the recipe's by default, or changed before it starts", async () => {
    const { me, ws, beanId, recipeId, url } = await coldBrewSetup({ steepMinHours: 12, steepMaxHours: 18 });
    await me.agent.put(`${BASE}/ntfy`).send({ config: { topic: "coffee" } });
    const start = { beanId, recipeId, actualDoseGrams: 100, actualWaterGrams: 800, actualTimeSec: 0, steeping: true };

    // Left out: the recipe's, kept on the brew when the recipe changes later.
    const byDefault = await me.agent.post(url).send(start);
    expect(byDefault.body.brewLog).toMatchObject({ steepMinHours: 12, steepMaxHours: 18, expectedFinishMinSec: null, expectedFinishMaxSec: null });
    await me.agent.patch(`/api/workspaces/${ws.id}/recipes/${recipeId}`).send({ steepMinHours: 20, steepMaxHours: 24 });
    expect((await me.agent.get(`${url}/${byDefault.body.brewLog.id}`)).body.brewLog).toMatchObject({ steepMinHours: 12, steepMaxHours: 18 });

    // Changed for this brew: the reminder comes at its own start.
    const changed = await me.agent.post(url).send({ ...start, steepMinHours: 2.5, steepMaxHours: 4 });
    expect(changed.status).toBe(201);
    expect(changed.body.brewLog).toMatchObject({ steepMinHours: 2.5, steepMaxHours: 4 });
    const job = await reminderQueue.getJob(steepReminderJobId(changed.body.brewLog.id));
    expect(job?.opts.delay).toBeGreaterThan(2.5 * 3600_000 - 60_000);
    expect(job?.opts.delay).toBeLessThanOrEqual(2.5 * 3600_000);

    // Cleared: no window, no reminder.
    const cleared = await me.agent.post(url).send({ ...start, steepMinHours: null, steepMaxHours: null });
    expect(cleared.body.brewLog).toMatchObject({ steepMinHours: null, steepMaxHours: null });
    expect(cleared.body).not.toHaveProperty("steepReminder");

    // Both ends or neither, in order, within 0.5–72 h; set at the start only.
    expect((await me.agent.post(url).send({ ...start, steepMinHours: 12 })).status).toBe(400);
    expect((await me.agent.post(url).send({ ...start, steepMinHours: 18, steepMaxHours: 12 })).status).toBe(400);
    expect((await me.agent.post(url).send({ ...start, steepMinHours: 0.2, steepMaxHours: 1 })).status).toBe(400);
    expect((await me.agent.patch(`${url}/${changed.body.brewLog.id}`).send({ steepMinHours: 3, steepMaxHours: 5 })).status).toBe(400);
  });

  it("stores a rapid cold brew's finish window", async () => {
    const { me, ws, beanId, brewerId, url } = await coldBrewSetup(null);
    const styles = (await me.agent.get(`/api/workspaces/${ws.id}/recipe-styles`)).body.styles as Array<{ id: string; builtin: string | null }>;
    const rapid = (
      await me.agent.post(`/api/workspaces/${ws.id}/recipes`).send({
        name: "OXO",
        brewerId,
        targetDoseGrams: 50,
        targetWaterGrams: 400,
        styleId: styles.find((s) => s.builtin === "rapid_cold")!.id,
        expectedFinishMinSec: 600,
        expectedFinishMaxSec: 720,
      })
    ).body.recipe;
    const brew = { beanId, recipeId: rapid.id, actualDoseGrams: 50, actualWaterGrams: 400, actualTimeSec: 800 };
    const saved = await me.agent.post(url).send({ ...brew, expectedFinishMinSec: 780, expectedFinishMaxSec: 840 });
    expect(saved.status).toBe(201);
    expect(saved.body.brewLog).toMatchObject({ expectedFinishMinSec: 780, expectedFinishMaxSec: 840, steepMinHours: null });
    // Not copied when left out: only a steep falls back to the recipe's.
    expect((await me.agent.post(url).send(brew)).body.brewLog).toMatchObject({ expectedFinishMinSec: null, expectedFinishMaxSec: null });
    expect((await me.agent.post(url).send({ ...brew, expectedFinishMaxSec: 840 })).status).toBe(400);
  });

  it("stores the finish window set on setup for any timed brew, and PATCH can't change it", async () => {
    const { me, ws, beanId, brewerId, url } = await coldBrewSetup(null);
    const pourOver = (
      await me.agent.post(`/api/workspaces/${ws.id}/recipes`).send({
        name: "V60",
        brewerId,
        targetDoseGrams: 15,
        targetWaterGrams: 250,
        expectedFinishMinSec: 165,
        expectedFinishMaxSec: 195,
      })
    ).body.recipe;
    const saved = await me.agent.post(url).send({ beanId, recipeId: pourOver.id, actualDoseGrams: 15, actualWaterGrams: 250, actualTimeSec: 230, expectedFinishMinSec: 210, expectedFinishMaxSec: 240 });
    expect(saved.status).toBe(201);
    expect(saved.body.brewLog).toMatchObject({ expectedFinishMinSec: 210, expectedFinishMaxSec: 240, steepMinHours: null });
    const id = saved.body.brewLog.id as string;
    expect((await me.agent.patch(`${url}/${id}`).send({ expectedFinishMinSec: 100, expectedFinishMaxSec: 120 })).status).toBe(400);
    expect((await me.agent.get(`${url}/${id}`)).body.brewLog).toMatchObject({ expectedFinishMinSec: 210, expectedFinishMaxSec: 240 });
  });
});

