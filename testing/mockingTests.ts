// Test files under `testsDir` that call vi.mock(). A mock leaks into every
// file that shares its module graph, so the vitest configs isolate these
// without anyone having to list them.
import { readdirSync, readFileSync } from "node:fs";

export function mockingTests(testsDir: URL): string[] {
  return readdirSync(testsDir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".test.ts") && readFileSync(new URL(f, testsDir), "utf8").includes("vi.mock("))
    .map((f) => `tests/${f.replaceAll("\\", "/")}`)
    .sort();
}
