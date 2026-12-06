// Test configuration for backend and worker suites. Reads the passwords from
// the root .env (the same one docker compose uses), then points everything at
// test-only resources so a test run can never touch real data:
//   MariaDB  coffee_journal_test (wiped before every test)
//   Redis    database 1 (the app uses 0; flushed before every test)
//   OpenAI   an unroutable URL, so an accidental real call fails fast
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";

export const TEST_DATABASE = "coffee_journal_test";
const ROOT_ENV = fileURLToPath(new URL("../.env", import.meta.url));

// Optional host/shell settings that must never bleed into test runs.
const OPTIONAL_HOST_VARS = [
  "BREW_TIMEZONE",
  "APP_URL",
  "ALLOW_REGISTRATION",
  "EMAIL_VERIFICATION",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "SMTP_SECURE",
  "SMTP_REQUIRE_TLS",
  "MAIL_FROM",
  "ALLOW_PRIVATE_WEBHOOKS",
  "VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",
  "BACKUP_DIR",
  "BACKUP_TIMEZONE",
  "BACKUP_DOWNLOADS",
  "YEAR_SONG_UPLOADS",
  "OPENAI_VISION_MODEL",
  "OPENAI_WEB_MODEL",
  "AI_REQUEST_TIMEOUT_MS",
  "WORKER_CONCURRENCY",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
  "LABEL_READ_TIMEOUT_MS",
  "LABEL_WEB_TIMEOUT_MS",
  "RESEARCH_DRAFT_TIMEOUT_MS",
] as const;

const createdPhotoDirs = new Set<string>();
let exitHookRegistered = false;

export function cleanupTestPhotoDirs(): void {
  for (const dir of createdPhotoDirs) {
    rmSync(dir, { recursive: true, force: true });
    createdPhotoDirs.delete(dir);
  }
}

export function scrubOptionalEnv(): void {
  for (const name of Object.keys(process.env)) {
    if (name.endsWith("_FILE")) delete process.env[name];
  }
  for (const name of OPTIONAL_HOST_VARS) {
    delete process.env[name];
  }
}

export interface TestEnvOptions {
  /** Skip creating a temp PHOTO_DIR (for globalSetup and pure unit tests). */
  createPhotoDir?: boolean;
  /** Pure unit tests: don't require .env or real DB/Redis passwords. */
  unit?: boolean;
}

export function applyTestEnv(opts: TestEnvOptions = {}): void {
  const { createPhotoDir = true, unit = false } = opts;

  let mariadbPassword: string | undefined;
  let redisPassword: string | undefined;
  if (unit) {
    mariadbPassword = "test-db-password";
    redisPassword = "test-redis-password";
  } else {
    const fileEnv = existsSync(ROOT_ENV) ? parse(readFileSync(ROOT_ENV)) : {};
    mariadbPassword = fileEnv.MARIADB_PASSWORD || process.env.MARIADB_PASSWORD || process.env.DATABASE_PASSWORD;
    redisPassword = fileEnv.REDIS_PASSWORD || process.env.REDIS_PASSWORD;
    if (!mariadbPassword || !redisPassword) {
      throw new Error(
        `Tests need MARIADB_PASSWORD and REDIS_PASSWORD in ${ROOT_ENV} or process.env (see .env.example).`,
      );
    }
  }

  scrubOptionalEnv();

  let photoDir = process.env.PHOTO_DIR;
  if (createPhotoDir && (!photoDir || !createdPhotoDirs.has(photoDir) || !existsSync(photoDir))) {
    photoDir = mkdtempSync(join(tmpdir(), "barista-photos-"));
    createdPhotoDirs.add(photoDir);
    if (!exitHookRegistered) {
      exitHookRegistered = true;
      process.once("exit", cleanupTestPhotoDirs);
    }
  }

  // Overwrite (not default) so a DATABASE_URL in the shell can't redirect tests.
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: `mysql://barista@localhost:3306/${TEST_DATABASE}`,
    DATABASE_PASSWORD: mariadbPassword,
    REDIS_URL: "redis://localhost:6379/1",
    REDIS_PASSWORD: redisPassword,
    JWT_SECRET: process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 64 ? process.env.JWT_SECRET : randomBytes(32).toString("hex"),
    AI_CONFIG_SECRET: process.env.AI_CONFIG_SECRET && process.env.AI_CONFIG_SECRET.length >= 64 ? process.env.AI_CONFIG_SECRET : randomBytes(32).toString("hex"),
    OPENAI_API_KEY: "sk-test-not-a-real-key",
    OPENAI_MODEL: "test-model",
    OPENAI_BASE_URL: "http://127.0.0.1:9/v1",
    ...(photoDir ? { PHOTO_DIR: photoDir } : {}),
  });
  assertTestDatabase();
}

// Last line of defense before anything destructive.
export function assertTestDatabase(): void {
  const url = process.env.DATABASE_URL ?? "";
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(`Refusing to run tests against database "${name}": its name must end in _test.`);
  }
  if (!(process.env.REDIS_URL ?? "").endsWith("/1")) {
    throw new Error("Refusing to run tests: REDIS_URL must use Redis database 1.");
  }
}
