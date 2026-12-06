// ALLOW_REGISTRATION=invite: sign-up only for an email with a pending invite
// and email verification required (docs/api/auth.md §1, S6).
import { users } from "@barista/shared/schema";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { validateAuthConfig } from "../src/config.js";
import { db } from "../src/db.js";
import { newUser, newWorkspace } from "./helpers.js";

afterEach(() => vi.unstubAllEnvs());
const PASSWORD = "correct-horse-battery";

describe("invite-only registration", () => {
  it("requires EMAIL_VERIFICATION=true (S6)", async () => {
    vi.stubEnv("ALLOW_REGISTRATION", "invite");
    vi.stubEnv("EMAIL_VERIFICATION", "false");
    expect(() => validateAuthConfig()).toThrow(/EMAIL_VERIFICATION=true/);
    expect((await request(app).post("/api/auth/register").send({ email: "stranger@example.com", password: PASSWORD })).status).toBe(503);
  });

  it("reports itself, returns uniform 202 for strangers without creating accounts, and registers invited emails unverified", async () => {
    const owner = await newUser(); // before the switch: helpers sign up
    const ws = await newWorkspace(owner);
    vi.stubEnv("ALLOW_REGISTRATION", "invite");
    vi.stubEnv("EMAIL_VERIFICATION", "true");
    vi.stubEnv("SMTP_HOST", "localhost");
    vi.stubEnv("MAIL_FROM", "noreply@example.com");
    vi.stubEnv("APP_URL", "https://example.com");
    expect(() => validateAuthConfig()).not.toThrow();

    const status = (await request(app).get("/api/auth/registration")).body;
    expect(status).toMatchObject({ open: true, inviteOnly: true, emailVerification: true });

    // Stranger gets uniform 202 (no invite-existence oracle) and no user is created.
    const stranger = await request(app).post("/api/auth/register").send({ email: "stranger@example.com", password: PASSWORD });
    expect(stranger.status).toBe(202);
    expect(stranger.body).toEqual({ pending: true });
    expect(await db.select({ id: users.id }).from(users).where(eq(users.email, "stranger@example.com"))).toEqual([]);

    // Invited email gets 202 and creates an unverified user (cannot accept invite until verified).
    const email = `Invited-${crypto.randomUUID().slice(0, 8)}@example.com`;
    expect((await owner.agent.post(`/api/workspaces/${ws.id}/members`).send({ email, role: "viewer" })).status).toBeLessThan(300);
    const reg = await request(app).post("/api/auth/register").send({ email, password: PASSWORD });
    expect(reg.status, JSON.stringify(reg.body)).toBe(202);
    expect(reg.body).toEqual({ pending: true });
    const [created] = await db.select({ id: users.id, emailVerifiedAt: users.emailVerifiedAt }).from(users).where(eq(users.email, email.toLowerCase()));
    expect(created).toBeDefined();
    expect(created!.emailVerifiedAt).toBeNull();
  });

  it("is open by default and closed by false", async () => {
    expect((await request(app).get("/api/auth/registration")).body).toMatchObject({ open: true, inviteOnly: false });
    vi.stubEnv("ALLOW_REGISTRATION", "false");
    expect((await request(app).get("/api/auth/registration")).body).toMatchObject({ open: false, inviteOnly: false });
  });
});
