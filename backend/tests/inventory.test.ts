import { describe, expect, it } from "vitest";
import { addMember, newBean, newBrewLog, newUser, newWorkspace, type TestUser } from "./helpers.js";

// docs/api/beans.md, "Inventory count"; F-INVENTORY.
async function setup() {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  const base = `/api/workspaces/${ws.id}`;
  const jar = (await owner.agent.post(`${base}/containers`).send({ name: "Atmos", weightGrams: 386.25 })).body.container.id as string;
  const beanOf = async (id: string, as: TestUser = owner) =>
    ((await as.agent.get(`${base}/beans`)).body.beans as Array<{ id: string; inventoryWeightGrams: number; containerId: string | null; lastCountedAt: string | null }>).find((b) => b.id === id)!;
  const count = (counts: unknown[], as: TestUser = owner) => as.agent.post(`${base}/inventory`).send({ counts });
  return { owner, ws, base, jar, beanOf, count };
}

describe("inventory count (docs/api/beans.md, Inventory count)", () => {
  it("INVENTORY-10, INVENTORY-12 sets stock to the rounded net and marks the bean counted", async () => {
    const { owner, ws, jar, beanOf, count } = await setup();
    const bean = await newBean(owner, ws.id, { inventoryWeightGrams: 650, containerId: jar });
    expect((await beanOf(bean)).lastCountedAt).toBeNull();
    const res = await count([{ beanId: bean, grossGrams: 1000.5 }]);
    expect(res.status).toBe(200);
    expect(res.body.beans).toHaveLength(1);
    const after = await beanOf(bean);
    expect(after.inventoryWeightGrams).toBe(614); // 1000.5 - 386.25 = 614.25
    expect(after.lastCountedAt).toEqual(expect.any(String));
  });

  it("INVENTORY-10 uses gross as net without a container, counts 0 g, and refuses the whole round when one is lighter than its container", async () => {
    const { owner, ws, jar, beanOf, count } = await setup();
    const bare = await newBean(owner, ws.id, { inventoryWeightGrams: 100 });
    const empty = await newBean(owner, ws.id, { beanName: "Empty", inventoryWeightGrams: 40, containerId: jar });
    const light = await newBean(owner, ws.id, { beanName: "Light", inventoryWeightGrams: 40, containerId: jar });

    const refused = await count([{ beanId: bare, grossGrams: 250 }, { beanId: light, grossGrams: 380 }]);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/Light: lighter than its container/);
    expect((await beanOf(bare)).inventoryWeightGrams).toBe(100); // all or nothing
    expect((await beanOf(bare)).lastCountedAt).toBeNull();

    expect((await count([{ beanId: bare, grossGrams: 250.4 }, { beanId: empty, grossGrams: 386.25 }])).status).toBe(200);
    expect((await beanOf(bare)).inventoryWeightGrams).toBe(250);
    const zero = await beanOf(empty);
    expect(zero.inventoryWeightGrams).toBe(0);
    expect(zero.lastCountedAt).toEqual(expect.any(String));
  });

  it("INVENTORY-12 Matches keeps stock, skipped beans are untouched, and a row can change the container", async () => {
    const { owner, ws, base, jar, beanOf, count } = await setup();
    const tin = (await owner.agent.post(`${base}/containers`).send({ name: "Tin", weightGrams: 100 })).body.container.id as string;
    const matched = await newBean(owner, ws.id, { inventoryWeightGrams: 300 });
    const moved = await newBean(owner, ws.id, { beanName: "Moved", inventoryWeightGrams: 300, containerId: jar });
    const skipped = await newBean(owner, ws.id, { beanName: "Skipped", inventoryWeightGrams: 120 });

    expect((await count([{ beanId: matched, matches: true }, { beanId: moved, containerId: tin, grossGrams: 350 }])).status).toBe(200);
    expect(await beanOf(matched)).toMatchObject({ inventoryWeightGrams: 300, lastCountedAt: expect.any(String) });
    expect(await beanOf(moved)).toMatchObject({ inventoryWeightGrams: 250, containerId: tin }); // weighed against the new container
    expect(await beanOf(skipped)).toMatchObject({ inventoryWeightGrams: 120, lastCountedAt: null });

    // No container: gross is net.
    expect((await count([{ beanId: moved, containerId: null, grossGrams: 200 }])).status).toBe(200);
    expect(await beanOf(moved)).toMatchObject({ inventoryWeightGrams: 200, containerId: null });
  });

  it("INVENTORY-12 validates rows", async () => {
    const { owner, ws, jar, count } = await setup();
    const bean = await newBean(owner, ws.id);
    for (const counts of [
      [],
      [{ beanId: bean }], // neither weighed nor matches
      [{ beanId: bean, grossGrams: 100, matches: true }], // both
      [{ beanId: bean, matches: false }],
      [{ beanId: bean, grossGrams: -1 }],
      [{ beanId: bean, grossGrams: 1.234 }],
      [{ beanId: bean, grossGrams: 100000 }],
      [{ beanId: bean, grossGrams: 10 }, { beanId: bean, matches: true }], // same bean twice
    ]) {
      expect((await count(counts)).status, JSON.stringify(counts)).toBe(400);
    }
    expect((await count([{ beanId: bean, containerId: jar, grossGrams: 400 }])).status).toBe(200);
  });

  it("INVENTORY-2 keeps an archived container the bean already has, but won't move a bean into one", async () => {
    const { owner, ws, base, jar, beanOf, count } = await setup();
    const bean = await newBean(owner, ws.id, { containerId: jar });
    const other = await newBean(owner, ws.id, { beanName: "Other" });
    expect((await owner.agent.patch(`${base}/containers/${jar}`).send({ archived: true })).status).toBe(200);
    expect((await count([{ beanId: bean, grossGrams: 500 }])).status).toBe(200);
    expect((await beanOf(bean)).inventoryWeightGrams).toBe(114); // archived container still counts in weighing
    const badMove = await count([{ beanId: other, containerId: jar, grossGrams: 500 }]);
    expect(badMove.status).toBe(400);
    expect(badMove.body.error).toContain("Other:");
  });

  it("INVENTORY-17 a brew after a count still subtracts; the count date stays", async () => {
    const { owner, ws, beanOf, count } = await setup();
    const bean = await newBean(owner, ws.id, { inventoryWeightGrams: 100 });
    expect((await count([{ beanId: bean, grossGrams: 200 }])).status).toBe(200);
    const counted = (await beanOf(bean)).lastCountedAt;
    await newBrewLog(owner, ws.id, bean); // 15 g dose
    expect(await beanOf(bean)).toMatchObject({ inventoryWeightGrams: 185, lastCountedAt: counted });
  });

  it("INVENTORY-16 editing stock by hand doesn't set the count date", async () => {
    const { owner, ws, base, beanOf } = await setup();
    const bean = await newBean(owner, ws.id, { inventoryWeightGrams: 100 });
    expect((await owner.agent.patch(`${base}/beans/${bean}`).send({ inventoryWeightGrams: 90 })).status).toBe(200);
    expect((await beanOf(bean)).lastCountedAt).toBeNull();
  });

  it("INVENTORY-18 lets baristas count, refuses viewers, and the last write wins", async () => {
    const { owner, ws, beanOf, count } = await setup();
    const barista = await newUser();
    const viewer = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    await addMember(owner, ws.id, viewer, "viewer");
    const bean = await newBean(owner, ws.id, { inventoryWeightGrams: 100 });
    expect((await count([{ beanId: bean, grossGrams: 50 }], viewer)).status).toBe(403);
    expect((await beanOf(bean)).inventoryWeightGrams).toBe(100);
    expect((await count([{ beanId: bean, grossGrams: 80 }], owner)).status).toBe(200);
    expect((await count([{ beanId: bean, grossGrams: 70 }], barista)).status).toBe(200);
    expect(await beanOf(bean, viewer)).toMatchObject({ inventoryWeightGrams: 70, lastCountedAt: expect.any(String) });
  });

  it("refuses another workspace's bean or container", async () => {
    const { owner, ws, count } = await setup();
    const bean = await newBean(owner, ws.id);
    const other = await setup();
    const foreignBean = await newBean(other.owner, other.ws.id);
    expect((await count([{ beanId: foreignBean, grossGrams: 100 }])).status).toBe(400);
    expect((await count([{ beanId: bean, containerId: other.jar, grossGrams: 500 }])).status).toBe(400);
  });
});
