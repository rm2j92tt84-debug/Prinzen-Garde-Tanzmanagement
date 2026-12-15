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
import { DANCES } from "../src/db/base-data";
import { ensureDayParade, runAllocation, publishDay } from "../src/lib/days";
import { defaultRules, dancesForGroup, effectiveGroup } from "../src/lib/formations";


// Erfundene Namen. [Vorname, Nachname, Korps, Tiefschritte, tanzt als]
const FIRST = ["Max", "Tim", "Jonas", "Paul", "Leon", "Ben", "Lukas", "Niklas", "Felix", "Tom", "Jan", "Moritz", "David", "Simon", "Julian", "Philipp", "Elias", "Noah", "Finn", "Luca", "Anna", "Matthias", "Stefan", "Michael", "Daniel", "Christian", "Sophie", "Lena", "Marie", "Hannah", "Laura", "Chiara", "Katharina", "Tobias", "Maximilian", "Sebastian", "Jana", "Elena", "Florian", "Kai", "Nina", "Sarah"];
const LAST = ["Becker", "Hoffmann", "Schmitz", "Wagner", "Fischer", "Weber", "Klein", "Schulz", "Krämer", "Richter", "Neumann", "Braun", "Zimmermann", "Hartmann", "Lange", "Schäfer", "Krüger", "Wolf", "Schröder", "Meyer", "Vogel", "Kuhn", "Peters", "Busch", "Engel", "Jung", "Roth", "Lehmann", "Keller", "Franke", "Berger", "Winter", "Sommer", "Brandt", "Haas", "Graf", "Otto", "Seidel", "Pohl", "Kraus", "Frank", "Arnold"];
const PLAN: [string, number, number][] = [
  // Korps, Anzahl, davon mit Tiefschritten
  ["fk_goldhelm", 24, 6],
  ["fk_dreispitz", 3, 0],
  ["reiterkorps", 9, 0],
  ["suite", 3, 0],
  ["reservekorps", 2, 0],
];
const DANCERS: [string, string, string, boolean, string | null][] = [];
let n = 0;
for (const [korps, count, ts] of PLAN)
  for (let i = 0; i < count; i++, n++)
    DANCERS.push([FIRST[n], LAST[n], korps, i < ts, korps === "reservekorps" && i === 0 ? "fk_goldhelm" : null]);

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
    .values({ phone: "+491700000000", name: "Demo-Admin", passwordHash: pw, role: "admin" })
    .returning();
  await db.insert(schema.users).values({ phone: "+491709999999", name: "Demo-Vorstand", passwordHash: pw, role: "vorstand" });
  await db.insert(schema.appSettings).values({ key: "joinToken", value: "demo-gruppenlink" });

  const dancers = [];
  const rules = defaultRules();
  let n2 = 0;
    for (const [first, last, korps, tiefschritt, dancesAs] of DANCERS) {
    const [d] = await db
      .insert(schema.dancers)
      .values({ firstName: first, lastName: last, korps, dancesAs, tiefschritt, erfahren: n2++ % 2 === 0, isDemo: true })
      .returning();
    const el = dancesForGroup(effectiveGroup(korps, dancesAs), rules);
    if (el.length) await db.insert(schema.dancerDances).values(el.map((k) => ({ dancerId: d.id, danceId: danceId(k) })));
    // Handynummern 0170 0000001 …; die letzten drei haben sich noch nicht angemeldet (Gruppenlink testen).
    const nr = dancers.length + 1;
    const phone = `+4917000000${String(nr).padStart(2, "0")}`;
    await db.insert(schema.users).values({ phone, passwordHash: nr > DANCERS.length - 3 ? null : pw, role: "dancer", dancerId: d.id });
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

  console.log("Fertig. Admin: 0170 0000000 · Vorstand: 0170 9999999 · Tänzer: 0170 0000001 … – Passwort demo1234 · Gruppenlink: /beitreten/demo-gruppenlink");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
