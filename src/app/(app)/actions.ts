"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, gte, inArray, lte, notInArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireAdmin, requireUser, hashPassword, verifyPassword, newToken, sha256 } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { getDances, loadDay, markChanged, publishDay, runAllocation } from "@/lib/days";
import { setSetting } from "@/lib/settings";
import { matchNames, splitNames, type NameMatch } from "@/lib/names";

type Tone = "success" | "error" | "warn";

/** Zurück zur Seite mit einer Meldung. */
function back(path: string, msg?: string, tone: Tone = "success"): never {
  revalidatePath("/", "layout");
  if (!msg) redirect(path);
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}msg=${encodeURIComponent(msg)}&tone=${tone}`);
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Nur interne Rücksprungziele zulassen. */
const safeReturn = (f: FormData, fallback: string) => {
  const r = str(f, "returnTo");
  return r.startsWith("/") && !r.startsWith("//") ? r : fallback;
};

async function paradeById(paradeId: string) {
  const [p] = await db.select().from(schema.parades).where(eq(schema.parades.id, paradeId));
  if (!p) throw new Error("Aufzug nicht gefunden");
  return p;
}

/* ================================================================== */
/* Einteilung: manuelle Änderungen (werden sofort veröffentlicht)      */
/* ================================================================== */

async function checkManual(paradeId: string, danceId: number, dancerId: string) {
  const p = await paradeById(paradeId);
  const loaded = (await loadDay(p.dayId))!;
  const parade = loaded.parades.find((x) => x.id === paradeId)!;
  const [elig] = await db
    .select()
    .from(schema.dancerDances)
    .where(and(eq(schema.dancerDances.dancerId, dancerId), eq(schema.dancerDances.danceId, danceId)));
  if (!elig) return { error: "Diese Person ist für diesen Tanz nicht berechtigt." } as const;
  if (!parade.present.includes(dancerId)) return { error: "Diese Person ist bei diesem Aufzug nicht anwesend." } as const;
  if (parade.assignments.some((a) => a.danceId === danceId && a.dancerId === dancerId))
    return { error: "Diese Person ist hier bereits eingeteilt." } as const;
  return { parade, dayId: p.dayId } as const;
}

async function publishAfterEdit(dayId: string, userId: string) {
  const r = await publishDay(dayId, userId, true);
  return r.ok && r.notified ? ` ${r.notified} Tänzer benachrichtigt.` : "";
}

export async function addAssignment(paradeId: string, danceId: number, f: FormData) {
  const user = await requireAdmin();
  const path = safeReturn(f, "/einteilung");
  const dancerId = str(f, "dancerId");
  if (!dancerId) back(path, "Bitte eine Person auswählen.", "error");
  const c = await checkManual(paradeId, danceId, dancerId);
  if ("error" in c) back(path, c.error, "error");
  const size = c.parade.slots.find((s) => s.danceId === danceId)?.size ?? 0;
  if (c.parade.assignments.filter((a) => a.danceId === danceId).length >= size)
    back(path, "Die Besetzung ist bereits voll.", "error");
  // Manuelle Einträge sind gesperrt: eine erneute Auslosung überschreibt sie nicht.
  await db.insert(schema.assignments).values({ paradeId, danceId, dancerId, locked: true, source: "manual" });
  await audit(user.id, "manuell_hinzugefügt", "assignment", paradeId, { danceId, dancerId });
  back(path, "Hinzugefügt." + (await publishAfterEdit(c.dayId, user.id)));
}

export async function replaceAssignment(assignmentId: string, f: FormData) {
  const user = await requireAdmin();
  const path = safeReturn(f, "/einteilung");
  const [a] = await db.select().from(schema.assignments).where(eq(schema.assignments.id, assignmentId));
  if (!a) back(path, "Eintrag nicht gefunden.", "error");
  const dancerId = str(f, "dancerId");
  if (!dancerId) back(path, "Bitte eine Person auswählen.", "error");
  const c = await checkManual(a.paradeId, a.danceId, dancerId);
  if ("error" in c) back(path, c.error, "error");
  await db.update(schema.assignments).set({ dancerId, locked: true, source: "manual" }).where(eq(schema.assignments.id, assignmentId));
  await audit(user.id, "ausgetauscht", "assignment", assignmentId, { von: a.dancerId, zu: dancerId });
  back(path, "Ausgetauscht." + (await publishAfterEdit(c.dayId, user.id)));
}

export async function removeAssignment(assignmentId: string, f: FormData) {
  const user = await requireAdmin();
  const path = safeReturn(f, "/einteilung");
  const [a] = await db.delete(schema.assignments).where(eq(schema.assignments.id, assignmentId)).returning();
  if (!a) back(path);
  const p = await paradeById(a.paradeId);
  await audit(user.id, "entfernt", "assignment", assignmentId, { dancerId: a.dancerId, danceId: a.danceId });
  back(path, "Entfernt." + (await publishAfterEdit(p.dayId, user.id)));
}

/* ================================================================== */
/* Anwesenheit → automatische Einteilung → Veröffentlichung → Push     */
/* ================================================================== */

export async function matchAttendanceText(text: string): Promise<NameMatch[]> {
  await requireAdmin();
  const dancers = await db
    .select({ id: schema.dancers.id, firstName: schema.dancers.firstName, lastName: schema.dancers.lastName })
    .from(schema.dancers)
    .where(eq(schema.dancers.active, true));
  return matchNames(splitNames(text), dancers);
}

export async function confirmAttendanceAndAssign(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const ids = [...new Set(f.getAll("present").map(String))];
  const path = `/einstellungen/anwesenheit?tag=${dayId}`;
  const loaded = await loadDay(dayId);
  if (!loaded) back("/einstellungen/anwesenheit", "Aufzugstag nicht gefunden.", "error");
  if (!loaded.parades.length) back(path, "Für diesen Tag sind noch keine Aufzüge angelegt (Einstellungen → Aufzugstage).", "error");
  if (!ids.length) back(path, "Bitte mindestens eine anwesende Person auswählen.", "error");

  await db.transaction(async (tx) => {
    await tx.delete(schema.dayAttendance).where(eq(schema.dayAttendance.dayId, dayId));
    await tx.insert(schema.dayAttendance).values(ids.map((dancerId) => ({ dayId, dancerId })));
    await tx.update(schema.paradeDays).set({ attendanceConfirmedAt: new Date() }).where(eq(schema.paradeDays.id, dayId));
    // Wer nicht (mehr) da ist, fliegt aus der Einteilung – auch aus manuellen Einträgen.
    await tx
      .delete(schema.assignments)
      .where(and(inArray(schema.assignments.paradeId, loaded.parades.map((p) => p.id)), notInArray(schema.assignments.dancerId, ids)));
  });
  await audit(user.id, "anwesenheit_bestätigt", "parade_day", dayId, { anzahl: ids.length });

  const run = await runAllocation(dayId, user.id);
  const pub = await publishDay(dayId, user.id, true);

  const dances = await getDances();
  const missing = new Map<string, number>();
  for (const s of run.shortages) {
    const n = dances.find((d) => d.id === s.danceId)!.name;
    missing.set(n, (missing.get(n) ?? 0) + s.missing);
  }
  let msg = `Einteilung erstellt und veröffentlicht. ${pub.ok ? pub.notified : 0} Tänzer benachrichtigt`;
  if (pub.ok && pub.pushed < pub.notified)
    msg += pub.pushed ? ` (${pub.pushed} per Push, ${pub.notified - pub.pushed} haben Push noch nicht aktiviert).` : " (Push hat noch niemand aktiviert).";
  else msg += ".";
  if (missing.size)
    msg += ` Achtung, zu wenige berechtigte Tänzer: ${[...missing].map(([n, m]) => `${n} (${m} fehlt)`).join(", ")}.`;
  back(`/einteilung?tag=${dayId}`, msg, missing.size ? "warn" : "success");
}

/* ================================================================== */
/* Aufzugstage & Aufzüge                                               */
/* ================================================================== */

async function seasonFor(date: string) {
  const [s] = await db
    .select()
    .from(schema.seasons)
    .where(and(lte(schema.seasons.startsOn, date), gte(schema.seasons.endsOn, date)))
    .limit(1);
  if (s) return s;
  const d = new Date(`${date}T12:00:00`);
  const y = d.getMonth() >= 10 ? d.getFullYear() : d.getFullYear() - 1;
  const [created] = await db
    .insert(schema.seasons)
    .values({ name: `Session ${y}/${String(y + 1).slice(2)}`, startsOn: `${y}-11-01`, endsOn: `${y + 1}-10-31` })
    .returning();
  return created;
}

async function insertParade(dayId: string, startTime: string, name: string, location: string | null) {
  const dances = await getDances();
  const [p] = await db.insert(schema.parades).values({ dayId, startTime, name, location }).returning();
  await db.insert(schema.paradeSlots).values(dances.map((d) => ({ paradeId: p.id, danceId: d.id, size: d.defaultSize })));
  return p;
}

export async function createDay(f: FormData) {
  const user = await requireAdmin();
  const date = str(f, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) back("/einstellungen/tage", "Bitte ein gültiges Datum wählen.", "error");
  const season = await seasonFor(date);
  const [day] = await db.insert(schema.paradeDays).values({ seasonId: season.id, date, title: str(f, "title") || null }).returning();
  for (const line of str(f, "parades").split("\n").map((l) => l.trim()).filter(Boolean)) {
    const m = line.match(/^(\d{1,2})[:.](\d{2})\s*(?:uhr)?\s*[-–]?\s*(.+?)(?:\s*@\s*(.+))?$/i);
    if (m) await insertParade(day.id, `${m[1].padStart(2, "0")}:${m[2]}`, m[3], m[4] ?? null);
  }
  await audit(user.id, "angelegt", "parade_day", day.id, { date });
  back(`/einstellungen/tage/${day.id}`, "Aufzugstag angelegt.");
}

export async function updateDay(dayId: string, f: FormData) {
  const user = await requireAdmin();
  await db.update(schema.paradeDays).set({ date: str(f, "date"), title: str(f, "title") || null }).where(eq(schema.paradeDays.id, dayId));
  await markChanged(dayId);
  await audit(user.id, "bearbeitet", "parade_day", dayId);
  back(`/einstellungen/tage/${dayId}`, "Gespeichert.");
}

export async function deleteDay(dayId: string) {
  const user = await requireAdmin();
  await db.delete(schema.paradeDays).where(eq(schema.paradeDays.id, dayId));
  await audit(user.id, "gelöscht", "parade_day", dayId);
  back("/einstellungen/tage", "Aufzugstag gelöscht.");
}

const paradeSchema = z.object({ startTime: z.string().regex(/^\d{2}:\d{2}$/), name: z.string().min(1), location: z.string() });

export async function addParade(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const p = paradeSchema.safeParse({ startTime: str(f, "startTime"), name: str(f, "name"), location: str(f, "location") });
  if (!p.success) back(`/einstellungen/tage/${dayId}`, "Bitte Uhrzeit und Namen angeben.", "error");
  const created = await insertParade(dayId, p.data.startTime, p.data.name, p.data.location || null);
  await markChanged(dayId);
  await audit(user.id, "angelegt", "parade", created.id, p.data);
  back(`/einstellungen/tage/${dayId}`, `Aufzug „${created.name}“ hinzugefügt.`);
}

/** Speichert Uhrzeit, Name, Ort und Besetzungsgrößen eines Aufzugs. */
export async function updateParade(paradeId: string, f: FormData) {
  const user = await requireAdmin();
  const old = await paradeById(paradeId);
  const path = `/einstellungen/tage/${old.dayId}`;
  const p = paradeSchema.safeParse({ startTime: str(f, "startTime"), name: str(f, "name"), location: str(f, "location") });
  if (!p.success) back(path, "Bitte Uhrzeit und Namen angeben.", "error");
  await db.update(schema.parades).set({ ...p.data, location: p.data.location || null }).where(eq(schema.parades.id, paradeId));
  for (const d of await getDances()) {
    const size = Math.max(0, Math.min(50, Number(f.get(`size_${d.id}`)) || 0));
    await db
      .insert(schema.paradeSlots)
      .values({ paradeId, danceId: d.id, size })
      .onConflictDoUpdate({ target: [schema.paradeSlots.paradeId, schema.paradeSlots.danceId], set: { size } });
  }
  await markChanged(old.dayId);
  await audit(user.id, "bearbeitet", "parade", paradeId, p.data);
  back(path, "Aufzug gespeichert. Neue Besetzungsgrößen gelten ab der nächsten Einteilung.");
}

export async function deleteParade(paradeId: string) {
  const user = await requireAdmin();
  const p = await paradeById(paradeId);
  await db.delete(schema.parades).where(eq(schema.parades.id, paradeId));
  await markChanged(p.dayId);
  await audit(user.id, "gelöscht", "parade", paradeId, { name: p.name });
  back(`/einstellungen/tage/${p.dayId}`, `Aufzug „${p.name}“ gelöscht.`);
}

/** Abmeldung für einen einzelnen Aufzug (Person ist am Tag da, aber nicht bei diesem Aufzug). */
export async function toggleParadeAbsence(paradeId: string, dancerId: string, absent: boolean) {
  const user = await requireAdmin();
  const p = await paradeById(paradeId);
  if (absent) {
    await db.insert(schema.paradeAbsences).values({ paradeId, dancerId }).onConflictDoNothing();
    await db.delete(schema.assignments).where(and(eq(schema.assignments.paradeId, paradeId), eq(schema.assignments.dancerId, dancerId)));
  } else {
    await db.delete(schema.paradeAbsences).where(and(eq(schema.paradeAbsences.paradeId, paradeId), eq(schema.paradeAbsences.dancerId, dancerId)));
  }
  await markChanged(p.dayId);
  await audit(user.id, absent ? "abwesend_aufzug" : "anwesend_aufzug", "parade", paradeId, { dancerId });
  back(`/einstellungen/tage/${p.dayId}#abmeldungen`);
}

