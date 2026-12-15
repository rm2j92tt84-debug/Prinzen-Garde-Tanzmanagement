import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCurrentUser } from "@/lib/auth";

/** Datenauskunft: alle Daten zum eigenen Konto als JSON-Datei. */
export async function GET() {
  const u = await getCurrentUser();
  if (!u) return new Response("Nicht angemeldet", { status: 401 });
  const [account] = await db
    .select({
      telefon: schema.users.phone,
      email: schema.users.email,
      rolle: schema.users.role,
      angelegt: schema.users.createdAt,
      datenschutzZugestimmt: schema.users.privacyAcceptedAt,
    })
    .from(schema.users)
    .where(eq(schema.users.id, u.id));
  const pushGeraete = (await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, u.id))).map((s) => ({
    dienst: new URL(s.endpoint).host,
    eingerichtet: s.createdAt,
  }));
  let taenzer = null;
  if (u.dancerId) {
    const id = u.dancerId;
    const [d] = await db.select().from(schema.dancers).where(eq(schema.dancers.id, id));
    const dances = await db.select().from(schema.dances);
    const name = (danceId: number) => dances.find((x) => x.id === danceId)?.name;
    const elig = await db.select().from(schema.dancerDances).where(eq(schema.dancerDances.dancerId, id));
    const att = await db
      .select({ datum: schema.paradeDays.date, titel: schema.paradeDays.title })
      .from(schema.dayAttendance)
      .innerJoin(schema.paradeDays, eq(schema.paradeDays.id, schema.dayAttendance.dayId))
      .where(eq(schema.dayAttendance.dancerId, id));
    const ass = await db
      .select({ datum: schema.paradeDays.date, danceId: schema.assignments.danceId, position: schema.assignments.position })
      .from(schema.assignments)
      .innerJoin(schema.parades, eq(schema.parades.id, schema.assignments.paradeId))
      .innerJoin(schema.paradeDays, eq(schema.paradeDays.id, schema.parades.dayId))
      .where(eq(schema.assignments.dancerId, id));
    const notes = await db.select({ am: schema.notifications.createdAt, titel: schema.notifications.title, text: schema.notifications.body }).from(schema.notifications).where(eq(schema.notifications.dancerId, id));
    const abm = await db
      .select({ datum: schema.paradeDays.date, notiz: schema.absenceReports.note, gemeldet: schema.absenceReports.createdAt })
      .from(schema.absenceReports)
      .innerJoin(schema.paradeDays, eq(schema.paradeDays.id, schema.absenceReports.dayId))
      .where(eq(schema.absenceReports.dancerId, id));
    taenzer = {
      vorname: d?.firstName,
      nachname: d?.lastName,
      korps: d?.korps,
      tanztAls: d?.dancesAs,
      tiefschritte: d?.tiefschritt,
      tanzerfahren: d?.erfahren,
      notiz: d?.restrictions,
      aktiv: d?.active,
      tanzberechtigungen: elig.map((e) => name(e.danceId)),
      anwesenheit: att,
      abmeldungen: abm,
      einteilungen: ass.map((a) => ({ datum: a.datum, tanz: name(a.danceId), position: a.position })),
      benachrichtigungen: notes,
    };
  }
  const protokoll = await db
    .select({ am: schema.auditLog.at, aktion: schema.auditLog.action })
    .from(schema.auditLog)
    .where(inArray(schema.auditLog.userId, [u.id]));
  const body = JSON.stringify({ erstellt: new Date(), konto: account, pushGeraete, taenzer, eigeneAktionenImProtokoll: protokoll }, null, 2);
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="meine-daten-tanzmanagement.json"`,
      "Cache-Control": "no-store",
    },
  });
}
