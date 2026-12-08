import * as schema from "@barista/shared/schema";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { config } from "./config.js";

export const pool = mysql.createPool({
  uri: config.database.url,
  ...(config.database.password ? { password: config.database.password } : {}),
  // Fail fast when the database is unreachable, and keep idle connections
  // alive through NAT and proxy timeouts so a quiet pool isn't left with dead ones.
  connectionLimit: 10,
  connectTimeout: 10_000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10_000,
});

// "default" mode targets standard MySQL/MariaDB (not PlanetScale)
export const db = drizzle(pool, { schema, mode: "default" });