/* ================================================================== */
/* Tänzer                                                              */
/* ================================================================== */

function dancerValues(f: FormData) {
  const firstName = str(f, "firstName");
  const lastName = str(f, "lastName");
  if (!firstName || !lastName) return null;
  const max = str(f, "maxDancesPerParade");
  return {
    firstName,
    lastName,
    role: str(f, "role") || null,
    restrictions: str(f, "restrictions") || null,
    maxDancesPerParade: max ? Math.max(1, Number(max)) : null,
    active: f.get("active") !== null,
  };
}

export async function createDancer(f: FormData) {
  const user = await requireAdmin();
  const v = dancerValues(f);
  if (!v) back("/einstellungen/taenzer/neu", "Vor- und Nachname sind Pflicht.", "error");
  const [d] = await db.insert(schema.dancers).values({ ...v, active: true }).returning();
  const danceIds = f.getAll("dances").map(Number);
  if (danceIds.length) await db.insert(schema.dancerDances).values(danceIds.map((danceId) => ({ dancerId: d.id, danceId })));
  await audit(user.id, "angelegt", "dancer", d.id);
  back(`/einstellungen/taenzer/${d.id}`, "Tänzer angelegt. Jetzt optional ein Konto anlegen, damit die Person die App nutzen kann.");
}

