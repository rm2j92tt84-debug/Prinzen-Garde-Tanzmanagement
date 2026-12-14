"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, desc, eq, inArray, lte, gte } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireAdmin, newToken, sha256 } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { getDances, loadDay, markChanged, publishDay, runAllocation } from "@/lib/days";
import { setSetting } from "@/lib/settings";
import { matchNames, splitNames, type NameMatch } from "@/lib/names";

/** Zurück zur Seite mit einer Meldung (wird oben auf der Seite angezeigt). */
function back(path: string, msg?: string, tone: "success" | "error" | "warn" = "success"): never {
  revalidatePath(path);
  if (!msg) redirect(path);
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}msg=${encodeURIComponent(msg)}&tone=${tone}`);
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function dayOfParade(paradeId: string) {
  const [p] = await db.select().from(schema.parades).where(eq(schema.parades.id, paradeId));
  if (!p) throw new Error("Aufzug nicht gefunden");
  return p;
}

/* ------------------------------------------------------------------ */
/* Aufzugstage                                                         */
/* ------------------------------------------------------------------ */

async function seasonFor(date: string) {
  const [s] = await db
    .select()
    .from(schema.seasons)
    .where(and(lte(schema.seasons.startsOn, date), gte(schema.seasons.endsOn, date)))
    .limit(1);
  if (s) return s;
  // Keine passende Session: Session automatisch anlegen (11.11. bis Aschermittwoch ~ Ende Februar/März)
  const d = new Date(`${date}T12:00:00`);
  const startYear = d.getMonth() >= 10 ? d.getFullYear() : d.getFullYear() - 1;
  const [created] = await db
    .insert(schema.seasons)
    .values({
      name: `Session ${startYear}/${String(startYear + 1).slice(2)}`,
      startsOn: `${startYear}-11-01`,
      endsOn: `${startYear + 1}-10-31`,
    })
    .returning();
  return created;
}

export async function createDay(f: FormData) {
  const user = await requireAdmin();
  const date = str(f, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) back("/admin/neu", "Bitte ein gültiges Datum wählen.", "error");
  const season = await seasonFor(date);
  const [day] = await db
    .insert(schema.paradeDays)
    .values({ seasonId: season.id, date, title: str(f, "title") || null })
    .returning();
  // Optional direkt Aufzüge anlegen (Zeilen "HH:MM Name @ Ort")
  const lines = str(f, "parades").split("\n").map((l) => l.trim()).filter(Boolean);
  const dances = await getDances();
  for (const line of lines) {
    const m = line.match(/^(\d{1,2})[:.](\d{2})\s*(?:uhr)?\s*[-–]?\s*(.+?)(?:\s*@\s*(.+))?$/i);
    if (!m) continue;
    const [p] = await db
      .insert(schema.parades)
      .values({ dayId: day.id, startTime: `${m[1].padStart(2, "0")}:${m[2]}`, name: m[3], location: m[4] ?? null })
      .returning();
    await db.insert(schema.paradeSlots).values(dances.map((d) => ({ paradeId: p.id, danceId: d.id, size: d.defaultSize })));
  }
  await audit(user.id, "angelegt", "parade_day", day.id, { date });
  back(`/admin/tage/${day.id}`, "Aufzugstag angelegt.");
}

export async function updateDay(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const date = str(f, "date");
  await db
    .update(schema.paradeDays)
    .set({ date, title: str(f, "title") || null })
    .where(eq(schema.paradeDays.id, dayId));
  await markChanged(dayId);
  await audit(user.id, "bearbeitet", "parade_day", dayId, { date });
  back(`/admin/tage/${dayId}`, "Gespeichert.");
}

export async function deleteDay(dayId: string) {
  const user = await requireAdmin();
  await db.delete(schema.paradeDays).where(eq(schema.paradeDays.id, dayId));
  await audit(user.id, "gelöscht", "parade_day", dayId);
  back("/admin/tage", "Aufzugstag gelöscht.");
}

/* ------------------------------------------------------------------ */
/* Aufzüge                                                             */
/* ------------------------------------------------------------------ */

const paradeSchema = z.object({
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  name: z.string().min(1),
  location: z.string().optional(),
});

export async function addParade(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const parsed = paradeSchema.safeParse({ startTime: str(f, "startTime"), name: str(f, "name"), location: str(f, "location") });
  if (!parsed.success) back(`/admin/tage/${dayId}`, "Bitte Uhrzeit und Namen angeben.", "error");
  const dances = await getDances();
  const [p] = await db
    .insert(schema.parades)
    .values({ dayId, ...parsed.data, location: parsed.data.location || null })
    .returning();
  await db.insert(schema.paradeSlots).values(dances.map((d) => ({ paradeId: p.id, danceId: d.id, size: d.defaultSize })));
  await markChanged(dayId);
  await audit(user.id, "angelegt", "parade", p.id, parsed.data);
  back(`/admin/tage/${dayId}`, `Aufzug „${p.name}“ hinzugefügt.`);
}

export async function updateParade(paradeId: string, f: FormData) {
  const user = await requireAdmin();
  const p = await dayOfParade(paradeId);
  const parsed = paradeSchema.safeParse({ startTime: str(f, "startTime"), name: str(f, "name"), location: str(f, "location") });
  if (!parsed.success) back(`/admin/aufzuege/${paradeId}`, "Bitte Uhrzeit und Namen angeben.", "error");
  // Verschieben auf einen anderen Aufzugstag
  const newDay = str(f, "dayId") || p.dayId;
  await db
    .update(schema.parades)
    .set({ ...parsed.data, location: parsed.data.location || null, dayId: newDay })
    .where(eq(schema.parades.id, paradeId));
  if (newDay !== p.dayId) {
    // Anwesenheit des neuen Tages gilt – Einteilungen des alten Tages passen nicht mehr.
    await db.delete(schema.assignments).where(and(eq(schema.assignments.paradeId, paradeId), eq(schema.assignments.locked, false)));
    await markChanged(newDay);
  }
  await markChanged(p.dayId);
  await audit(user.id, "bearbeitet", "parade", paradeId, { ...parsed.data, dayId: newDay });
  back(`/admin/aufzuege/${paradeId}`, newDay !== p.dayId ? "Aufzug verschoben. Nicht gesperrte Einteilungen wurden entfernt." : "Gespeichert.");
}

export async function deleteParade(paradeId: string) {
  const user = await requireAdmin();
  const p = await dayOfParade(paradeId);
  await db.delete(schema.parades).where(eq(schema.parades.id, paradeId));
  await markChanged(p.dayId);
  await audit(user.id, "gelöscht", "parade", paradeId, { name: p.name });
  back(`/admin/tage/${p.dayId}`, `Aufzug „${p.name}“ gelöscht.`);
}

export async function setSlotSizes(paradeId: string, f: FormData) {
  const user = await requireAdmin();
  const p = await dayOfParade(paradeId);
  const dances = await getDances();
  const warn: string[] = [];
  for (const d of dances) {
    const size = Math.max(0, Math.min(50, Number(f.get(`size_${d.id}`) ?? d.defaultSize) || 0));
    await db
      .insert(schema.paradeSlots)
      .values({ paradeId, danceId: d.id, size })
      .onConflictDoUpdate({ target: [schema.paradeSlots.paradeId, schema.paradeSlots.danceId], set: { size } });
    const assigned = await db
      .select()
      .from(schema.assignments)
      .where(and(eq(schema.assignments.paradeId, paradeId), eq(schema.assignments.danceId, d.id)));
    if (assigned.length > size) warn.push(`${d.name}: ${assigned.length} eingeteilt, aber nur ${size} Plätze`);
  }
  await markChanged(p.dayId);
  await audit(user.id, "besetzungsgrößen", "parade", paradeId);
  back(`/admin/aufzuege/${paradeId}`, warn.length ? `Gespeichert. Achtung – ${warn.join("; ")}. Bitte Personen entfernen.` : "Besetzungsgrößen gespeichert.", warn.length ? "warn" : "success");
}

/* ------------------------------------------------------------------ */
/* Anwesenheit                                                         */
/* ------------------------------------------------------------------ */

export async function saveAttendance(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const ids = f.getAll("present").map(String);
  await db.transaction(async (tx) => {
    await tx.delete(schema.dayAttendance).where(eq(schema.dayAttendance.dayId, dayId));
    if (ids.length) await tx.insert(schema.dayAttendance).values(ids.map((dancerId) => ({ dayId, dancerId })));
    await tx.update(schema.paradeDays).set({ attendanceConfirmedAt: new Date() }).where(eq(schema.paradeDays.id, dayId));
  });
  // Nicht mehr anwesende Personen aus nicht gesperrten Einteilungen entfernen
  const loaded = await loadDay(dayId);
  const removed = loaded!.parades
    .flatMap((p) => p.assignments)
    .filter((a) => !ids.includes(a.dancerId) && !a.locked);
  if (removed.length) await db.delete(schema.assignments).where(inArray(schema.assignments.id, removed.map((a) => a.id)));
  await markChanged(dayId);
  await audit(user.id, "anwesenheit_bestätigt", "parade_day", dayId, { anzahl: ids.length, entfernt: removed.length });
  back(
    `/admin/tage/${dayId}`,
    `Anwesenheit bestätigt: ${ids.length} Tänzer.` + (removed.length ? ` ${removed.length} Einteilung(en) abwesender Personen entfernt.` : ""),
  );
}

/** Gleicht eingefügte Namen mit der Datenbank ab (für die Kontrollansicht). */
export async function matchAttendanceText(text: string): Promise<NameMatch[]> {
  await requireAdmin();
  const dancers = await db
    .select({ id: schema.dancers.id, firstName: schema.dancers.firstName, lastName: schema.dancers.lastName })
    .from(schema.dancers)
    .where(eq(schema.dancers.active, true));
  return matchNames(splitNames(text), dancers);
}

export async function toggleParadeAbsence(paradeId: string, dancerId: string, absent: boolean) {
  const user = await requireAdmin();
  const p = await dayOfParade(paradeId);
  if (absent) {
    await db.insert(schema.paradeAbsences).values({ paradeId, dancerId }).onConflictDoNothing();
    await db
      .delete(schema.assignments)
      .where(and(eq(schema.assignments.paradeId, paradeId), eq(schema.assignments.dancerId, dancerId), eq(schema.assignments.locked, false)));
  } else {
    await db
      .delete(schema.paradeAbsences)
      .where(and(eq(schema.paradeAbsences.paradeId, paradeId), eq(schema.paradeAbsences.dancerId, dancerId)));
  }
  await markChanged(p.dayId);
  await audit(user.id, absent ? "abwesend_aufzug" : "anwesend_aufzug", "parade", paradeId, { dancerId });
  back(`/admin/aufzuege/${paradeId}#anwesenheit`);
}

