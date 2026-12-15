import { db } from "@/db";
import { getCurrentUser } from "@/lib/auth";

/** Datenauskunft: alle Daten zum eigenen Konto als JSON-Datei. */
export async function GET() {
  const u = await getCurrentUser();
  if (!u) return new Response("Nicht angemeldet", { status: 401 });
  const acc = (await db.get("users", u.id))!;
  const account = { telefon: acc.phone, email: acc.email, rolle: acc.role, angelegt: acc.createdAt, datenschutzZugestimmt: acc.privacyAcceptedAt };
  const pushGeraete = (await db.find("pushSubscriptions", { userId: u.id })).map((s) => ({
    dienst: new URL(s.endpoint).host,
    eingerichtet: s.createdAt,
  }));
  let taenzer = null;
  if (u.dancerId) {
    const id = u.dancerId;
    const d = await db.get("dancers", id);
    const dances = await db.find("dances", {});
    const name = (danceId: number) => dances.find((x) => x.id === danceId)?.name;
    const elig = await db.find("dancerDances", { dancerId: id });
    const [attRows, assRows, noteRows, absRows] = await Promise.all([
      db.find("dayAttendance", { dancerId: id }),
      db.find("assignments", { dancerId: id }),
      db.find("notifications", { dancerId: id }),
      db.find("absenceReports", { dancerId: id }),
    ]);
    const days = new Map(
      (await db.getMany("paradeDays", [...attRows.map((a) => a.dayId), ...assRows.map((a) => a.paradeId), ...absRows.map((a) => a.dayId)])).map((x) => [x.id, x]),
    );
    const att = attRows.filter((a) => days.has(a.dayId)).map((a) => ({ datum: days.get(a.dayId)!.date, titel: days.get(a.dayId)!.title }));
    const ass = assRows.filter((a) => days.has(a.paradeId)).map((a) => ({ datum: days.get(a.paradeId)!.date, danceId: a.danceId, position: a.position }));
    const notes = noteRows.map((n) => ({ am: n.createdAt, titel: n.title, text: n.body }));
    const abm = absRows.filter((a) => days.has(a.dayId)).map((a) => ({ datum: days.get(a.dayId)!.date, notiz: a.note, gemeldet: a.createdAt }));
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
  const protokoll = (await db.find("auditLog", { userId: u.id })).map((l) => ({ am: l.at, aktion: l.action }));
  const body = JSON.stringify({ erstellt: new Date(), konto: account, pushGeraete, taenzer, eigeneAktionenImProtokoll: protokoll }, null, 2);
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="meine-daten-tanzmanagement.json"`,
      "Cache-Control": "no-store",
    },
  });
}
