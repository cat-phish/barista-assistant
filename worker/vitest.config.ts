import { defineConfig } from "vitest/config";
import { mockingTests } from "../testing/mockingTests.js";

// Pure in-memory unit tests that never touch MariaDB or Redis.
const PURE_UNIT = [
  "tests/aiDetails.test.ts",
  "tests/anthropic.test.ts",
  "tests/chatGrind.test.ts",
  "tests/composeParity.test.ts",
  "tests/evalRatio.test.ts",
  "tests/grindDial.test.ts",
  "tests/grinderWeb.test.ts",
  "tests/label.test.ts",
  "tests/labelWeb.test.ts",
  "tests/llm.test.ts",
  "tests/localDate.test.ts",
  "tests/recipeChecks.test.ts",
  "tests/roastAge.test.ts",
];
// Pure unit tests that use vi.mock() and need module isolation.
const PURE_UNIT_ISOLATED = ["tests/aiCheck.test.ts"];
// Integration tests that use vi.mock() and need their own isolated module
// graph: found by mockingTests, so a new one needs no entry here.
const INTEGRATION_ISOLATED = mockingTests(new URL("tests/", import.meta.url)).filter(
  (f) => !PURE_UNIT.includes(f) && !PURE_UNIT_ISOLATED.includes(f),
);

// On each project that needs it, not the root, where it would run for the unit projects too.
const DB_SETUP = ["../testing/global-setup.ts"];

// Integration tests need the db and redis containers running
// (docker compose up -d db redis) and the test database created once
// (npm run test:db:create).
export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 15000,
    projects: [
      {
        test: {
          name: "unit",
          include: PURE_UNIT,
          setupFiles: ["./tests/setup-unit.ts"],
          isolate: false,
          fileParallelism: true,
          sequence: { groupOrder: 0 },
        },
      },
      {
        test: {
          name: "unit-isolated",
          include: PURE_UNIT_ISOLATED,
          setupFiles: ["./tests/setup-unit.ts"],
          isolate: true,
          fileParallelism: true,
          sequence: { groupOrder: 0 },
        },
      },
      {
        test: {
          name: "integration-shared",
          include: ["tests/**/*.test.ts"],
          exclude: [...PURE_UNIT, ...PURE_UNIT_ISOLATED, ...INTEGRATION_ISOLATED],
          globalSetup: DB_SETUP,
          setupFiles: ["./tests/setup-shared.ts"],
          isolate: false,
          fileParallelism: false,
          sequence: { groupOrder: 1 },
        },
      },
      {
        test: {
          name: "integration",
          include: INTEGRATION_ISOLATED,
          globalSetup: DB_SETUP,
          setupFiles: ["./tests/setup.ts"],
          isolate: true,
          fileParallelism: false,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