/* ------------------------------------------------------------------ */
/* Auslosung                                                           */
/* ------------------------------------------------------------------ */

function summarize(r: Awaited<ReturnType<typeof runAllocation>>) {
  const missing = r.shortages.reduce((s, x) => s + x.missing, 0);
  let msg = "Einteilung erstellt.";
  if (r.kept) msg += ` ${r.kept} gesperrte Einträge wurden beibehalten.`;
  if (missing) msg += ` Achtung: ${missing} Platz/Plätze konnten mangels berechtigter Tänzer nicht besetzt werden.`;
  if (r.warnings.length) msg += ` Hinweise: ${r.warnings.length}.`;
  return { msg, tone: missing || r.warnings.length ? ("warn" as const) : ("success" as const) };
}

export async function allocateWholeDay(dayId: string) {
  const user = await requireAdmin();
  const loaded = await loadDay(dayId);
  if (!loaded?.attendance.size) back(`/admin/tage/${dayId}`, "Bitte zuerst die Anwesenheit erfassen.", "error");
  const { msg, tone } = summarize(await runAllocation(dayId, user.id));
  back(`/admin/tage/${dayId}`, msg, tone);
}

export async function allocateParade(paradeId: string) {
  const user = await requireAdmin();
  const p = await dayOfParade(paradeId);
  const { msg, tone } = summarize(await runAllocation(p.dayId, user.id, [{ paradeId }]));
  back(`/admin/aufzuege/${paradeId}`, msg, tone);
}

