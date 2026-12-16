import "server-only";
import { db } from "@/db";
import { DANCES } from "@/db/base-data";
import { createDays, deleteDayCascade } from "@/lib/days";

/**
 * Wartung, die früher beim Start des Servers lief – auf Firebase gibt es keinen festen Start,
 * daher läuft sie höchstens alle 12 Stunden beim ersten Seitenaufruf danach (im Hintergrund).
 *  1. Grunddaten sicherstellen (die fünf Tänze)
 *  2. Datenschutz: Aufbewahrungsfristen durchsetzen (siehe Datenschutzhinweise, Abschnitt 6)
 */
const EVERY = 12 * 3600_000;

export async function maintenance() {
  await oneTimeImports();
  const g = globalThis as unknown as { __maint?: number };
  if (g.__maint && Date.now() - g.__maint < EVERY) return;
  g.__maint = Date.now();
  try {
    const last = (await db.get("appSettings", "maintenance"))?.value as number | undefined;
    if (last && Date.now() - last < EVERY) return;
    await db.set("appSettings", { id: "maintenance", value: Date.now() });
    await ensureBaseData();
    const r = await applyRetention();
    console.log("Wartung: Aufbewahrungsfristen angewendet, gelöscht:", JSON.stringify(r));
  } catch (e) {
    console.error("Wartung fehlgeschlagen", e);
    g.__maint = 0;
  }
}

export async function ensureBaseData() {
  const existing = await db.find("dances", {});
  let next = Math.max(0, ...existing.map((d) => d.id)) + 1;
  for (const d of DANCES) if (!existing.some((e) => e.key === d.key)) await db.set("dances", { id: next++, ...d });
}

export async function applyRetention() {
  const now = Date.now();
  const months = (m: number) => new Date(now - m * 30.44 * 86400_000);
  const twoYears = new Date(now - 730 * 86400_000).toISOString().slice(0, 10);
  const del = async (col: "authSessions" | "notifications" | "auditLog", field: string, before: Date) => {
    const rows = await db.olderThan(col, field as never, before);
    const b = db.batch();
    rows.forEach((r) => b.delete(col, r.id));
    await b.commit();
    return rows.length;
  };
  const s = await del("authSessions", "expiresAt", new Date(now));
  const n = await del("notifications", "createdAt", months(12));
  const a = await del("auditLog", "at", months(24));
  const oldDays = await db.olderThan("paradeDays", "date", twoYears);
  for (const d of oldDays) await deleteDayCascade(d.id);
  return { s, n, a, d: oldDays.length };
}

/**
 * Einmalige Datenübernahmen, die mit einem Update ausgeliefert werden. Jede läuft genau einmal
 * (Merker in appSettings, per create() gegen doppelte Ausführung durch parallele Instanzen gesichert).
 * Bereits vorhandene Tage werden übersprungen; ein später gelöschter Tag kommt nicht wieder.
 */
const ONE_TIME: { id: string; dates: string[] }[] = [
  {
    // Aufzugsplan 2027 (vorläufig, Stand 19.11.2026) – nur die Aufzugstage
    id: "aufzugsplan-2027",
    dates: [
      "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15", "2027-01-16",
      "2027-01-17", "2027-01-19", "2027-01-20", "2027-01-22", "2027-01-23", "2027-01-24", "2027-01-26", "2027-01-27", "2027-01-28",
      "2027-01-29", "2027-01-30", "2027-01-31", "2027-02-01", "2027-02-03", "2027-02-04", "2027-02-05", "2027-02-06",
    ],
  },
];

export async function oneTimeImports() {
  const g = globalThis as unknown as { __oneTime?: boolean };
  if (g.__oneTime) return;
  g.__oneTime = true;
  for (const job of ONE_TIME) {
    const id = `import_${job.id}`;
    try {
      // Nur auf einer eingerichteten App (sonst würde die Ersteinrichtung bzw. der Umzug alles wieder löschen).
      if (!(await db.find("users", { role: "admin" })).length) {
        g.__oneTime = false;
        return;
      }
      await db.raw().collection("appSettings").doc(id).create({ id, value: Date.now() });
    } catch {
      continue; // schon erledigt
    }
    try {
      const r = await createDays(job.dates, null);
      console.log(`Einmalige Übernahme ${job.id}:`, JSON.stringify(r));
    } catch (e) {
      console.error(`Einmalige Übernahme ${job.id} fehlgeschlagen`, e);
      await db.delete("appSettings", id).catch(() => {});
      g.__oneTime = false;
    }
  }
}