export async function updateDancer(dancerId: string, f: FormData) {
  const user = await requireAdmin();
  const v = dancerValues(f);
  if (!v) back(`/einstellungen/taenzer/${dancerId}`, "Vor- und Nachname sind Pflicht.", "error");
  const danceIds = f.getAll("dances").map(Number);
  await db.transaction(async (tx) => {
    await tx.update(schema.dancers).set(v).where(eq(schema.dancers.id, dancerId));
    await tx.delete(schema.dancerDances).where(eq(schema.dancerDances.dancerId, dancerId));
    if (danceIds.length) await tx.insert(schema.dancerDances).values(danceIds.map((danceId) => ({ dancerId, danceId })));
  });
  await audit(user.id, "bearbeitet", "dancer", dancerId, { tänze: danceIds });
  back(`/einstellungen/taenzer/${dancerId}`, "Gespeichert.");
}

export async function deleteDancer(dancerId: string) {
  const user = await requireAdmin();
  await db.delete(schema.dancers).where(eq(schema.dancers.id, dancerId));
  await audit(user.id, "gelöscht", "dancer", dancerId);
  back("/einstellungen/taenzer", "Tänzer gelöscht.");
}

export async function inviteUser(f: FormData) {
  const admin = await requireAdmin();
  const email = str(f, "email").toLowerCase();
  const dancerId = str(f, "dancerId") || null;
  const role = f.get("role") === "admin" ? "admin" : "dancer";
  const path = dancerId ? `/einstellungen/taenzer/${dancerId}` : "/einstellungen/regeln";
  if (!z.string().email().safeParse(email).success) back(path, "Bitte eine gültige E-Mail-Adresse angeben.", "error");
  const token = newToken();
  const values = { inviteTokenHash: sha256(token), inviteExpiresAt: new Date(Date.now() + 14 * 86400_000) };
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (existing) {
    if (dancerId && existing.dancerId && existing.dancerId !== dancerId) back(path, "Diese E-Mail gehört bereits zu einem anderen Tänzer.", "error");
    await db.update(schema.users).set({ ...values, dancerId: dancerId ?? existing.dancerId }).where(eq(schema.users.id, existing.id));
  } else {
    await db.insert(schema.users).values({ email, role, dancerId, ...values });
  }
  await audit(admin.id, "eingeladen", "user", email, { role });
  back(`${path}?einladung=${token}`, "Einladungslink erstellt (14 Tage gültig). Bitte an die Person weitergeben.");
}