export async function allocateDance(paradeId: string, danceId: number) {
  const user = await requireAdmin();
  const p = await dayOfParade(paradeId);
  const { msg, tone } = summarize(await runAllocation(p.dayId, user.id, [{ paradeId, danceId }]));
  back(`/admin/aufzuege/${paradeId}`, msg, tone);
}

/* ------------------------------------------------------------------ */
/* Manuelle Korrekturen                                                */
/* ------------------------------------------------------------------ */

/** Prüft die harten Regeln für einen manuellen Eintrag. Liefert Fehler oder Warnungen. */
async function checkManual(paradeId: string, danceId: number, dancerId: string) {
  const loaded = await loadDay((await dayOfParade(paradeId)).dayId);
  const parade = loaded!.parades.find((p) => p.id === paradeId)!;
  const [elig] = await db
    .select()
    .from(schema.dancerDances)
    .where(and(eq(schema.dancerDances.dancerId, dancerId), eq(schema.dancerDances.danceId, danceId)));
  if (!elig) return { error: "Diese Person ist für diesen Tanz nicht berechtigt." };
  if (!parade.present.includes(dancerId)) return { error: "Diese Person ist bei diesem Aufzug nicht anwesend." };
  if (parade.assignments.some((a) => a.danceId === danceId && a.dancerId === dancerId))
    return { error: "Diese Person ist in dieser Besetzung bereits eingeteilt." };
  const mine = parade.assignments.filter((a) => a.dancerId === dancerId);
  const [dancer] = await db.select().from(schema.dancers).where(eq(schema.dancers.id, dancerId));
  const { getSettings } = await import("@/lib/settings");
  const max = dancer.maxDancesPerParade ?? (await getSettings()).maxDancesPerParade;
  const conflicts = await db.select().from(schema.danceConflicts);
  const warnings: string[] = [];
  if (mine.length >= max) warnings.push(`${dancer.firstName} hat in diesem Aufzug damit mehr als ${max} Tänze`);
  if (mine.some((a) => conflicts.some((c) => (c.danceA === danceId && c.danceB === a.danceId) || (c.danceB === danceId && c.danceA === a.danceId))))
    warnings.push("unzulässige Tanzkombination im selben Aufzug");
  return { parade, warnings };
}

