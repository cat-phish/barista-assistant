import { existsSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { avatarPath } from "../src/photos.js";
import { AVATAR_MAX_EDGE } from "../src/routes/chatAvatar.js";
import { newUser } from "./helpers.js";

// docs/api/auth.md §1, chatName and "Chat avatar"
const path = "/api/auth/me/chat-avatar";
const png = (size: number) => sharp({ create: { width: size, height: size, channels: 3, background: "#7a4b2a" } }).png().toBuffer();

describe("Chat name (docs/api/auth.md §1)", () => {
  it("is cleaned, blank is null, and over 40 characters is refused", async () => {
    const me = await newUser("chatname");
    expect((await me.agent.get("/api/auth/me")).body.user.preferences.chatName).toBeNull();
    const set = await me.agent.patch("/api/auth/me/preferences").send({ chatName: "  Bo\u0007  the​   bean " });
    expect(set.status).toBe(200);
    expect((await me.agent.get("/api/auth/me")).body.user.preferences.chatName).toBe("Bo the bean");
    await me.agent.patch("/api/auth/me/preferences").send({ chatName: "   " });
    expect((await me.agent.get("/api/auth/me")).body.user.preferences.chatName).toBeNull();
    expect((await me.agent.patch("/api/auth/me/preferences").send({ chatName: "x".repeat(41) })).status).toBe(400);
    expect((await me.agent.patch("/api/auth/me/preferences").send({ chatName: "x".repeat(40) })).status).toBe(200);
  });
});

describe("Chat avatar (docs/api/auth.md §1)", () => {
  it("re-encodes to a small WebP, serves it to its owner only, and removes", async () => {
    const me = await newUser("avatar");
    const put = await me.agent.put(path).set("content-type", "image/png").send(await png(800));
    expect(put.status).toBe(200);
    expect(existsSync(avatarPath(me.id))).toBe(true);
    const meRes = await me.agent.get("/api/auth/me");
    expect(meRes.body.user.chatAvatar).toEqual({ uploadedAt: put.body.chatAvatar.uploadedAt });

    const get = await me.agent.get(path).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(get.status).toBe(200);
    expect(get.headers["content-type"]).toBe("image/webp");
    expect(get.headers["x-content-type-options"]).toBe("nosniff");
    expect(get.headers["content-security-policy"]).toBe("sandbox; default-src 'none'");
    const meta = await sharp(get.body as Buffer).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(AVATAR_MAX_EDGE);

    const other = await newUser("avatar");
    expect((await other.agent.get(path)).status).toBe(404); // only ever your own

    expect((await me.agent.delete(path)).status).toBe(204);
    expect(existsSync(avatarPath(me.id))).toBe(false);
    expect((await me.agent.get(path)).status).toBe(404);
    expect((await me.agent.get("/api/auth/me")).body.user.chatAvatar).toBeNull();
  });

  it("refuses what isn't an image", async () => {
    const me = await newUser("avatar");
    const res = await me.agent.put(path).set("content-type", "image/png").send(Buffer.from("<!doctype html><script>alert(1)</script>"));
    expect(res.status).toBe(415);
    expect(existsSync(avatarPath(me.id))).toBe(false);
  });

  it("goes with the account", async () => {
    const me = await newUser("avatar");
    await me.agent.put(path).set("content-type", "image/png").send(await png(64));
    expect((await me.agent.delete("/api/auth/me").send({ password: me.password })).status).toBe(204);
    expect(existsSync(avatarPath(me.id))).toBe(false);
  });
});
