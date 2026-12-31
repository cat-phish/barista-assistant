import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { users } from "@barista/shared/schema";
import { db } from "../src/db.js";
import { anonymous, newUser, type TestUser } from "./helpers.js";

// Deterministic DNS for the channel servers below (the outbound check resolves them).
vi.mock("node:dns/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:dns/promises")>();
  const KNOWN: Record<string, Array<{ address: string; family: 4 | 6 }>> = {
    "ntfy.sh": [{ address: "93.184.216.34", family: 4 }],
    "gotify.example": [{ address: "93.184.216.34", family: 4 }],
    "discord.com": [{ address: "93.184.216.34", family: 4 }],
    "inside.example": [{ address: "10.0.0.5", family: 4 }],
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

// docs/api/auth.md §1 "Account settings", F-SETTINGS-BACKUP
const EXPORT = "/api/auth/me/settings/export";
const IMPORT = "/api/auth/me/settings/import";
const CHANNELS = "/api/auth/me/notifications";
const ALL = ["preferences", "aiPrompt", "aiPreferences", "research", "chatLimits", "notificationChannels"];

const DISCORD_URL = "https://discord.com/api/webhooks/1/fake-part-9999";
const NTFY_TOKEN = "fake-ntfy-token-5678";
const TELEGRAM_TOKEN = "123456:ABCDEFGHIJ0123456789xyz";
const FINDING = { id: "0badf00d", title: "Bloom", text: "Longer bloom tastes sweeter.", levers: ["bloom"], evidence: "own", scope: "any", source: null, mode: "off", createdAt: "2026-12-01T08:00:00.000Z" };

function accountFile(sections: Record<string, unknown> = {}): Record<string, unknown> {
  return { format: "barista-account", version: 1, exportedAt: "2026-12-21T08:00:00.000Z", ...sections };
}

async function stored(user: TestUser) {
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  return row!;
}

async function channels(user: TestUser): Promise<Array<{ kind: string; enabled: boolean; config: Record<string, string | null> }>> {
  return (await user.agent.get(CHANNELS)).body.channels;
}

describe("account settings export (SETTINGS-BACKUP-7 to -9)", () => {
  it("SETTINGS-BACKUP-8: the file has six sections for the caller only", async () => {
    const me = await newUser();
    const other = await newUser();
    await me.agent.patch("/api/auth/me/preferences").send({ volumeUnit: "fl_oz" });
    await me.agent.put("/api/auth/me/ai-prompt").send({ instructions: "Be brief.", overrides: {} });
    await other.agent.patch("/api/auth/me/preferences").send({ theme: "dark" });
    await other.agent.put(`${CHANNELS}/discord`).send({ config: { url: DISCORD_URL } });

    const res = await me.agent.get(EXPORT);
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="barista-account-.*\.json"/);
    const file = res.body as Record<string, unknown>;
    expect(Object.keys(file).sort()).toEqual(["exportedAt", "format", "version", ...ALL].sort());
    expect(file).toMatchObject({ format: "barista-account", version: 1, preferences: { volumeUnit: "fl_oz" }, aiPrompt: { instructions: "Be brief." }, aiPreferences: null, research: null, chatLimits: null, notificationChannels: [] });
    expect(file.preferences).not.toHaveProperty("theme");
    expect((await anonymous().get(EXPORT)).status).toBe(401);
  });

  it("SETTINGS-BACKUP-9: every secret field is blank", async () => {
    const me = await newUser();
    await me.agent.put(`${CHANNELS}/ntfy`).send({ config: { topic: "my-coffee", token: NTFY_TOKEN } });
    await me.agent.put(`${CHANNELS}/discord`).send({ enabled: false, config: { url: DISCORD_URL } });
    await me.agent.put(`${CHANNELS}/telegram`).send({ config: { botToken: TELEGRAM_TOKEN, chatId: "42" } });

    const res = await me.agent.get(EXPORT);
    expect(res.body.notificationChannels).toEqual([
      { kind: "ntfy", enabled: true, config: { server: "https://ntfy.sh", topic: "my-coffee", token: "" } },
      { kind: "discord", enabled: false, config: { url: "" } },
      { kind: "telegram", enabled: true, config: { botToken: "", chatId: "42" } },
    ]);
    for (const secret of [NTFY_TOKEN, DISCORD_URL, TELEGRAM_TOKEN]) expect(res.text).not.toContain(secret);
  });

  it("SETTINGS-BACKUP-9/-12: an ntfy channel without a token round-trips as null, not as a blanked secret", async () => {
    const me = await newUser();
    await me.agent.put(`${CHANNELS}/ntfy`).send({ config: { topic: "open-topic" } });
    const file = (await me.agent.get(EXPORT)).body;
    expect(file.notificationChannels).toEqual([{ kind: "ntfy", enabled: true, config: { server: "https://ntfy.sh", topic: "open-topic", token: null } }]);

    const other = await newUser();
    expect((await other.agent.post(IMPORT).send({ file, sections: ["notificationChannels"] })).status).toBe(200);
    expect((await channels(other))[0]!.config).toEqual({ server: "https://ntfy.sh", topic: "open-topic", token: null });
  });
});