export async function addAssignment(paradeId: string, danceId: number, f: FormData) {
  const user = await requireAdmin();
  const dancerId = str(f, "dancerId");
  const path = `/admin/aufzuege/${paradeId}`;
  if (!dancerId) back(path, "Bitte eine Person auswählen.", "error");
  const check = await checkManual(paradeId, danceId, dancerId);
  if ("error" in check) back(path, check.error!, "error");
  const size = check.parade!.slots.find((s) => s.danceId === danceId)?.size ?? 0;
  if (check.parade!.assignments.filter((a) => a.danceId === danceId).length >= size)
    back(path, "Die Besetzung ist bereits voll. Bitte erst jemanden entfernen oder die Besetzungsgröße erhöhen.", "error");
  await db.insert(schema.assignments).values({ paradeId, danceId, dancerId, locked: true, source: "manual" });
  await markChanged(check.parade!.dayId);
  await audit(user.id, "manuell_hinzugefügt", "assignment", paradeId, { danceId, dancerId });
  back(path, check.warnings!.length ? `Hinzugefügt (gesperrt). Hinweis: ${check.warnings!.join(", ")}.` : "Hinzugefügt und gesperrt.", check.warnings!.length ? "warn" : "success");
}

export async function replaceAssignment(assignmentId: string, f: FormData) {
  const user = await requireAdmin();
  const [a] = await db.select().from(schema.assignments).where(eq(schema.assignments.id, assignmentId));
  if (!a) back("/admin/tage", "Eintrag nicht gefunden.", "error");
  const path = `/admin/aufzuege/${a.paradeId}`;
  const dancerId = str(f, "dancerId");
  if (!dancerId) back(path, "Bitte eine Person auswählen.", "error");
  const check = await checkManual(a.paradeId, a.danceId, dancerId);
  if ("error" in check) back(path, check.error!, "error");
  await db
    .update(schema.assignments)
    .set({ dancerId, locked: true, source: "manual" })
    .where(eq(schema.assignments.id, assignmentId));
  await markChanged(check.parade!.dayId);
  await audit(user.id, "ausgetauscht", "assignment", assignmentId, { von: a.dancerId, zu: dancerId });
  back(path, check.warnings!.length ? `Ausgetauscht (gesperrt). Hinweis: ${check.warnings!.join(", ")}.` : "Ausgetauscht und gesperrt.", check.warnings!.length ? "warn" : "success");
}

