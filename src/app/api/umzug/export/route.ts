import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { verifyPassword } from "@/lib/password";
import { normalizePhone } from "@/lib/phone";
import { tooManyAttempts } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Datenübernahme in die neue App (Firebase): liefert ALLE Daten inkl. Push-Schlüssel –
 * nur gegen die Anmeldedaten eines Admin-Kontos (Server-zu-Server, per POST, nie im Browser zwischengespeichert).
 */
export async function POST(req: Request) {
  const no = (status: number, msg: string) => Response.json({ error: msg }, { status, headers: { "Cache-Control": "no-store" } });
  if (await tooManyAttempts("umzug", 10)) return no(429, "Zu viele Versuche. Bitte später erneut.");
  let body: { login?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return no(400, "Ungültige Anfrage.");
  }
  const phone = normalizePhone(String(body.login ?? ""));
  const [admin] = phone ? await db.select().from(schema.users).where(eq(schema.users.phone, phone)) : [];
  if (!admin || admin.role !== "admin" || !admin.passwordHash || !(await verifyPassword(String(body.password ?? ""), admin.passwordHash)))
    return no(403, "Anmeldung fehlgeschlagen – nur mit einem Admin-Konto der bisherigen App möglich.");

  const [
    users, seasons, dances, dancers, dancerDances, danceConflicts, appSettings, paradeDays, parades,
    dayAttendance, paradeAbsences, paradeSlots, assignments, publications, notifications, auditLog, pushSubscriptions, absenceReports,
  ] = await Promise.all([
    db.select().from(schema.users),
    db.select().from(schema.seasons),
    db.select().from(schema.dances),
    db.select().from(schema.dancers),
    db.select().from(schema.dancerDances),
    db.select().from(schema.danceConflicts),
    db.select().from(schema.appSettings),
    db.select().from(schema.paradeDays),
    db.select().from(schema.parades),
    db.select().from(schema.dayAttendance),
    db.select().from(schema.paradeAbsences),
    db.select().from(schema.paradeSlots),
    db.select().from(schema.assignments),
    db.select().from(schema.publications),
    db.select().from(schema.notifications),
    db.select().from(schema.auditLog),
    db.select().from(schema.pushSubscriptions),
    db.select().from(schema.absenceReports),
  ]);
  await audit(admin.id, "datenexport_umzug", "settings", null, { tänzer: dancers.length, konten: users.length });
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  return Response.json(
    {
      format: "tanzmanagement-umzug-1",
      erstellt: new Date().toISOString(),
      vapid: pub && priv ? { publicKey: pub, privateKey: priv } : null,
      data: {
        users, seasons, dances, dancers, dancerDances, danceConflicts, appSettings, paradeDays, parades,
        dayAttendance, paradeAbsences, paradeSlots, assignments, publications, notifications, auditLog, pushSubscriptions, absenceReports,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
