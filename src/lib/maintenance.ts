import "server-only";
import { db } from "@/db";
import { DANCES } from "@/db/base-data";
import { deleteDayCascade } from "@/lib/days";

/**
 * Wartung, die früher beim Start des Servers lief – auf Firebase gibt es keinen festen Start,
 * daher läuft sie höchstens alle 12 Stunden beim ersten Seitenaufruf danach (im Hintergrund).
 *  1. Grunddaten sicherstellen (die fünf Tänze)
 *  2. Datenschutz: Aufbewahrungsfristen durchsetzen (siehe Datenschutzhinweise, Abschnitt 6)
 */
const EVERY = 12 * 3600_000;

export async function maintenance() {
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
