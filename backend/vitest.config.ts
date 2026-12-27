import { defineConfig } from "vitest/config";
import { mockingTests } from "../testing/mockingTests.js";

// Files that use vi.hoisted() env overrides (e.g. custom rate limits) run in
// their own isolated module graph, and so does every file that calls
// vi.mock() (found by mockingTests, so it needs no entry here).
const ENV_OVERRIDE_FILES = [
  "tests/account-settings.test.ts",
  "tests/sec-boundaries.test.ts",
  "tests/sec-invite-rate.test.ts",
  "tests/sec-lows.test.ts",
  "tests/sec-register-rate.test.ts",
  "tests/sec-session4b.test.ts",
  "tests/sec-workspace-cap.test.ts",
];
const ISOLATED_FILES = [...new Set([...ENV_OVERRIDE_FILES, ...mockingTests(new URL("tests/", import.meta.url))])];

// Static checks that never touch the database: they run without DATABASE_URL
// or the containers (npx vitest run --project guard).
const GUARD_FILES = ["tests/settings-backup-guard.test.ts"];
// On each project that needs it, not the root, where it would run for guard too.
const DB_SETUP = ["../testing/global-setup.ts"];

// The other projects need the db and redis containers running (docker compose up -d db redis)
// and the test database created once (npm run test:db:create).
export default defineConfig({
  test: {
    // One shared test database, so files run one at a time.
    fileParallelism: false,
    testTimeout: 15000,
    projects: [
      { test: { name: "guard", include: GUARD_FILES } },
      {
        test: {
          name: "shared",
          include: ["tests/**/*.test.ts"],
          exclude: [...ISOLATED_FILES, ...GUARD_FILES],
          globalSetup: DB_SETUP,
          setupFiles: ["./tests/setup-shared.ts"],
          isolate: false,
          fileParallelism: false,
        },
      },
      {
        test: {
          name: "isolated",
          include: ISOLATED_FILES,
          globalSetup: DB_SETUP,
          setupFiles: ["./tests/setup.ts"],
          isolate: true,
          fileParallelism: false,
        },
      },
    ],
  },
});
