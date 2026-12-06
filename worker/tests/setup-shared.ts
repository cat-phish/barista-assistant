// Runs for the shared (isolate: false) worker integration suite: keeps the
// imported DB pool and test-reset connections warm across files without mocks.
import { beforeEach, vi } from "vitest";
import { resetTestData } from "../../testing/db.js";
import { applyTestEnv, scrubOptionalEnv } from "../../testing/test-env.js";

applyTestEnv({ createPhotoDir: false });

beforeEach(async () => {
  vi.unstubAllEnvs();
  scrubOptionalEnv();
  await resetTestData();
});
