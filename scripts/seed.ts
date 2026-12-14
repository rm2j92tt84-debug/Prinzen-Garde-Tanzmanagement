/**
 * DEMODATEN – erzeugt eine Beispiel-Session mit erfundenen Tänzern.
 * Alle Datensätze sind mit is_demo = true gekennzeichnet.
 *
 *   npm run db:seed          (löscht vorher ALLE Daten!)
 */
import "dotenv/config";
import { db, schema } from "../src/db";
import { sql } from "drizzle-orm";
import { hashPassword } from "../src/lib/password";
import { ensureDayParade, runAllocation, publishDay } from "../src/lib/days";

const DANCES = [
  { key: "korps", name: "Korps-Tanz", sortOrder: 1, defaultSize: 3 },
  { key: "garde", name: "Garde-Tanz", sortOrder: 2, defaultSize: 3 },
  { key: "fusskorps", name: "Fußkorps-Tanz", sortOrder: 3, defaultSize: 3 },
  { key: "exerzieren", name: "Exerzieren", sortOrder: 4, defaultSize: 3 },
  { key: "regimentstochter", name: "Tanz der Regimentstochter", sortOrder: 5, defaultSize: 2 },
];

// Erfundene Namen. Kürzel: k=Korps, g=Garde, f=Fußkorps, e=Exerzieren, r=Regimentstochter
const DANCERS: [string, string, string, string][] = [
  ["Max", "Becker", "Tanzkorps", "kge"],
  ["Tim", "Hoffmann", "Tanzkorps", "kger"],
  ["Jonas", "Schmitz", "Tanzkorps", "kgr"],
  ["Paul", "Wagner", "Tanzkorps", "kge"],
  ["Leon", "Fischer", "Tanzkorps", "kgr"],
  ["Ben", "Weber", "Tanzkorps", "kg"],
  ["Lukas", "Klein", "Tanzkorps", "kge"],
  ["Niklas", "Schulz", "Tanzkorps", "kg"],
  ["Felix", "Krämer", "Fußkorps", "fe"],
  ["Tom", "Richter", "Fußkorps", "fe"],
  ["Jan", "Neumann", "Fußkorps", "fek"],
  ["Moritz", "Braun", "Fußkorps", "fe"],
  ["David", "Zimmermann", "Fußkorps", "f"],
  ["Simon", "Hartmann", "Fußkorps", "fe"],
  ["Julian", "Lange", "Fußkorps", "fg"],
  ["Philipp", "Schäfer", "Fußkorps", "fe"],
  ["Elias", "Krüger", "Tanzkorps", "kgef"],
  ["Noah", "Wolf", "Tanzkorps", "kg"],
  ["Finn", "Schröder", "Tanzkorps", "kgr"],
  ["Luca", "Meyer", "Tanzkorps", "kge"],
  ["Anna", "Vogel", "Regimentstochter", "r"],
  ["Matthias", "Kuhn", "Tanzoffizier", "rge"],
  ["Stefan", "Peters", "Exerziergruppe", "e"],
  ["Michael", "Busch", "Exerziergruppe", "e"],
  ["Daniel", "Engel", "Exerziergruppe", "ef"],
  ["Christian", "Jung", "Fußkorps", "f"],
];

const MAP: Record<string, string> = { k: "korps", g: "garde", f: "fusskorps", e: "exerzieren", r: "regimentstochter" };

async function main() {
  console.log("Lösche bestehende Daten …");
  await db.execute(sql`truncate table
    audit_log, notifications, publications, assignments, parade_slots, parade_absences,
    day_attendance, parades, parade_days, dancer_dances, dance_conflicts, auth_sessions,
    users, dancers, dances, seasons, app_settings restart identity cascade`);

  const dances = await db.insert(schema.dances).values(DANCES).returning();
  const danceId = (k: string) => dances.find((d) => d.key === k)!.id;

  const [season] = await db
    .insert(schema.seasons)
    .values({ name: "Session 2026/27 (Demo)", startsOn: "2026-11-11", endsOn: "2027-02-10", isActive: true })
    .returning();

  const pw = await hashPassword("demo1234");
  const [admin] = await db
    .insert(schema.users)
    .values({ email: "admin@demo.local", passwordHash: pw, role: "admin" })
    .returning();

  const dancers = [];
  for (const [first, last, role, el] of DANCERS) {
    const [d] = await db
      .insert(schema.dancers)
      .values({
        firstName: first,
        lastName: last,
        role,
        isDemo: true,
        restrictions: first === "David" ? "Nur Aufzüge bis 16 Uhr (Demo)" : null,
      })
      .returning();
    await db.insert(schema.dancerDances).values([...el].map((c) => ({ dancerId: d.id, danceId: danceId(MAP[c]) })));
    const email = `${first}.${last}`.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue") + "@demo.local";
    await db.insert(schema.users).values({ email, passwordHash: pw, role: "dancer", dancerId: d.id });
    dancers.push(d);
  }

  const days: { date: string; title: string; publish: boolean; absent: number[] }[] = [
    { date: "2026-11-21", title: "Sessionseröffnung (Demo)", publish: true, absent: [3, 12] },
    { date: "2026-12-05", title: "Adventssitzung (Demo)", publish: true, absent: [5, 7, 18] },
    { date: "2027-01-09", title: "Kostümsitzung (Demo)", publish: false, absent: [] },
    { date: "2027-01-10", title: "Familiensitzung (Demo)", publish: false, absent: [] },
    { date: "2027-02-08", title: "Rosenmontag (Demo)", publish: false, absent: [] },
  ];

  for (const d of days) {
    const [day] = await db
      .insert(schema.paradeDays)
      .values({ seasonId: season.id, date: d.date, title: d.title, isDemo: true })
      .returning();
    await ensureDayParade(day.id);
    if (d.publish) {
      const present = dancers.filter((_, i) => !d.absent.includes(i));
      await db.insert(schema.dayAttendance).values(present.map((x) => ({ dayId: day.id, dancerId: x.id })));
      await db.update(schema.paradeDays).set({ attendanceConfirmedAt: new Date() }).where(sql`id = ${day.id}`);
      await runAllocation(day.id, admin.id);
      await publishDay(day.id, admin.id, true);
    }
  }

  console.log("Fertig. Admin: admin@demo.local / demo1234 · Tänzer z. B. max.becker@demo.local / demo1234");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
