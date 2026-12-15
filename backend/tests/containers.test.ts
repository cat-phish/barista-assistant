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
