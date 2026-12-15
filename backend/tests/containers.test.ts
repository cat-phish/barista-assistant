import { describe, expect, it } from "vitest";
import { addMember, newUser, newWorkspace } from "./helpers.js";

async function setup() {
  const owner = await newUser();
  const ws = await newWorkspace(owner);
  return { owner, ws, base: `/api/workspaces/${ws.id}/containers` };
}

const atmos = { name: "Fellow Atmos", weightGrams: 386.25 };

describe("containers (docs/api/containers.md §3i)", () => {
  it("INVENTORY-1 validates weight and enforces trimmed, case-insensitive names per workspace", async () => {
    const { owner, base } = await setup();
    const created = await owner.agent.post(base).send({ ...atmos, name: " Fellow Atmos " });
    expect(created.status).toBe(201);
    expect(created.body.container).toMatchObject({ ...atmos, archivedAt: null });
    expect((await owner.agent.post(base).send({ ...atmos, name: "fellow atmos" })).status).toBe(409);
    for (const weightGrams of [undefined, 0, -1, 1.234, 10000]) {
      expect((await owner.agent.post(base).send({ name: "Tin", weightGrams })).status).toBe(400);
    }
    for (const name of [" ", "x".repeat(101)]) {
      expect((await owner.agent.post(base).send({ ...atmos, name })).status).toBe(400);
    }
    const second = await owner.agent.post(base).send({ name: "Tin", weightGrams: 100 });
    expect(second.status).toBe(201);
    expect((await owner.agent.patch(`${base}/${second.body.container.id}`).send({ name: "fellow atmos" })).status).toBe(409);
    const other = await newWorkspace(owner);
    expect((await owner.agent.post(`/api/workspaces/${other.id}/containers`).send(atmos)).status).toBe(201);
  });

  it("INVENTORY-2, INVENTORY-4 edits, archives, restores and deletes an unused container", async () => {
    const { owner, base } = await setup();
    const created = await owner.agent.post(base).send(atmos);
    expect(created.status).toBe(201);
    const path = `${base}/${created.body.container.id}`;
    const updated = await owner.agent.patch(path).send({ name: " Jar ", weightGrams: 400, archived: true });
    expect(updated.status).toBe(200);
    expect(updated.body.container).toMatchObject({ name: "Jar", weightGrams: 400, archivedAt: expect.any(String) });
    expect((await owner.agent.get(base)).body.containers).toEqual([updated.body.container]);
    expect((await owner.agent.patch(path).send({ archived: false })).body.container.archivedAt).toBeNull();
    expect((await owner.agent.delete(path)).status).toBe(204);
    expect((await owner.agent.delete(path)).status).toBe(404);
    expect((await owner.agent.get(base)).body.containers).toEqual([]);
  });

  it("INVENTORY-3 allows baristas to write and confines all access to the workspace", async () => {
    const { owner, ws, base } = await setup();
    const barista = await newUser();
    const viewer = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    await addMember(owner, ws.id, viewer, "viewer");
    const created = await barista.agent.post(base).send(atmos);
    expect(created.status).toBe(201);
    const id = created.body.container.id as string;
    expect((await viewer.agent.get(base)).body.containers).toHaveLength(1);
    expect((await viewer.agent.post(base).send(atmos)).status).toBe(403);
    expect((await viewer.agent.patch(`${base}/${id}`).send({ archived: true })).status).toBe(403);
    expect((await viewer.agent.delete(`${base}/${id}`)).status).toBe(403);
    const other = await newWorkspace(owner);
    const otherBase = `/api/workspaces/${other.id}/containers`;
    expect((await owner.agent.get(otherBase)).body.containers).toEqual([]);
    expect((await owner.agent.patch(`${otherBase}/${id}`).send({ archived: true })).status).toBe(404);
    expect((await owner.agent.delete(`${otherBase}/${id}`)).status).toBe(404);
    expect((await (await newUser()).agent.get(base)).status).toBe(404);
    expect((await barista.agent.patch(`${base}/${id}`).send({ archived: true })).status).toBe(200);
    expect((await barista.agent.delete(`${base}/${id}`)).status).toBe(204);
  });

  it("INVENTORY-1 backs up and restores archived containers and accepts older backups", async () => {
    const { owner, ws, base } = await setup();
    const created = await owner.agent.post(base).send(atmos);
    expect(created.status).toBe(201);
    const archived = await owner.agent.patch(`${base}/${created.body.container.id}`).send({ archived: true });
    expect(archived.status).toBe(200);
    const backup = (await owner.agent.get(`/api/workspaces/${ws.id}/backup`)).body;
    expect(backup.tables.containers).toEqual([expect.objectContaining(archived.body.container)]);

    const invalid = { ...backup, tables: { ...backup.tables, containers: [{ ...backup.tables.containers[0], weightGrams: 0 }] } };
    const rejected = await owner.agent.post("/api/workspaces/restore").send({ name: "Invalid", slug: `${ws.slug}-invalid`, backup: invalid });
    expect(rejected.status).toBe(400);
    expect(rejected.body.error).toContain("containers[0].weightGrams");

    for (const legacy of [false, true]) {
      const file = legacy ? { ...backup, tables: { ...backup.tables, containers: undefined } } : backup;
      const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Restored", slug: `${ws.slug}-${legacy}`, backup: file });
      expect(restored.status, JSON.stringify(restored.body)).toBe(201);
      const listed = await owner.agent.get(`/api/workspaces/${restored.body.workspaceId}/containers`);
      expect(listed.body.containers).toEqual(legacy ? [] : [expect.objectContaining({ ...atmos, archivedAt: archived.body.container.archivedAt })]);
    }
  });

  it("INVENTORY-1 exports selected containers and imports by case-insensitive name", async () => {
    const { owner, ws, base } = await setup();
    const created = await owner.agent.post(base).send(atmos);
    expect(created.status).toBe(201);
    expect((await owner.agent.post(base).send({ name: "Tin", weightGrams: 100 })).status).toBe(201);

    const exported = await owner.agent.post(`/api/workspaces/${ws.id}/export`).send({ lists: ["containers"], ids: { containers: [created.body.container.id] } });
    expect(exported.status).toBe(200);
    expect(exported.body.tables.containers).toEqual([expect.objectContaining(atmos)]);

    const target = await newWorkspace(owner);
    const targetBase = `/api/workspaces/${target.id}`;
    const importFile = () => owner.agent.post(`${targetBase}/import`).send({ file: exported.body });
    expect((await owner.agent.post(`${targetBase}/containers`).send({ name: "fellow atmos", weightGrams: 100 })).status).toBe(201);
    expect((await importFile()).status).toBe(200);
    const listed = await owner.agent.get(`${targetBase}/containers`);
    expect(listed.body.containers).toEqual([expect.objectContaining({ name: "fellow atmos", weightGrams: 100 })]);
  });

  it("INVENTORY-1 keeps the copy of a 100-character container name within the limit", async () => {
    const { owner, ws, base } = await setup();
    const name = "x".repeat(100);
    expect((await owner.agent.post(base).send({ name, weightGrams: 100 })).status).toBe(201);
    const wsBase = `/api/workspaces/${ws.id}`;
    const exported = await owner.agent.post(`${wsBase}/export`).send({ lists: ["containers"] });
    expect(exported.status).toBe(200);
    const copied = await owner.agent.post(`${wsBase}/import`).send({ file: exported.body, duplicates: "copy" });
    expect(copied.status, JSON.stringify(copied.body)).toBe(200);
    const listed = await owner.agent.get(base);
    expect(listed.body.containers.map((c: { name: string }) => c.name)).toEqual(expect.arrayContaining([name, `${name.slice(0, 96)} (2)`]));
  });
});

