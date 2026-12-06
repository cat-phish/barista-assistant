import { Redis } from "ioredis";
import mysql from "mysql2/promise";
import { assertTestDatabase } from "./test-env.js";

export function testConnectionOptions(): mysql.ConnectionOptions {
  assertTestDatabase();
  return { uri: process.env.DATABASE_URL, password: process.env.DATABASE_PASSWORD };
}

let resetPool: mysql.Pool | null = null;
let resetRedis: Redis | null = null;
let cachedResetSql: string | null = null;

// Empties every table except the migration journal, and Redis database 1.
// Reuses a pooled connection + Redis client and caches SHOW TABLES once per
// worker process, running all DELETEs in a single transaction round-trip.
export async function resetTestData(): Promise<void> {
  assertTestDatabase();
  if (!resetPool) {
    resetPool = mysql.createPool({
      ...testConnectionOptions(),
      connectionLimit: 2,
      multipleStatements: true,
    });
  }
  if (!cachedResetSql) {
    const [rows] = await resetPool.query<mysql.RowDataPacket[]>("SHOW TABLES");
    const tables = rows.map((r) => String(Object.values(r)[0])).filter((t) => t !== "__drizzle_migrations");
    const deletes = tables.map((t) => `DELETE FROM \`${t}\`;`).join(" ");
    cachedResetSql = `SET FOREIGN_KEY_CHECKS = 0; START TRANSACTION; ${deletes} COMMIT; SET FOREIGN_KEY_CHECKS = 1;`;
  }
  await resetPool.query(cachedResetSql);

  if (!resetRedis) {
    resetRedis = new Redis(process.env.REDIS_URL ?? "", { password: process.env.REDIS_PASSWORD });
    resetRedis.on("error", () => {});
  }
  await resetRedis.flushdb(); // database 1 only
}

// Closes the cached test-reset connections if initialized.
export async function closeTestDb(): Promise<void> {
  const p = resetPool;
  const r = resetRedis;
  resetPool = null;
  resetRedis = null;
  cachedResetSql = null;
  await Promise.allSettled([
    p ? p.end() : Promise.resolve(),
    r ? r.quit().catch(() => r.disconnect()) : Promise.resolve(),
  ]);
}
