import { describe, expect, it } from "vitest";
import { acknowledgementLost } from "../src/queue.js";

// Which errors mean "Redis may have taken the job", so enqueue looks it up.
describe("acknowledgementLost", () => {
  it.each([
    new Error("Connection is closed."),
    new Error("Reached the max retries per request limit (which is 1). Refer to \"maxRetriesPerRequest\" option for details."),
    new Error("Socket closed unexpectedly"),
    new Error("read ECONNRESET"),
    new Error("connect ECONNREFUSED 127.0.0.1:6379"),
    new Error("connect ETIMEDOUT"),
  ])("matches %s", (err) => {
    expect(acknowledgementLost(err)).toBe(true);
  });

  it.each([
    new Error("OOM command not allowed when used memory > 'maxmemory'."),
    new Error("NOAUTH Authentication required."),
    new Error("READONLY You can't write against a read only replica."),
    new Error("Command timed out"),
    new Error("Command aborted due to connection close"),
  ])("does not match %s", (err) => {
    expect(acknowledgementLost(err)).toBe(false);
  });
});
