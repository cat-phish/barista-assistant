import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QUICK_TASTES, type QuickTaste } from "@barista/shared/quickTastes";
import { brewLogs } from "@barista/shared/schema";
import { db } from "../src/db.js";
import { addMember, anonymous, newBean, newBrewLog, newUser, newWorkspace, type TestUser } from "./helpers.js";

// Turning Easy mode off (docs/api/auth.md §1 "Turning Easy mode off", F-EASY-MODE)
const COUNTS = "/api/auth/me/quick-tastes";
const OFF = "/api/auth/me/easy-mode/off";
const BLANK = { sweetness: null, acidity: null, body: null, bitterness: null, clarity: null };

async function setup() {
  const me = await newUser();
  const ws = await newWorkspace(me);
  const bean = await newBean(me, ws.id);
  await me.agent.patch("/api/auth/me/preferences").send({ easyMode: true, volumeUnit: "ml" });
  return { me, ws, bean, brew: (quickTastes: QuickTaste[], fields: Record<string, unknown> = {}) => newBrewLog(me, ws.id, bean, { quickTastes, ...fields }) };
}
const counts = async (user: TestUser) => (await user.agent.get(COUNTS)).body;
const easyMode = async (user: TestUser) => (await user.agent.get("/api/auth/me")).body.user.preferences.easyMode;
async function stored(id: string) {
  const [row] = await db
    .select({ quickTastes: brewLogs.quickTastes, sweetness: brewLogs.sweetness, acidity: brewLogs.acidity, body: brewLogs.body, bitterness: brewLogs.bitterness, clarity: brewLogs.clarity })
    .from(brewLogs)
    .where(eq(brewLogs.id, id));
  return row!;
}

afterEach(() => vi.restoreAllMocks());

describe("turning Easy mode off", () => {
  it("EASY-MODE-38, 39: fills the score for each quick taste and keeps the quick taste", async () => {
    const { me, brew } = await setup();
    const scores: Record<QuickTaste, Record<string, number>> = {
      just_right: {},
      too_sour: { acidity: 4 },
      not_sour_enough: { acidity: 2 },
      too_bitter: { bitterness: 4 },
      not_bitter_enough: { bitterness: 2 },
      too_sweet: { sweetness: 4 },
      not_sweet_enough: { sweetness: 2 },
      too_weak: { body: 2 },
      too_strong: { body: 4 },
    };
    const ids = new Map<QuickTaste, string>();
    for (const t of QUICK_TASTES) ids.set(t, await brew([t]));
    expect(await counts(me)).toEqual({ brews: 9, wouldChange: 8 }); // Just right fills nothing

    const res = await me.agent.post(OFF).send({ convert: true });
    expect(res.status).toBe(200);
    expect(res.body.preferences).toMatchObject({ easyMode: false, volumeUnit: "ml" });
    expect(await easyMode(me)).toBe(false);
    for (const [t, id] of ids) expect(await stored(id), t).toEqual({ ...BLANK, ...scores[t], quickTastes: [t] });
    expect(await counts(me)).toEqual({ brews: 9, wouldChange: 0 });
  });

  it("EASY-MODE-39: a typed score stays, and only the blank ones are filled", async () => {
    const { me, ws, bean, brew } = await setup();
    const mixed = await brew(["too_sour", "too_strong"], { body: 3 });
    const typed = await brew(["too_bitter"], { bitterness: 1 });
    const none = await newBrewLog(me, ws.id, bean);
    expect(await counts(me)).toEqual({ brews: 2, wouldChange: 1 });
    expect((await me.agent.post(OFF).send({ convert: true })).status).toBe(200);
    expect(await stored(mixed)).toEqual({ ...BLANK, acidity: 4, body: 3, quickTastes: ["too_sour", "too_strong"] });
    expect(await stored(typed)).toEqual({ ...BLANK, bitterness: 1, quickTastes: ["too_bitter"] });
    expect(await stored(none)).toEqual({ ...BLANK, quickTastes: null });
  });

  it("EASY-MODE-4, 37: without the conversion only the setting changes", async () => {
    const { me, brew } = await setup();
    const id = await brew(["too_sour"]);
    expect((await me.agent.post(OFF).send({ convert: false })).body.preferences.easyMode).toBe(false);
    expect(await easyMode(me)).toBe(false);
    expect(await stored(id)).toEqual({ ...BLANK, quickTastes: ["too_sour"] });
  });

  it("EASY-MODE-39: covers only the caller's brews, in every workspace where they can still log", async () => {
    const owner = await newUser();
    const { me, brew } = await setup();
    const own = await brew(["too_weak"]);
    const inWorkspace = async () => {
      const ws = await newWorkspace(owner);
      await addMember(owner, ws.id, me, "barista");
      const bean = await newBean(owner, ws.id);
      return { ws, mine: await newBrewLog(me, ws.id, bean, { quickTastes: ["too_weak"] }), theirs: await newBrewLog(owner, ws.id, bean, { quickTastes: ["too_weak"] }) };
    };
    const [barista, viewer, left] = [await inWorkspace(), await inWorkspace(), await inWorkspace()];
    expect((await owner.agent.patch(`/api/workspaces/${viewer.ws.id}/members/${me.id}`).send({ role: "viewer" })).status).toBe(200);
    expect((await owner.agent.delete(`/api/workspaces/${left.ws.id}/members/${me.id}`)).status).toBe(204);

    expect(await counts(me)).toEqual({ brews: 2, wouldChange: 2 });
    expect((await me.agent.post(OFF).send({ convert: true })).status).toBe(200);
    for (const id of [own, barista.mine]) expect((await stored(id)).body).toBe(2);
    for (const id of [viewer.mine, left.mine, barista.theirs, viewer.theirs, left.theirs]) expect((await stored(id)).body).toBeNull();
  });

  it("EASY-MODE-41: a failure halfway leaves the setting and the scores alone", async () => {
    const { me, brew } = await setup();
    const ids = [await brew(["too_sour"]), await brew(["too_strong"])];
    const real = db.transaction.bind(db);
    let written = 0;
    vi.spyOn(db, "transaction").mockImplementationOnce((run) =>
      real(async (tx) => {
        const update = tx.update.bind(tx);
        tx.update = ((table: Parameters<typeof update>[0]) => {
          if (table === brewLogs && ++written === 8) throw new Error("halfway"); // the last of the 8 scores
          return update(table);
        }) as typeof tx.update;
        return run(tx);
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await me.agent.post(OFF).send({ convert: true })).status).toBe(500);
    expect(written).toBe(8);
    expect(await easyMode(me)).toBe(true);
    for (const id of ids) expect(await stored(id)).toMatchObject(BLANK);
  });

  it("needs a signed-in person and a body that says whether to convert", async () => {
    const { me, brew } = await setup();
    const id = await brew(["too_sour"]);
    expect((await anonymous().get(COUNTS)).status).toBe(401);
    expect((await anonymous().post(OFF).send({ convert: true })).status).toBe(401);
    for (const body of [{}, { convert: "yes" }, { convert: true, userId: me.id }]) expect((await me.agent.post(OFF).send(body)).status).toBe(400);
    expect(await easyMode(me)).toBe(true);
    expect((await stored(id)).acidity).toBeNull();
  });
});
