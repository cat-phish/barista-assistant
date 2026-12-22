import { defineConfig } from "vitest/config";

// Files that use vi.mock() or vi.hoisted() env overrides (e.g. custom rate
// limits or DNS/push mocks) run in their own isolated module graph.
const ISOLATED_FILES = [
  "tests/account-settings.test.ts",
  "tests/notifications.test.ts",
  "tests/sec-boundaries.test.ts",
  "tests/sec-invite-rate.test.ts",
  "tests/sec-lows.test.ts",
  "tests/sec-register-rate.test.ts",
  "tests/sec-session4b.test.ts",
  "tests/sec-workspace-cap.test.ts",
  "tests/web-push.test.ts",
];

// Needs the db and redis containers running (docker compose up -d db redis)
// and the test database created once (npm run test:db:create).
export default defineConfig({
  test: {
    globalSetup: ["../testing/global-setup.ts"],
    // One shared test database, so files run one at a time.
    fileParallelism: false,
    testTimeout: 15000,
    projects: [
      {
        test: {
          name: "shared",
          include: ["tests/**/*.test.ts"],
          exclude: ISOLATED_FILES,
          setupFiles: ["./tests/setup-shared.ts"],
          isolate: false,
          fileParallelism: false,
        },
      },
      {
        test: {
          name: "isolated",
          include: ISOLATED_FILES,
          setupFiles: ["./tests/setup.ts"],
          isolate: true,
          fileParallelism: false,
        },
      },
    ],
  },
});