/* ================================================================== */
/* Regeln                                                              */
/* ================================================================== */

export async function saveSettings(f: FormData) {
  const user = await requireAdmin();
  const max = Math.max(1, Math.min(5, Number(f.get("maxDancesPerParade")) || 2));
  await setSetting("maxDancesPerParade", max);
  for (const d of await getDances()) {
    const size = Math.max(0, Math.min(50, Number(f.get(`default_${d.id}`)) || 0));
    await db.update(schema.dances).set({ defaultSize: size }).where(eq(schema.dances.id, d.id));
  }
  await db.delete(schema.danceConflicts);
  const pairs = f.getAll("conflict").map(String);
  if (pairs.length)
    await db.insert(schema.danceConflicts).values(
      pairs.map((p) => {
        const [a, b] = p.split("-").map(Number);
        return { danceA: a, danceB: b };
      }),
    );
  await audit(user.id, "einstellungen", "settings", null, { max, pairs });
  back("/einstellungen/regeln", "Regeln gespeichert.");
}

/* ================================================================== */
/* Für alle: Passwort & Push                                           */
/* ================================================================== */

export async function changePassword(f: FormData) {
  const u = await requireUser();
  const [row] = await db.select().from(schema.users).where(eq(schema.users.id, u.id));
  if (!row.passwordHash || !(await verifyPassword(str(f, "current"), row.passwordHash)))
    back("/einstellungen/profil", "Aktuelles Passwort ist falsch.", "error");
  const next = String(f.get("next") ?? "");
  if (next.length < 8) back("/einstellungen/profil", "Das neue Passwort braucht mindestens 8 Zeichen.", "error");
  await db.update(schema.users).set({ passwordHash: await hashPassword(next) }).where(eq(schema.users.id, u.id));
  back("/einstellungen/profil", "Passwort geändert.");
}

