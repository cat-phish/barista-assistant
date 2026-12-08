import { describe, expect, it, vi } from "vitest";
import { runRecapTick } from "../src/recapTick.js";

// The recap tick (docs/api/notifications.md §1b, "Recaps"): one part failing
// doesn't stop the others.
describe("runRecapTick", () => {
  const now = new Date("2026-12-07T08:00:00Z");

  it("still freezes and pushes Your Year in Coffee when the recaps throw", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const run = {
      recaps: vi.fn().mockRejectedValue(new Error("db gone")),
      freeze: vi.fn().mockResolvedValue({ frozen: 0, failed: 0 }),
      push: vi.fn().mockResolvedValue({ sent: 2, failed: 0 }),
    };
    expect(await runRecapTick(now, run)).toEqual({ sent: 2, failed: 1 });
    expect(run.freeze).toHaveBeenCalledWith(now);
    expect(run.push).toHaveBeenCalledWith(now);
  });

  it("still pushes when the freeze throws, and adds up what each part sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const run = {
      recaps: vi.fn().mockResolvedValue({ sent: 3, failed: 1 }),
      freeze: vi.fn().mockRejectedValue(new Error("freeze failed")),
      push: vi.fn().mockResolvedValue({ sent: 1, failed: 0 }),
    };
    expect(await runRecapTick(now, run)).toEqual({ sent: 4, failed: 2 });
  });
});
