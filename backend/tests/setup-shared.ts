// Runs for the shared (isolate: false) backend integration suite: keeps the
// imported app, DB pool, and Redis connections warm across files so Express,
// Drizzle, Zod, and sharp are evaluated once per worker instead of 65 times.
import { beforeEach, vi } from "vitest";
import { resetTestData } from "../../testing/db.js";
import { applyTestEnv, scrubOptionalEnv } from "../../testing/test-env.js";

function applyDefaultTestLimits(): void {
  process.env.REGISTER_LIMIT_PER_HOUR = "10000";
  process.env.INVITE_LIMIT_PER_HOUR = "10000";
  process.env.HEAVY_IMPORT_LIMIT_PER_HOUR = "10000";
  process.env.TEST_SEND_LIMIT_PER_HOUR = "10000";
  process.env.PHOTO_UPLOAD_LIMIT_PER_HOUR = "10000";
  process.env.SONG_UPLOAD_LIMIT_PER_HOUR = "10000";
  process.env.AI_CHECK_LIMIT_PER_HOUR = "10000";
  process.env.CHAT_SUMMARY_LIMIT_PER_HOUR = "10000";
  process.env.AI_PREFS_UPDATE_LIMIT_PER_HOUR = "10000";
  process.env.MAX_OWNED_WORKSPACES = "10000";
  process.env.AI_DAILY_USER_UNITS = "100000";
  process.env.AI_DAILY_WORKSPACE_UNITS = "100000";
}

applyTestEnv();
applyDefaultTestLimits();

beforeEach(async () => {
  vi.unstubAllEnvs();
  scrubOptionalEnv();
  applyDefaultTestLimits();
  await resetTestData();
});