const subSchema = z.object({ endpoint: z.string().url(), keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }) });

export async function savePushSubscription(sub: unknown) {
  const u = await requireUser();
  const s = subSchema.parse(sub);
  await db
    .insert(schema.pushSubscriptions)
    .values({ userId: u.id, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth })
    .onConflictDoUpdate({ target: schema.pushSubscriptions.endpoint, set: { userId: u.id, p256dh: s.keys.p256dh, auth: s.keys.auth } });
  return { ok: true };
}

export async function removePushSubscription(endpoint: string) {
  const u = await requireUser();
  await db
    .delete(schema.pushSubscriptions)
    .where(and(eq(schema.pushSubscriptions.endpoint, endpoint), eq(schema.pushSubscriptions.userId, u.id)));
  return { ok: true };
}

/** Testnachricht an die eigenen Geräte. */
export async function sendTestPush() {
  const u = await requireUser();
  const webpush = await import("web-push");
  if (!process.env.VAPID_PRIVATE_KEY) return { ok: false, reason: "Push ist auf dem Server nicht eingerichtet." };
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@example.org", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY);
  const subs = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, u.id));
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: "Testnachricht", body: "Push-Benachrichtigungen funktionieren auf diesem Gerät.", url: "/einteilung" }),
      );
      sent++;
    } catch {
      /* Gerät nicht erreichbar */
    }
  }
  return { ok: sent > 0, sent };
}
