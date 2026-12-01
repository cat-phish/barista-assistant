import { describe, expect, it } from "vitest";
import { direction, passes } from "../src/evalRatio.js";

describe("ratio direction eval scoring (worker/src/evalRatio.ts)", () => {
  it("reads a route's ratio against the batch", () => {
    expect(direction(null, 16)).toBe("same");
    expect(direction(16.1, 16)).toBe("same"); // within 1%
    expect(direction(17, 16)).toBe("longer");
    expect(direction(1.8, 2)).toBe("shorter");
  });
  it("applies each rule", () => {
    expect(passes("forbidLonger", ["same", "shorter"])).toBe(true);
    expect(passes("forbidLonger", ["same", "longer"])).toBe(false);
    expect(passes("forbidShorter", ["longer"])).toBe(true);
    expect(passes("wantLonger", ["same", "same"])).toBe(false);
    expect(passes("wantLonger", ["same", "longer"])).toBe(true);
    expect(passes("noChange", ["same", "same"])).toBe(true);
    expect(passes("noChange", ["same", "shorter"])).toBe(false);
  });
});