export async function removeAssignment(assignmentId: string) {
  const user = await requireAdmin();
  const [a] = await db.delete(schema.assignments).where(eq(schema.assignments.id, assignmentId)).returning();
  if (!a) back("/admin/tage");
  const p = await dayOfParade(a.paradeId);
  await markChanged(p.dayId);
  await audit(user.id, "entfernt", "assignment", assignmentId, { dancerId: a.dancerId, danceId: a.danceId });
  back(`/admin/aufzuege/${a.paradeId}`, "Entfernt. Der Platz ist jetzt frei.");
}

export async function toggleLock(assignmentId: string) {
  const user = await requireAdmin();
  const [a] = await db.select().from(schema.assignments).where(eq(schema.assignments.id, assignmentId));
  if (!a) back("/admin/tage");
  await db.update(schema.assignments).set({ locked: !a.locked }).where(eq(schema.assignments.id, assignmentId));
  await audit(user.id, a.locked ? "entsperrt" : "gesperrt", "assignment", assignmentId);
  back(`/admin/aufzuege/${a.paradeId}`);
}

export async function setDanceLock(paradeId: string, danceId: number, locked: boolean) {
  const user = await requireAdmin();
  await db
    .update(schema.assignments)
    .set({ locked })
    .where(and(eq(schema.assignments.paradeId, paradeId), eq(schema.assignments.danceId, danceId)));
  await audit(user.id, locked ? "tanz_gesperrt" : "tanz_entsperrt", "parade", paradeId, { danceId });
  back(`/admin/aufzuege/${paradeId}`, locked ? "Besetzung gesperrt." : "Besetzung entsperrt.");
}

/* ------------------------------------------------------------------ */
/* Veröffentlichung                                                    */
/* ------------------------------------------------------------------ */

export async function publish(dayId: string, allowShortages: boolean) {
  const user = await requireAdmin();
  const r = await publishDay(dayId, user.id, allowShortages);
  if (!r.ok) {
    const n = r.shortages.reduce((s, x) => s + x.missing, 0);
    back(`/admin/tage/${dayId}?bestaetigen=1`, `Es sind noch ${n} Plätze unbesetzt. Bitte prüfen oder bewusst trotzdem veröffentlichen.`, "warn");
  }
  back(`/admin/tage/${dayId}`, `Version ${r.version} veröffentlicht. ${r.notified} Tänzer wurden benachrichtigt.`);
}

/* ------------------------------------------------------------------ */
/* Tänzer                                                              */
/* ------------------------------------------------------------------ */

const dancerSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  role: z.string().optional(),
  restrictions: z.string().optional(),
  maxDancesPerParade: z.string().optional(),
});

function dancerValues(f: FormData) {
  const p = dancerSchema.safeParse({
    firstName: str(f, "firstName"),
    lastName: str(f, "lastName"),
    role: str(f, "role"),
    restrictions: str(f, "restrictions"),
    maxDancesPerParade: str(f, "maxDancesPerParade"),
  });
  if (!p.success) return null;
  return {
    firstName: p.data.firstName,
    lastName: p.data.lastName,
    role: p.data.role || null,
    restrictions: p.data.restrictions || null,
    maxDancesPerParade: p.data.maxDancesPerParade ? Math.max(1, Number(p.data.maxDancesPerParade)) : null,
    active: f.get("active") !== null,
  };
}

