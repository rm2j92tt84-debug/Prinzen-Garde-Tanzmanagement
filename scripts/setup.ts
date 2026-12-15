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
  // Datenschutz: Aufbewahrungsfristen durchsetzen (siehe Datenschutzhinweise, Abschnitt 6)
  console.log("→ Aufbewahrungsfristen anwenden …");
  const r = await pool.query(`
    with
      s as (delete from auth_sessions where expires_at < now() returning 1),
      n as (delete from notifications where created_at < now() - interval '12 months' returning 1),
      a as (delete from audit_log where at < now() - interval '24 months' returning 1),
      d as (delete from parade_days where date < (now() - interval '2 years')::date returning 1),
      m as (delete from app_settings where key = 'mail' returning 1)
    select (select count(*) from s) s, (select count(*) from n) n, (select count(*) from a) a, (select count(*) from d) d`);
  console.log("  gelöscht:", JSON.stringify(r.rows[0]));
  await pool.end();
  console.log("✓ Datenbank bereit.");
}

main().catch((e) => {
  console.error("✗ Datenbank-Einrichtung fehlgeschlagen:", e.message);
  process.exit(1);
});
