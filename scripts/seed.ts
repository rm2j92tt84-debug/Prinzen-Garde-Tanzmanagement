/**
 * DEMODATEN – erzeugt eine Beispiel-Session mit erfundenen Tänzern.
 * Alle Datensätze sind mit isDemo = true gekennzeichnet.
 *
 *   npm run db:seed          (nur gegen den lokalen Firestore-Emulator; löscht vorher ALLE Daten!)
 */
import "dotenv/config";
import { db, key } from "../src/db";
import { newUser } from "../src/lib/users";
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
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Demodaten nur im lokalen Emulator (FIRESTORE_EMULATOR_HOST fehlt) – die echte Datenbank wird nie überschrieben.");
  console.log("Lösche bestehende Daten …");
  await db.wipe();

  const dances = DANCES.map((d, i) => ({ id: i + 1, ...d }));
  for (const d of dances) await db.set("dances", d);
  const danceId = (k: string) => dances.find((d) => d.key === k)!.id;

  const season = await db.insert("seasons", { name: "Session 2026/27 (Demo)", startsOn: "2026-11-11", endsOn: "2027-02-10", isActive: true });

  const pw = await hashPassword("demo1234");
  const admin = await db.insert("users", newUser({ phone: "+491700000000", name: "Demo-Admin", passwordHash: pw, role: "admin" }));
  await db.insert("users", newUser({ phone: "+491709999999", name: "Demo-Vorstand", passwordHash: pw, role: "vorstand" }));
  await db.set("appSettings", { id: "joinToken", value: "demo-gruppenlink" });

  const dancers = [];
  const rules = defaultRules();
  let n2 = 0;
  for (const [first, last, korps, tiefschritt, dancesAs] of DANCERS) {
    const d = await db.insert("dancers", {
      firstName: first, lastName: last, korps, dancesAs, tiefschritt, erfahren: n2++ % 2 === 0, isDemo: true,
      role: null, restrictions: null, maxDancesPerParade: null, photoUrl: null, active: true, createdAt: new Date(),
    });
    const b = db.batch();
    dancesForGroup(effectiveGroup(korps, dancesAs), rules).forEach((k) => b.set("dancerDances", { id: key(d.id, danceId(k)), dancerId: d.id, danceId: danceId(k) }));
    await b.commit();
    // Handynummern 0170 0000001 …; die letzten drei haben sich noch nicht angemeldet (Gruppenlink testen).
    const nr = dancers.length + 1;
    const phone = `+4917000000${String(nr).padStart(2, "0")}`;
    await db.insert("users", newUser({ phone, passwordHash: nr > DANCERS.length - 3 ? null : pw, role: "dancer", dancerId: d.id }));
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
    const day = await db.insert("paradeDays", { seasonId: season.id, date: d.date, title: d.title, isDemo: true, status: "draft", attendanceConfirmedAt: null, publishedAt: null });
    await ensureDayParade(day.id);
    if (d.publish) {
      const b = db.batch();
      dancers.filter((_, i) => !d.absent.includes(i)).forEach((x) => b.set("dayAttendance", { id: key(day.id, x.id), dayId: day.id, dancerId: x.id }));
      b.update("paradeDays", day.id, { attendanceConfirmedAt: new Date() });
      await b.commit();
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
