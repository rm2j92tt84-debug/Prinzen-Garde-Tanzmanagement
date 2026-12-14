/**
 * Wird bei jedem Deployment vor dem Build ausgeführt:
 *  1. Datenbank-Migrationen anwenden (legt Tabellen an bzw. aktualisiert sie)
 *  2. Grunddaten sicherstellen (die fünf Tänze)
 * Bestehende Daten werden nie gelöscht.
 */
import "dotenv/config";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import * as schema from "../src/db/schema";
import { poolConfig } from "../src/db/connection";
import { DANCES } from "../src/db/base-data";

async function main() {
  if (!process.env.DATABASE_URL) {
    console.warn("⚠ DATABASE_URL fehlt – Datenbank-Einrichtung übersprungen.");
    return;
  }
  const pool = new Pool(poolConfig(1));
  const db = drizzle(pool, { schema });
  console.log("→ Migrationen anwenden …");
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("→ Grunddaten prüfen …");
  await db.insert(schema.dances).values(DANCES).onConflictDoNothing({ target: schema.dances.key });
  await pool.end();
  console.log("✓ Datenbank bereit.");
}

main().catch((e) => {
  console.error("✗ Datenbank-Einrichtung fehlgeschlagen:", e.message);
  process.exit(1);
});