export async function createDancer(f: FormData) {
  const user = await requireAdmin();
  const v = dancerValues(f);
  if (!v) back("/admin/taenzer/neu", "Vor- und Nachname sind Pflicht.", "error");
  const [d] = await db.insert(schema.dancers).values({ ...v, active: true }).returning();
  const danceIds = f.getAll("dances").map(Number);
  if (danceIds.length) await db.insert(schema.dancerDances).values(danceIds.map((danceId) => ({ dancerId: d.id, danceId })));
  await audit(user.id, "angelegt", "dancer", d.id, { name: `${d.firstName} ${d.lastName}` });
  back(`/admin/taenzer/${d.id}`, "Tänzer angelegt.");
}

export async function updateDancer(dancerId: string, f: FormData) {
  const user = await requireAdmin();
  const v = dancerValues(f);
  if (!v) back(`/admin/taenzer/${dancerId}`, "Vor- und Nachname sind Pflicht.", "error");
  const danceIds = f.getAll("dances").map(Number);
  await db.transaction(async (tx) => {
    await tx.update(schema.dancers).set(v).where(eq(schema.dancers.id, dancerId));
    await tx.delete(schema.dancerDances).where(eq(schema.dancerDances.dancerId, dancerId));
    if (danceIds.length) await tx.insert(schema.dancerDances).values(danceIds.map((danceId) => ({ dancerId, danceId })));
  });
  await audit(user.id, "bearbeitet", "dancer", dancerId, { ...v, tänze: danceIds });
  back(`/admin/taenzer/${dancerId}`, "Gespeichert. Neue Berechtigungen gelten für künftige Auslosungen.");
}

export async function deleteDancer(dancerId: string) {
  const user = await requireAdmin();
  const [d] = await db.delete(schema.dancers).where(eq(schema.dancers.id, dancerId)).returning();
  await audit(user.id, "gelöscht", "dancer", dancerId, { name: d ? `${d.firstName} ${d.lastName}` : null });
  back("/admin/taenzer", "Tänzer gelöscht.");
}

/** Legt ein Konto an (oder erneuert die Einladung) und zeigt den Einladungslink einmalig an. */
export async function inviteUser(f: FormData) {
  const admin = await requireAdmin();
  const email = str(f, "email").toLowerCase();
  const dancerId = str(f, "dancerId") || null;
  const role = f.get("role") === "admin" ? "admin" : "dancer";
  const path = dancerId ? `/admin/taenzer/${dancerId}` : "/admin/einstellungen";
  if (!z.string().email().safeParse(email).success) back(path, "Bitte eine gültige E-Mail-Adresse angeben.", "error");
  const token = newToken();
  const values = { inviteTokenHash: sha256(token), inviteExpiresAt: new Date(Date.now() + 14 * 86400_000) };
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (existing) {
    if (dancerId && existing.dancerId && existing.dancerId !== dancerId)
      back(path, "Diese E-Mail gehört bereits zu einem anderen Tänzer.", "error");
    await db.update(schema.users).set({ ...values, dancerId: dancerId ?? existing.dancerId }).where(eq(schema.users.id, existing.id));
  } else {
    await db.insert(schema.users).values({ email, role, dancerId, ...values });
  }
  await audit(admin.id, "eingeladen", "user", email, { role });
  back(`${path}?einladung=${token}`, "Einladungslink erstellt (14 Tage gültig). Bitte an die Person weitergeben.");
}

/* ------------------------------------------------------------------ */
/* Einstellungen                                                       */
/* ------------------------------------------------------------------ */

export async function saveSettings(f: FormData) {
  const user = await requireAdmin();
  const max = Math.max(1, Math.min(5, Number(f.get("maxDancesPerParade")) || 2));
  await setSetting("maxDancesPerParade", max);
  const dances = await getDances();
  for (const d of dances) {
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
  back("/admin/einstellungen", "Einstellungen gespeichert.");
}

export async function latestPublication(dayId: string) {
  await requireAdmin();
  const [p] = await db
    .select()
    .from(schema.publications)
    .where(eq(schema.publications.dayId, dayId))
    .orderBy(desc(schema.publications.version))
    .limit(1);
  return p ?? null;
}
