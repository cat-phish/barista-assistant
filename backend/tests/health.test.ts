import { afterEach, describe, expect, it, vi } from "vitest";
import { connection } from "../src/queue.js";
import { anonymous } from "./helpers.js";

// GET /health, the container's healthcheck: the database and Redis both answer.
describe("GET /health", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is ok with the database and Redis up", async () => {
    const res = await anonymous().get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "up", redis: "up" });
  });

  it("is 503 when Redis doesn't answer", async () => {
    vi.spyOn(connection, "ping").mockRejectedValue(new Error("Connection is closed."));
    const res = await anonymous().get("/health");
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "error", db: "up", redis: "down" });
  });
});