describe("bean containers (docs/api/beans.md §4)", () => {
  const coffee = { roasterName: "Roaster", beanName: "Coffee", inventoryWeightGrams: 240 };

  it("INVENTORY-5, INVENTORY-8 scopes assignments and owner defaults and distinguishes null from omission", async () => {
    const { owner, ws, base } = await setup();
    const workspace = `/api/workspaces/${ws.id}`;
    const id = (await owner.agent.post(base).send(atmos)).body.container.id as string;
    const restingId = (await owner.agent.post(base).send({ ...atmos, name: "Resting tin" })).body.container.id as string;
    const other = await newWorkspace(owner);
    const otherId = (await owner.agent.post(`/api/workspaces/${other.id}/containers`).send(atmos)).body.container.id as string;
    const settings = (defaultContainers: Record<string, string | null>) => owner.agent.patch(`${workspace}/settings`).send({ defaultContainers });
    const create = (fields: Record<string, unknown> = {}) => owner.agent.post(`${workspace}/beans`).send({ ...coffee, ...fields });
    expect((await settings({ new: otherId })).status).toBe(400);
    const barista = await newUser();
    await addMember(owner, ws.id, barista, "barista");
    expect((await barista.agent.patch(`${workspace}/settings`).send({ defaultContainers: { new: id } })).status).toBe(403);
    expect((await settings({ new: id })).status).toBe(200);
    expect((await settings({ resting: restingId })).body.settings.defaultContainers).toMatchObject({ new: id, resting: restingId });
    expect((await settings({ resting: null })).body.settings.defaultContainers).toMatchObject({ new: id, resting: null });
    expect((await settings({ resting: restingId })).status).toBe(200);
    const bean = await create();
    expect(bean.status).toBe(201);
    expect(bean.body.bean.containerId).toBe(id);
    expect((await create({ restingUntil: "2026-12-25" })).body.bean.containerId).toBe(restingId);
    expect((await create({ containerId: null })).body.bean.containerId).toBeNull();
    expect((await create({ containerId: otherId })).status).toBe(400);
    const beanPath = `${workspace}/beans/${bean.body.bean.id}`;
    expect((await owner.agent.patch(beanPath).send({ containerId: otherId })).status).toBe(400);
    expect((await owner.agent.patch(`${base}/${id}`).send({ archived: true })).status).toBe(200);
    expect((await create()).body.bean.containerId).toBeNull();
    expect((await create({ containerId: id })).status).toBe(400);
    expect((await owner.agent.patch(beanPath).send({ containerId: id, notes: "Keep the tin" })).body.bean.containerId).toBe(id);
  });

  it("INVENTORY-6 saves container choices with state changes without adjusting stock", async () => {
    const { owner, ws, base } = await setup();
    const id = (await owner.agent.post(base).send(atmos)).body.container.id as string;
    const bean = await owner.agent.post(`/api/workspaces/${ws.id}/beans`).send(coffee);
    const path = `/api/workspaces/${ws.id}/beans/${bean.body.bean.id}`;
    const other = await newWorkspace(owner);
    const otherId = (await owner.agent.post(`/api/workspaces/${other.id}/containers`).send(atmos)).body.container.id as string;
    expect((await owner.agent.post(`${path}/freeze`).send({ containerId: otherId })).status).toBe(400);
    for (const [response, containerId] of [
      [await owner.agent.post(`${path}/freeze`).send({ containerId: id }), id],
      [await owner.agent.post(`${path}/thaw`).send({ containerId: null }), null],
      [await owner.agent.patch(path).send({ restingUntil: "2026-12-25", containerId: id }), id],
      [await owner.agent.patch(path).send({ restingUntil: null, containerId: null }), null],
    ] as const) {
      expect(response.status).toBe(200);
      expect(response.body.bean).toMatchObject({ containerId, inventoryWeightGrams: 240 });
    }
  });

  it("INVENTORY-4, INVENTORY-9 clears every use and remaps bean and default references on restore", async () => {
    const { owner, ws, base } = await setup();
    const path = `/api/workspaces/${ws.id}`;
    const id = (await owner.agent.post(base).send(atmos)).body.container.id as string;
    expect((await owner.agent.patch(`${path}/settings`).send({ defaultContainers: { new: id, frozen: id } })).status).toBe(200);
    expect((await owner.agent.post(`${path}/beans`).send(coffee)).status).toBe(201);
    expect((await owner.agent.get(`${base}/${id}/usage`)).body).toEqual({ beanCount: 1, defaultCount: 2 });
    const backup = (await owner.agent.get(`${path}/backup`)).body;
    const restored = await owner.agent.post("/api/workspaces/restore").send({ name: "Restored", slug: `${ws.slug}-restored`, backup });
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    const restoredPath = `/api/workspaces/${restored.body.workspaceId}`;
    const restoredId = (await owner.agent.get(`${restoredPath}/containers`)).body.containers[0].id as string;
    expect(restoredId).not.toBe(id);
    expect((await owner.agent.get(`${restoredPath}/beans`)).body.beans[0].containerId).toBe(restoredId);
    const defaultsOf = async (workspaceId: string) => {
      const { body } = await owner.agent.get("/api/workspaces");
      return body.workspaces.find((workspace: { id: string }) => workspace.id === workspaceId).settings.defaultContainers;
    };
    expect(await defaultsOf(restored.body.workspaceId)).toMatchObject({ new: restoredId, frozen: restoredId });
    const exported = await owner.agent.post(`${path}/export`).send({ lists: ["beans"] });
    expect(exported.status).toBe(200);
    expect(exported.body.tables.containers[0].id).toBe(id);
    expect(exported.body.workspace.settings.defaultContainers).toBeUndefined();
    expect((await owner.agent.post(`${restoredPath}/import`).send({ file: exported.body, duplicates: "copy" })).status).toBe(200);
    expect((await owner.agent.get(`${restoredPath}/beans`)).body.beans.map((bean: { containerId: string }) => bean.containerId)).toEqual([restoredId, restoredId]);
    expect((await owner.agent.delete(`${base}/${id}`)).status).toBe(409);
    expect((await owner.agent.delete(`${base}/${id}?confirm=1`)).status).toBe(204);
    expect((await owner.agent.get(`${path}/beans`)).body.beans[0].containerId).toBeNull();
    expect(await defaultsOf(ws.id)).toMatchObject({ new: null, frozen: null });
  });
});
