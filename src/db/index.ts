import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { poolConfig } from "./connection";

const globalForDb = globalThis as unknown as { pool?: Pool };

// Auf Vercel läuft jede Funktion getrennt – wenige Verbindungen pro Instanz genügen.
const pool = globalForDb.pool ?? new Pool(poolConfig(process.env.VERCEL ? 3 : 10));
if (process.env.NODE_ENV !== "production") globalForDb.pool = pool;

export const db = drizzle(pool, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export { schema };