describe("account settings import (SETTINGS-BACKUP-11 to -15)", () => {
  it("EASY-MODE-1, 3: Easy mode goes with the file", async () => {
    const me = await newUser();
    const other = await newUser();
    await me.agent.patch("/api/auth/me/preferences").send({ easyMode: true, easyEspressoBy: "volume" });
    const file = (await me.agent.get(EXPORT)).body;
    expect(file.preferences).toEqual({ easyMode: true, easyEspressoBy: "volume" });
    expect((await other.agent.post(IMPORT).send({ file, sections: ["preferences"] })).body.preferences).toMatchObject({ easyMode: true, easyEspressoBy: "volume" });
  });

  it("SETTINGS-BACKUP-11: a ticked section replaces the current one; an unticked one stays", async () => {
    const me = await newUser();
    await me.agent.patch("/api/auth/me/preferences").send({ volumeUnit: "ml", theme: "dark" });
    await me.agent.put("/api/auth/me/ai-prompt").send({ instructions: "Keep me.", overrides: {} });
    const file = accountFile({
      preferences: { temperatureUnit: "f" },
      aiPrompt: { instructions: "From the file.", overrides: {} },
      aiPreferences: { learn: "manual", apply: "propose", items: [{ id: "p1", text: "Likes fruity", basis: 3, source: "ai", updatedAt: "2026-12-01T08:00:00.000Z" }], proposals: [], through: {}, usage: { runs: 1, promptTokens: 10, completionTokens: 5 } },
      research: { settings: {}, own: [FINDING], seenVersion: null },
      chatLimits: { maxBytes: null, maxDays: 30, periodMaxBrews: null },
    });

    const res = await me.agent.post(IMPORT).send({ file, sections: ["preferences", "aiPreferences", "research", "chatLimits"] });
    expect(res.status).toBe(200);
    expect(res.body.preferences).toMatchObject({ temperatureUnit: "f", volumeUnit: "fl_oz", theme: "system" }); // not merged key by key
    expect(res.body.channels).toEqual([]);
    const row = await stored(me);
    expect(row.preferences).toEqual({ temperatureUnit: "f" });
    expect(row.aiPrompt?.instructions).toBe("Keep me."); // not ticked
    expect(row.aiPreferences).toMatchObject({ learn: "manual", items: [{ id: "p1", text: "Likes fruity" }] });
    expect(row.research).toMatchObject({ own: [{ id: "0badf00d", title: "Bloom" }] });
    expect(row.chatLimits).toEqual({ maxBytes: null, maxDays: 30, periodMaxBrews: null });

    // A null section clears it.
    expect((await me.agent.post(IMPORT).send({ file: accountFile({ aiPrompt: null }), sections: ["aiPrompt"] })).status).toBe(200);
    expect((await stored(me)).aiPrompt).toBeNull();
  });

  it("SETTINGS-BACKUP-12: channels come back disabled with secrets blank; same kind replaced, other kinds kept", async () => {
    const me = await newUser();
    await me.agent.put(`${CHANNELS}/discord`).send({ config: { url: DISCORD_URL } });
    await me.agent.put(`${CHANNELS}/ntfy`).send({ config: { topic: "old-topic", token: NTFY_TOKEN } });
    const file = accountFile({
      notificationChannels: [
        { kind: "ntfy", enabled: true, config: { server: "https://ntfy.sh", topic: "new-topic", token: "" } },
        { kind: "telegram", enabled: true, config: { botToken: "", chatId: "42" } },
      ],
    });

    const res = await me.agent.post(IMPORT).send({ file, sections: ["notificationChannels"] });
    expect(res.status).toBe(200);
    const list = await channels(me);
    expect(res.body.channels).toEqual(list);
    expect(list.map((c) => [c.kind, c.enabled])).toEqual([["ntfy", false], ["discord", true], ["telegram", false]]);
    expect(list[0]!.config).toEqual({ server: "https://ntfy.sh", topic: "new-topic", token: "" }); // blank, so the page asks for it
    expect(list[1]!.config.url).toBe("••••9999"); // kept as it was
    expect(list[2]!.config).toEqual({ botToken: "", chatId: "42" }); // blank, so the page asks for it

    // Turning one on needs the secret again.
    expect((await me.agent.put(`${CHANNELS}/telegram`).send({ enabled: true, config: { botToken: "", chatId: "42" } })).status).toBe(400);
    expect((await me.agent.put(`${CHANNELS}/telegram`).send({ enabled: true, config: { botToken: TELEGRAM_TOKEN, chatId: "42" } })).status).toBe(200);
  });

  it("SETTINGS-BACKUP-12: a channel with a secret filled in, a duplicate kind or a server inside the network is refused", async () => {
    const me = await newUser();
    const bad: Array<[unknown[], string]> = [
      [[{ kind: "discord", enabled: false, config: { url: DISCORD_URL } }], "account.notificationChannels[0].config.url"],
      [[{ kind: "ntfy", enabled: false, config: { topic: "a", token: "" } }, { kind: "ntfy", enabled: false, config: { topic: "b", token: "" } }], "account.notificationChannels: one channel per kind"],
      [[{ kind: "gotify", enabled: false, config: { server: "https://inside.example", appToken: "" } }], "account.notificationChannels[0]"],
      [[{ kind: "fax", enabled: false, config: {} }], "account.notificationChannels[0].kind"],
    ];
    for (const [list, error] of bad) {
      const res = await me.agent.post(IMPORT).send({ file: accountFile({ notificationChannels: list }), sections: ["notificationChannels"] });
      expect([res.status, res.body.error], JSON.stringify(list)).toEqual([400, expect.stringContaining(error)]);
    }
    expect(await channels(me)).toEqual([]);
  });

  it("SETTINGS-BACKUP-13: a newer version or an unknown preference key is refused with nothing changed", async () => {
    const me = await newUser();
    await me.agent.patch("/api/auth/me/preferences").send({ volumeUnit: "fl_oz" });

    const newer = await me.agent.post(IMPORT).send({ file: { ...accountFile({ preferences: {} }), version: 2 }, sections: ["preferences"] });
    expect([newer.status, newer.body.error]).toEqual([400, "account.version: made by a newer version of the app; update this server first"]);

    const unknown = await me.agent.post(IMPORT).send({ file: accountFile({ preferences: { theme: "dark", espressoMode: true } }), sections: ["preferences"] });
    expect([unknown.status, unknown.body.error]).toEqual([400, expect.stringMatching(/^account\.preferences: .*espressoMode/)]);

    const notAccount = await me.agent.post(IMPORT).send({ file: { format: "barista-backup", version: 7 }, sections: ["preferences"] });
    expect([notAccount.status, notAccount.body.error]).toEqual([400, "account.format: not an account settings file"]);

    const missing = await me.agent.post(IMPORT).send({ file: accountFile({ aiPrompt: null }), sections: ["preferences"] });
    expect([missing.status, missing.body.error]).toEqual([400, "account.preferences: not in the file"]);

    expect((await me.agent.post(IMPORT).send({ file: accountFile(), sections: ["everything"] })).status).toBe(400);
    expect((await me.agent.post(IMPORT).send({ file: accountFile(), sections: [] })).status).toBe(400);
    expect((await stored(me)).preferences).toEqual({ volumeUnit: "fl_oz" });
  });

  it("SETTINGS-BACKUP-13: learned preferences the worker couldn't read are refused", async () => {
    const me = await newUser();
    const item = { id: "p1", text: "Likes fruity", basis: 3, source: "ai", updatedAt: "2026-12-01T08:00:00.000Z" };
    const prefs = { learn: "auto", apply: "propose", items: [item], proposals: [], through: {}, usage: { runs: 0, promptTokens: 0, completionTokens: 0 } };
    const bad: Array<[Record<string, unknown>, string]> = [
      [{ through: { "ws-1": "last tuesday" } }, "account.aiPreferences.through.ws-1"],
      [{ items: [item, item] }, "account.aiPreferences.items: duplicate ids"],
      [{ items: [{ ...item, basis: 1000 }] }, "account.aiPreferences.items[0].basis"],
      [{ proposals: [{ id: "q1", change: "add", targetId: null, text: "x", basis: 1, why: "w".repeat(201), createdAt: item.updatedAt }] }, "account.aiPreferences.proposals[0].why"],
    ];
    for (const [change, error] of bad) {
      const res = await me.agent.post(IMPORT).send({ file: accountFile({ aiPreferences: { ...prefs, ...change } }), sections: ["aiPreferences"] });
      expect([res.status, res.body.error], error).toEqual([400, expect.stringContaining(error)]);
    }
    expect((await stored(me)).aiPreferences).toBeNull();
  });

  it("SETTINGS-BACKUP-14: old recap keys are upgraded before checking", async () => {
    const me = await newUser();
    const res = await me.agent.post(IMPORT).send({ file: accountFile({ preferences: { recaps: true, recapPeriods: "weekly", theme: "dark" } }), sections: ["preferences"] });
    expect(res.status).toBe(200);
    const prefs = (await stored(me)).preferences as Record<string, unknown>;
    expect(prefs).not.toHaveProperty("recaps");
    expect(prefs).toMatchObject({ theme: "dark", recapBanners: { weekly: true, monthly: false } });
  });

  it("SETTINGS-BACKUP-15: a file that fails any check changes nothing", async () => {
    const me = await newUser();
    await me.agent.patch("/api/auth/me/preferences").send({ volumeUnit: "fl_oz" });
    await me.agent.put(`${CHANNELS}/discord`).send({ config: { url: DISCORD_URL } });
    const file = accountFile({
      preferences: { theme: "dark" },
      notificationChannels: [{ kind: "discord", enabled: false, config: { url: "" } }],
      chatLimits: { maxBytes: 1, maxDays: null }, // under the 1024 minimum
    });
    const res = await me.agent.post(IMPORT).send({ file, sections: ["preferences", "notificationChannels", "chatLimits"] });
    expect([res.status, res.body.error]).toEqual([400, expect.stringMatching(/^account\.chatLimits\.maxBytes: /)]);
    expect((await stored(me)).preferences).toEqual({ volumeUnit: "fl_oz" });
    expect((await channels(me)).map((c) => [c.kind, c.enabled])).toEqual([["discord", true]]);
  });

  it("an export imports back as it was", async () => {
    const me = await newUser();
    await me.agent.patch("/api/auth/me/preferences").send({ volumeUnit: "fl_oz", quickEntry: { fields: [], nudges: [], brewers: {}, recipes: {} } });
    await me.agent.put(`${CHANNELS}/ntfy`).send({ config: { topic: "my-coffee", token: NTFY_TOKEN } });
    const file = (await me.agent.get(EXPORT)).body;
    const res = await me.agent.post(IMPORT).send({ file, sections: ALL });
    expect(res.status).toBe(200);
    expect((await me.agent.get(EXPORT)).body).toMatchObject({ ...file, exportedAt: expect.any(String), notificationChannels: [{ ...file.notificationChannels[0], enabled: false }] });
  });

  it("refuses a file over 1 MB with 413, and rate-limits imports with 429 (SEC-61)", async () => {
    const me = await newUser();
    const big = await me.agent.post(IMPORT).send({ file: accountFile({ aiPrompt: { instructions: "x".repeat(1024 * 1024), overrides: {} } }), sections: ["aiPrompt"] });
    expect(big.status).toBe(413);

    const prev = process.env.HEAVY_IMPORT_LIMIT_PER_HOUR;
    process.env.HEAVY_IMPORT_LIMIT_PER_HOUR = "1";
    try {
      const other = await newUser();
      expect((await other.agent.post(IMPORT).send({ file: {}, sections: ["aiPrompt"] })).status).toBe(400);
      expect((await other.agent.post(IMPORT).send({ file: {}, sections: ["aiPrompt"] })).status).toBe(429);
    } finally {
      if (prev === undefined) delete process.env.HEAVY_IMPORT_LIMIT_PER_HOUR;
      else process.env.HEAVY_IMPORT_LIMIT_PER_HOUR = prev;
    }
  });
});
