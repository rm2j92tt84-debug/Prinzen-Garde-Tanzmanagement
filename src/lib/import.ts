import "server-only";
import { db, key, type Col } from "@/db";
import { sha256 } from "@/lib/password";
import { resetVapidCache } from "@/lib/push";
import { ensureBaseData } from "@/lib/maintenance";

/**
 * Datenübernahme aus der bisherigen App (Render/Postgres) in Firestore.
 * Die alte App liefert alles über /api/umzug/export – nur gegen Admin-Anmeldedaten.
 * Bestehende Daten in Firestore werden dabei vollständig ersetzt.
 */

type Row = Record<string, unknown>;
type Export = { format: string; vapid: { publicKey: string; privateKey: string } | null; data: Record<string, Row[]> };

/** Felder mit Zeitpunkten (kommen als Text an und werden wieder zu Datumswerten). */
const DATES: Partial<Record<Col, string[]>> = {
  users: ["createdAt", "inviteExpiresAt", "privacyAcceptedAt"],
  dancers: ["createdAt"],
  paradeDays: ["attendanceConfirmedAt", "publishedAt"],
  publications: ["createdAt"],
  notifications: ["readAt", "pushedAt", "createdAt"],
  auditLog: ["at"],
  pushSubscriptions: ["createdAt"],
  absenceReports: ["createdAt", "handledAt"],
};

function dates(col: Col, r: Row): Row {
  const out = { ...r };
  for (const f of DATES[col] ?? []) out[f] = out[f] ? new Date(String(out[f])) : null;
  return out;
}

export async function fetchLegacy(url: string, login: string, password: string): Promise<Export> {
  const base = url.trim().replace(/\/+$/, "");
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base) && (process.env.NODE_ENV !== "production" || process.env.UMZUG_LOKAL_TEST === "1");
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(base) && !local) throw new Error("Bitte die Adresse der bisherigen App angeben (beginnt mit https://).");
  let res: Response;
  try {
    res = await fetch(`${base}/api/umzug/export`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ login, password }),
      cache: "no-store",
      signal: AbortSignal.timeout(90_000), // Render (kostenlos) braucht nach einer Pause bis zu ~1 Minute zum Aufwachen
    });
  } catch {
    throw new Error("Die bisherige App ist nicht erreichbar. Bitte die Adresse prüfen und es in einer Minute erneut versuchen.");
  }
  const j = (await res.json().catch(() => null)) as (Export & { error?: string }) | null;
  if (!res.ok || !j) throw new Error(j?.error ?? `Die bisherige App antwortet nicht wie erwartet (Status ${res.status}).`);
  if (j.format !== "tanzmanagement-umzug-1") throw new Error("Unbekanntes Datenformat der bisherigen App.");
  return j;
}

export async function importLegacy(exp: Export) {
  const d = exp.data;
  const rows = (name: string) => (d[name] ?? []) as Row[];
  // Je Tag gibt es genau einen Aufzug; in Firestore trägt er die ID des Tages.
  const dayOfParade = new Map(rows("parades").map((p) => [String(p.id), String(p.dayId)]));
  const pd = (paradeId: unknown) => dayOfParade.get(String(paradeId)) ?? String(paradeId);

  await db.wipe();
  const b = db.batch();
  const put = (col: Col, r: Row) => b.set(col, dates(col, r) as never);

  rows("users").forEach((r) => put("users", { ...r, privacyVersion: r.privacyVersion ?? 0 }));
  rows("seasons").forEach((r) => put("seasons", r));
  rows("dances").forEach((r) => put("dances", r));
  rows("dancers").forEach((r) => put("dancers", r));
  rows("dancerDances").forEach((r) => put("dancerDances", { id: key(String(r.dancerId), Number(r.danceId)), ...r }));
  rows("danceConflicts").forEach((r) => put("danceConflicts", { id: key(Number(r.danceA), Number(r.danceB)), ...r }));
  rows("appSettings")
    .filter((r) => !["mail", "maintenance", "vapid"].includes(String(r.key)))
    .forEach((r) => put("appSettings", { id: String(r.key), value: r.value }));
  rows("paradeDays").forEach((r) => put("paradeDays", r));
  rows("parades").forEach((r) => {
    const dayId = String(r.dayId);
    put("parades", { ...r, id: dayId, dayId });
  });
  rows("dayAttendance").forEach((r) => put("dayAttendance", { id: key(String(r.dayId), String(r.dancerId)), ...r }));
  rows("paradeAbsences").forEach((r) => put("paradeAbsences", { id: key(pd(r.paradeId), String(r.dancerId)), paradeId: pd(r.paradeId), dancerId: r.dancerId }));
  rows("paradeSlots").forEach((r) => put("paradeSlots", { id: key(pd(r.paradeId), Number(r.danceId)), ...r, paradeId: pd(r.paradeId) }));
  rows("assignments").forEach((r) => put("assignments", { ...r, paradeId: pd(r.paradeId) }));
  rows("publications").forEach((r) => put("publications", r));
  rows("notifications").forEach((r) => put("notifications", r));
  rows("auditLog").forEach((r) => put("auditLog", { ...r, id: String(r.id) }));
  rows("pushSubscriptions").forEach((r) => put("pushSubscriptions", { ...r, id: sha256(String(r.endpoint)) }));
  rows("absenceReports").forEach((r) => put("absenceReports", { ...r, id: key(String(r.dayId), String(r.dancerId)) }));
  if (exp.vapid?.publicKey && exp.vapid.privateKey) b.set("appSettings", { id: "vapid", value: exp.vapid });
  const total = b.size;
  await b.commit();
  resetVapidCache();
  await ensureBaseData();
  return {
    total,
    users: rows("users").length,
    dancers: rows("dancers").length,
    days: rows("paradeDays").length,
    assignments: rows("assignments").length,
    devices: rows("pushSubscriptions").length,
    vapid: !!exp.vapid,
  };
}
