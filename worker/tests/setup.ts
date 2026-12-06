// Runs before each integration test file, before worker modules are imported
// (config.ts reads the environment at import time).
import { afterAll, beforeEach } from "vitest";
import { closeTestDb, resetTestData } from "../../testing/db.js";
import { applyTestEnv, cleanupTestPhotoDirs } from "../../testing/test-env.js";

applyTestEnv({ createPhotoDir: false });

beforeEach(async () => {
  await resetTestData();
});

afterAll(async () => {
  const { pool } = await import("../src/db.js");
  await Promise.allSettled([pool.end(), closeTestDb()]);
  cleanupTestPhotoDirs();
});
