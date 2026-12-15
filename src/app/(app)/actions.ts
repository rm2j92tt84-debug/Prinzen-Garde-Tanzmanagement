"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, desc, eq, gte, inArray, isNull, lte, notInArray, or } from "drizzle-orm";
import type { Snapshot } from "@/lib/published";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireAdmin, requireUser, hashPassword, verifyPassword, newToken, resetAccount, destroySession, ROLE_LABEL } from "@/lib/auth";
import { LEGAL_FIELDS, type Legal } from "@/lib/legal";
import { audit } from "@/lib/audit";
import { sendPushToUsers } from "@/lib/push";
import { ensureDayParade, formatDate, getDances, loadDay, markChanged, notifyDancers, publishDay, publishedDancerIds, runAllocation } from "@/lib/days";
import { getSettings, setSetting } from "@/lib/settings";
import { GROUPS, GROUP_KEYS, KORPS, FORMATIONS, activeVariant, effectiveGroup, positionOf, type Group, type PositionRules } from "@/lib/formations";
import { needsErfahren } from "@/lib/allocation/engine";
import { normalizePhone, formatPhone } from "@/lib/phone";
import { matchNames, splitNames, type NameMatch } from "@/lib/names";

type Tone = "success" | "error" | "warn";

/** Zurück zur Seite mit einer Meldung. */
function back(path: string, msg?: string, tone: Tone = "success"): never {
  revalidatePath("/", "layout");
  if (!msg) redirect(path);
  // Sprungziel (#…) muss hinter den Parametern stehen, sonst kommt die Meldung nicht an
  const [base, hash] = path.split("#");
  const sep = base.includes("?") ? "&" : "?";
  redirect(`${base}${sep}msg=${encodeURIComponent(msg)}&tone=${tone}${hash ? `#${hash}` : ""}`);
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Nur interne Rücksprungziele zulassen. */
const safeReturn = (f: FormData, fallback: string) => {
  const r = str(f, "returnTo");
  return r.startsWith("/") && !r.startsWith("//") ? r : fallback;
};

/* ================================================================== */
/* Einteilung: Bearbeiten-Modus – Änderungen sammeln, erst beim        */
/* Speichern veröffentlichen und per Push benachrichtigen              */
/* ================================================================== */

/** Prüft, ob eine Person eine Position laut Regeln tanzen darf. */
async function checkPosition(dayId: string, danceId: number, positionKey: string, dancerId: string) {
  const loaded = await loadDay(dayId);
  if (!loaded) return { error: "Aufzugstag nicht gefunden." } as const;
  const parade = loaded.parades[0];
  const dance = (await getDances()).find((d) => d.id === danceId);
  const pos = dance && positionOf(dance.key, positionKey);
  if (!dance || !pos) return { error: "Position nicht gefunden." } as const;
  const [d] = await db.select().from(schema.dancers).where(eq(schema.dancers.id, dancerId));
  if (!d) return { error: "Person nicht gefunden." } as const;
  const [elig] = await db
    .select()
    .from(schema.dancerDances)
    .where(and(eq(schema.dancerDances.dancerId, dancerId), eq(schema.dancerDances.danceId, danceId)));
  if (!elig) return { error: "Diese Person ist für diesen Tanz nicht berechtigt." } as const;
  if (!parade.present.includes(dancerId)) return { error: "Diese Person ist an diesem Tag nicht anwesend." } as const;
  const group = effectiveGroup(d.korps, d.dancesAs);
  const { positionRules } = await getSettings();
  if (!group || !(positionRules[dance.key]?.[pos.role] ?? []).includes(group))
    return { error: `${pos.label} darf laut Regeln nicht von ${group ? GROUPS[group] : "dieser Person"} getanzt werden.` } as const;
  const { special } = await getSettings();
  if (special.tiefschritt && pos.tiefschritt && !d.tiefschritt) return { error: "Diese Position erfordert Tiefschritte." } as const;
  // Führungsposition? Hängt von der Besetzung ab, die nach der Änderung vorliegt.
  const filled = new Set(parade.assignments.filter((a) => a.danceId === danceId && a.position && a.dancerId !== dancerId).map((a) => a.position!));
  filled.add(positionKey);
  const v = activeVariant(FORMATIONS[dance.key], filled);
  if (needsErfahren(dance.key, v, positionKey, special) && !d.erfahren)
    return { error: `${pos.label} ist eine Führungsposition – nur für Tanzerfahrene.` } as const;
  return { parade, pos } as const;
}

/** Ohne den Bearbeiten-Parameter zurück zur Einteilung. */
const viewPath = (path: string) => {
  const u = new URL(path, "http://x");
  for (const k of ["edit", "pos", "msg", "tone"]) u.searchParams.delete(k);
  return u.pathname + u.search;
};

/** Bearbeitung abschließen: alle gesammelten Änderungen veröffentlichen, Betroffene per Push informieren. */
export async function saveEdits(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const path = viewPath(safeReturn(f, "/einteilung"));
  const r = await publishDay(dayId, user.id, true);
  if (!r.ok) back(path, "Speichern nicht möglich.", "error");
  back(path, r.notified ? `Gespeichert und veröffentlicht – ${r.notified} betroffene Tänzer benachrichtigt.` : "Gespeichert. Für keinen Tänzer hat sich etwas geändert.");
}

/** Bearbeitung verwerfen: zurück auf den zuletzt veröffentlichten Stand. */
export async function discardEdits(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const path = viewPath(safeReturn(f, "/einteilung"));
  const loaded = await loadDay(dayId);
  if (!loaded) back(path, "Aufzugstag nicht gefunden.", "error");
  const [pub] = await db.select().from(schema.publications).where(eq(schema.publications.dayId, dayId)).orderBy(desc(schema.publications.version)).limit(1);
  const snap = pub?.snapshot as Snapshot | undefined;
  if (!snap) back(path, "Es gibt noch keine veröffentlichte Einteilung, auf die zurückgesetzt werden kann.", "warn");
  const paradeIds = loaded.parades.map((p) => p.id);
  const rows = snap.parades
    .filter((p) => paradeIds.includes(p.id))
    .flatMap((p) => p.assignments.filter((a) => a.position).map((a) => ({ paradeId: p.id, danceId: a.danceId, dancerId: a.dancerId, position: a.position!, locked: false, source: "auto" as const })));
  await db.transaction(async (tx) => {
    await tx.delete(schema.assignments).where(inArray(schema.assignments.paradeId, paradeIds));
    if (rows.length) await tx.insert(schema.assignments).values(rows);
    await tx.update(schema.paradeDays).set({ status: "published" }).where(eq(schema.paradeDays.id, dayId));
  });
  await audit(user.id, "aenderungen_verworfen", "parade_day", dayId);
  back(path, "Änderungen verworfen – es gilt wieder die veröffentlichte Einteilung.");
}

/** Person auf eine Position setzen. War sie schon in diesem Tanz, wechselt sie die Position. */
export async function setPosition(dayId: string, danceId: number, positionKey: string, f: FormData) {
  const user = await requireAdmin();
  const path = safeReturn(f, "/einteilung");
  const dancerId = str(f, "dancerId");
  if (!dancerId) back(path, "Bitte eine Person auswählen.", "error");
  const c = await checkPosition(dayId, danceId, positionKey, dancerId);
  if ("error" in c) back(path, c.error, "error");
  await db.transaction(async (tx) => {
    // Position freimachen und die Person aus einer anderen Position dieses Tanzes nehmen.
    await tx
      .delete(schema.assignments)
      .where(
        and(
          eq(schema.assignments.paradeId, c.parade.id),
          eq(schema.assignments.danceId, danceId),
          or(eq(schema.assignments.position, positionKey), eq(schema.assignments.dancerId, dancerId)),
        ),
      );
    // Manuelle Einträge sind gesperrt: eine erneute Einteilung überschreibt sie nicht.
    await tx.insert(schema.assignments).values({ paradeId: c.parade.id, danceId, dancerId, position: positionKey, locked: true, source: "manual" });
    await markChanged(dayId, tx);
  });
  await audit(user.id, "position_gesetzt", "assignment", c.parade.id, { danceId, position: positionKey, dancerId });
  back(path, `${c.pos.label} besetzt – noch nicht gespeichert.`);
}

export async function clearPosition(dayId: string, danceId: number, positionKey: string, f: FormData) {
  const user = await requireAdmin();
  const path = safeReturn(f, "/einteilung");
  const loaded = await loadDay(dayId);
  if (!loaded) back(path, "Aufzugstag nicht gefunden.", "error");
  const parade = loaded.parades[0];
  await db
    .delete(schema.assignments)
    .where(and(eq(schema.assignments.paradeId, parade.id), eq(schema.assignments.danceId, danceId), eq(schema.assignments.position, positionKey)));
  await markChanged(dayId);
  await audit(user.id, "position_geleert", "assignment", parade.id, { danceId, position: positionKey });
  back(path, "Position geleert – noch nicht gespeichert.");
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
  // Abmeldungen von Personen, die jetzt nicht mehr anwesend sind, sind damit erledigt
  await db
    .update(schema.absenceReports)
    .set({ handledAt: new Date() })
    .where(and(eq(schema.absenceReports.dayId, dayId), isNull(schema.absenceReports.handledAt), notInArray(schema.absenceReports.dancerId, ids)));

  const keep = f.get("mode") !== "neu";
  const run = await runAllocation(dayId, user.id, { keep });
  const pub = await publishDay(dayId, user.id, true);

  const dances = await getDances();
  const missing = new Map<string, string>();
  for (const s of run.shortages)
    missing.set(dances.find((d) => d.id === s.danceId)!.name, s.positions.slice(0, 4).join(", ") + (s.positions.length > 4 ? " …" : ""));
  let msg = `Einteilung erstellt und veröffentlicht. ${pub.ok ? pub.notified : 0} Tänzer benachrichtigt`;
  if (pub.ok && pub.pushed < pub.notified)
    msg += pub.pushed ? ` (${pub.pushed} per Push, ${pub.notified - pub.pushed} haben Push noch nicht aktiviert).` : " (Push hat noch niemand aktiviert).";
  else msg += ".";
  if (missing.size)
    msg += ` Achtung, fällt mangels passender Tänzer aus: ${[...missing].map(([n, m]) => `${n} (nicht besetzbar: ${m})`).join("; ")}.`;
  back(`/einteilung?tag=${dayId}`, msg, missing.size ? "warn" : "success");
}

/* ================================================================== */
/* Aufzugstage                                                         */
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

export async function createDay(f: FormData) {
  const user = await requireAdmin();
  const date = str(f, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) back("/einstellungen/tage", "Bitte ein gültiges Datum wählen.", "error");
  const season = await seasonFor(date);
  const [day] = await db.insert(schema.paradeDays).values({ seasonId: season.id, date, title: str(f, "title") || null }).returning();
  await ensureDayParade(day.id);
  await audit(user.id, "angelegt", "parade_day", day.id, { date });
  back("/einstellungen/tage", `Aufzugstag ${date.split("-").reverse().join(".")} angelegt.`);
}

export async function updateDay(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const date = str(f, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) back(`/einstellungen/tage/${dayId}`, "Bitte ein gültiges Datum wählen.", "error");
  const [before] = await db.select().from(schema.paradeDays).where(eq(schema.paradeDays.id, dayId));
  await db.update(schema.paradeDays).set({ date, title: str(f, "title") || null }).where(eq(schema.paradeDays.id, dayId));
  await audit(user.id, "bearbeitet", "parade_day", dayId, { date });
  // Verschoben, nachdem schon veröffentlicht wurde → Eingeteilte informieren
  let info = "";
  if (before && before.date !== date && before.publishedAt) {
    const n = await notifyDancers(
      await publishedDancerIds(dayId),
      "Aufzugstag verschoben",
      `Der Aufzugstag vom ${formatDate(before.date)} wurde auf ${formatDate(date)} verlegt. Deine Einteilung gilt für den neuen Termin.`,
      dayId,
      `/einteilung?tag=${dayId}`,
    );
    info = ` Die eingeteilten Tänzer wurden informiert (${n} per Push).`;
  }
  back(`/einstellungen/tage/${dayId}`, `Gespeichert.${info}`);
}

export async function deleteDay(dayId: string) {
  const user = await requireAdmin();
  const [day] = await db.select().from(schema.paradeDays).where(eq(schema.paradeDays.id, dayId));
  const affected = day?.publishedAt && day.date >= new Date().toISOString().slice(0, 10) ? await publishedDancerIds(dayId) : [];
  await db.delete(schema.paradeDays).where(eq(schema.paradeDays.id, dayId));
  await audit(user.id, "gelöscht", "parade_day", dayId);
  // Abgesagt, obwohl schon veröffentlicht → Eingeteilte informieren (Benachrichtigung ohne Tagesbezug, da der Tag gelöscht ist)
  const n = day ? await notifyDancers(affected, "Aufzugstag entfällt", `Der Aufzugstag am ${formatDate(day.date)}${day.title ? ` (${day.title})` : ""} entfällt. Deine Einteilung für diesen Tag ist damit hinfällig.`, null) : 0;
  back("/einstellungen/tage", affected.length ? `Aufzugstag gelöscht. ${affected.length} eingeteilte Tänzer wurden informiert (${n} per Push).` : "Aufzugstag gelöscht.");
}

/* ================================================================== */
/* Tänzer                                                              */
/* ================================================================== */

function dancerValues(f: FormData) {
  const firstName = str(f, "firstName");
  const lastName = str(f, "lastName");
  if (!firstName || !lastName) return null;
  const max = str(f, "maxDancesPerParade");
  const korps = str(f, "korps");
  const dancesAs = str(f, "dancesAs");
  return {
    firstName,
    lastName,
    korps: korps in KORPS ? korps : null,
    dancesAs: dancesAs === "none" || dancesAs in GROUPS ? dancesAs : null,
    tiefschritt: f.get("tiefschritt") !== null,
    erfahren: f.get("erfahren") !== null,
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
  await syncDancerPhone(d.id, str(f, "phone"), `/einstellungen/taenzer/${d.id}`);
  await audit(user.id, "angelegt", "dancer", d.id);
  back(
    `/einstellungen/taenzer/${d.id}`,
    str(f, "phone") ? "Tänzer angelegt. Die Person kann sich jetzt über den Gruppenlink mit ihrer Handynummer anmelden." : "Tänzer angelegt. Ohne Handynummer kann sich die Person noch nicht anmelden.",
  );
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
  if (f.has("phone")) await syncDancerPhone(dancerId, str(f, "phone"), `/einstellungen/taenzer/${dancerId}`);
  await audit(user.id, "bearbeitet", "dancer", dancerId, { tänze: danceIds });
  back(`/einstellungen/taenzer/${dancerId}`, "Gespeichert.");
}

export async function deleteDancer(dancerId: string) {
  const user = await requireAdmin();
  // Datenschutz: das zugehörige Tänzer-Konto (Login, Geräte, Sitzungen) mit löschen – Admin-/Vorstandskonten bleiben, nur die Verknüpfung entfällt
  const accounts = await db.select().from(schema.users).where(eq(schema.users.dancerId, dancerId));
  for (const a of accounts) {
    if (a.role === "dancer") await db.delete(schema.users).where(eq(schema.users.id, a.id));
    else await db.update(schema.users).set({ dancerId: null }).where(eq(schema.users.id, a.id));
  }
  await db.delete(schema.dancers).where(eq(schema.dancers.id, dancerId));
  await audit(user.id, "gelöscht", "dancer", dancerId, { kontenGeloescht: accounts.filter((a) => a.role === "dancer").length });
  back("/einstellungen/taenzer", "Tänzer gelöscht.");
}

/* ---------- Konten per Handynummer ---------- */

/**
 * Legt das Konto eines Tänzers zu seiner Handynummer an bzw. ändert die Nummer.
 * Die Person aktiviert es selbst über den Gruppenlink (Nummer eingeben → Passwort festlegen).
 */
async function syncDancerPhone(dancerId: string, raw: string, path: string) {
  const [account] = await db.select().from(schema.users).where(eq(schema.users.dancerId, dancerId));
  if (!raw) {
    if (account && !account.passwordHash && !account.email && account.role === "dancer") await db.delete(schema.users).where(eq(schema.users.id, account.id));
    else if (account) await db.update(schema.users).set({ phone: null }).where(eq(schema.users.id, account.id));
    return;
  }
  const phone = normalizePhone(raw);
  if (!phone) back(path, "Die Handynummer ist ungültig. Beispiel: 0170 1234567", "error");
  const [other] = await db.select().from(schema.users).where(eq(schema.users.phone, phone));
  if (other && other.id !== account?.id) {
    if (other.dancerId && other.dancerId !== dancerId) back(path, "Diese Handynummer gehört bereits zu einer anderen Person.", "error");
    // z. B. ein Admin-Konto ohne Tänzer: mit diesem Tänzer verknüpfen statt doppelt anlegen
    await db.update(schema.users).set({ dancerId }).where(eq(schema.users.id, other.id));
    if (account) await db.delete(schema.users).where(eq(schema.users.id, account.id));
    return;
  }
  if (account) await db.update(schema.users).set({ phone }).where(eq(schema.users.id, account.id));
  else await db.insert(schema.users).values({ phone, role: "dancer", dancerId });
}

/** Admin oder Vorstand/Korpsstab anlegen (oder eine vorhandene Nummer zur Rolle befördern). */
export async function createStaffAccount(f: FormData) {
  const admin = await requireAdmin();
  const path = "/einstellungen/regeln";
  const name = str(f, "name");
  const phone = normalizePhone(str(f, "phone"));
  const role = f.get("role") === "admin" ? "admin" : "vorstand";
  if (!phone) back(path, "Bitte eine gültige Handynummer angeben.", "error");
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.phone, phone));
  if (existing) await db.update(schema.users).set({ role, name: existing.name ?? (name || null) }).where(eq(schema.users.id, existing.id));
  else await db.insert(schema.users).values({ phone, role, name: name || null });
  await audit(admin.id, "konto_angelegt", "user", phone, { role });
  back(path, `${ROLE_LABEL[role]}-Konto für ${formatPhone(phone)} angelegt. Die Person meldet sich über den Gruppenlink an.`);
}

/** Admin-/Vorstandsrechte entziehen. Tänzer bleiben Tänzer, reine Verwaltungskonten werden gelöscht. */
export async function removeStaffAccount(userId: string) {
  const admin = await requireAdmin();
  if (userId === admin.id) back("/einstellungen/regeln", "Du kannst dir die Rechte nicht selbst entziehen.", "error");
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  if (!u) back("/einstellungen/regeln");
  if (u.dancerId) await db.update(schema.users).set({ role: "dancer" }).where(eq(schema.users.id, userId));
  else await db.delete(schema.users).where(eq(schema.users.id, userId));
  await audit(admin.id, "rechte_entzogen", "user", userId);
  back("/einstellungen/regeln", "Rechte entzogen.");
}

/** Passwort vergessen o. Ä.: Konto zurücksetzen, die Person meldet sich erneut über den Gruppenlink an. */
export async function resetUserAccount(userId: string, f: FormData) {
  const admin = await requireAdmin();
  const path = safeReturn(f, "/einstellungen/taenzer");
  await resetAccount(userId);
  await audit(admin.id, "konto_zurueckgesetzt", "user", userId);
  back(path, "Konto zurückgesetzt. Die Person kann über den Gruppenlink mit ihrer Handynummer ein neues Passwort festlegen.");
}

/** Neuen Gruppenlink erzeugen – der alte funktioniert danach nicht mehr. */
export async function renewJoinLink() {
  const admin = await requireAdmin();
  await setSetting("joinToken", newToken().slice(0, 24));
  await audit(admin.id, "gruppenlink_erneuert", "settings", "joinToken");
  back("/einstellungen/regeln#gruppenlink", "Neuer Anmeldelink erstellt. Der alte Link funktioniert nicht mehr.");
}

/** Eigene Handynummer ändern (Anmeldename). */
export async function saveMyPhone(f: FormData) {
  const u = await requireUser();
  const path = "/einstellungen/profil";
  const phone = normalizePhone(str(f, "phone"));
  if (!phone) back(path, "Bitte eine gültige Handynummer angeben.", "error");
  const [other] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.phone, phone));
  if (other && other.id !== u.id) back(path, "Diese Handynummer ist bereits einem anderen Konto zugeordnet.", "error");
  await db.update(schema.users).set({ phone }).where(eq(schema.users.id, u.id));
  await audit(u.id, "handynummer_geaendert", "user", u.id);
  back(path, `Gespeichert. Du meldest dich ab jetzt mit ${formatPhone(phone)} an.`);
}

/* ================================================================== */
/* Regeln                                                              */
/* ================================================================== */

export async function saveSettings(f: FormData) {
  const user = await requireAdmin();
  const max = Number(f.get("maxDancesPerParade")) || 0;
  await setSetting("maxDancesPerDay", max > 0 ? Math.min(5, max) : null);
  const rules: PositionRules = {};
  for (const fm of Object.values(FORMATIONS)) {
    rules[fm.danceKey] = {};
    for (const r of fm.roles)
      rules[fm.danceKey][r.key] = GROUP_KEYS.filter((g) => f.get(`rule|${fm.danceKey}|${r.key}|${g}`) !== null) as Group[];
  }
  await setSetting("positionRules", rules);
  await setSetting("special", {
    tiefschritt: f.get("special_tiefschritt") !== null,
    erfahrenExerzieren: f.get("special_erfahrenExerzieren") !== null,
    erfahrenGarde: f.get("special_erfahrenGarde") !== null,
  });
  await db.delete(schema.danceConflicts);
  const pairs = f.getAll("conflict").map(String);
  if (pairs.length)
    await db.insert(schema.danceConflicts).values(
      pairs.map((p) => {
        const [a, b] = p.split("-").map(Number);
        return { danceA: a, danceB: b };
      }),
    );
  await audit(user.id, "einstellungen", "settings", null, { max, pairs, rules });
  back("/einstellungen/regeln", "Regeln gespeichert. Sie gelten ab der nächsten Einteilung.");
}


/** Tänzer können selbst angeben, ob sie Tiefschritte können. */
export async function saveMyTiefschritt(f: FormData) {
  const u = await requireUser();
  if (!u.dancerId) back("/einstellungen/profil", "Dieses Konto ist keinem Tänzer zugeordnet.", "error");
  const value = f.get("tiefschritt") !== null;
  await db.update(schema.dancers).set({ tiefschritt: value }).where(eq(schema.dancers.id, u.dancerId));
  await audit(u.id, "tiefschritt", "dancer", u.dancerId, { value });
  back("/einstellungen/profil", value ? "Gespeichert: Du kannst Tiefschritte." : "Gespeichert: Keine Tiefschritte.");
}

/** Admin verknüpft das eigene Konto mit einem Tänzer (damit auch Admins ihre Einteilung + Push bekommen). */
export async function linkMyDancer(f: FormData) {
  const u = await requireAdmin();
  const dancerId = str(f, "dancerId");
  if (dancerId) {
    const [other] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.dancerId, dancerId));
    if (other && other.id !== u.id) back("/einstellungen/profil", "Diese Person hat bereits ein eigenes Konto.", "error");
  }
  await db.update(schema.users).set({ dancerId: dancerId || null }).where(eq(schema.users.id, u.id));
  await audit(u.id, "konto_verknuepft", "user", u.id, { dancerId: dancerId || null });
  back("/einstellungen/profil", dancerId ? "Dein Konto ist jetzt mit deinem Tänzer verknüpft." : "Verknüpfung entfernt.");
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
  if (!process.env.VAPID_PRIVATE_KEY || !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY)
    return { ok: false, message: "Push ist auf dem Server nicht eingerichtet." };
  const { vapidSubject } = await import("@/lib/push");
  webpush.setVapidDetails(vapidSubject(), process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  const subs = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, u.id));
  if (!subs.length) return { ok: false, message: "Für dein Konto ist kein Gerät registriert. Bitte Benachrichtigungen deaktivieren und erneut aktivieren." };
  let sent = 0;
  const errors: string[] = [];
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: "Testnachricht", body: "Push-Benachrichtigungen funktionieren auf diesem Gerät.", url: "/einteilung" }),
        { TTL: 60 * 10, urgency: "high" },
      );
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, s.id));
      errors.push(code === 404 || code === 410 ? "abgelaufenes Gerät entfernt" : `Fehler ${code ?? "Netzwerk"}`);
      console.error("Test-Push fehlgeschlagen", code, (e as { body?: string }).body ?? (e as Error).message);
    }
  }
  const tail = u.dancerId ? "" : " Hinweis: Dein Konto ist keinem Tänzer zugeordnet – Einteilungen bekommst du erst nach der Verknüpfung unter „Meine Daten“.";
  if (sent) return { ok: true, message: `Testnachricht an ${sent} Gerät${sent > 1 ? "e" : ""} gesendet.${errors.length ? ` (${errors.join(", ")})` : ""}${tail}` };
  return { ok: false, message: `Zustellung fehlgeschlagen (${errors.join(", ")}). Bitte Benachrichtigungen deaktivieren und erneut aktivieren.` };
}

/* ================================================================== */
/* Datenschutz                                                         */
/* ================================================================== */

/** Einwilligung widerrufen: Push-Abos weg, abmelden; beim nächsten Anmelden wird erneut gefragt. */
export async function withdrawConsent() {
  const u = await requireUser();
  await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, u.id));
  await db.update(schema.users).set({ privacyVersion: 0, privacyAcceptedAt: null }).where(eq(schema.users.id, u.id));
  await audit(u.id, "datenschutz_widerrufen", "user", u.id);
  await destroySession();
  redirect("/login?widerrufen=1");
}

/** Eigenes Konto löschen (Anmeldung, Push-Abos, Sitzungen). Die Vereinsdaten zum Tänzer pflegt weiterhin der Admin. */
export async function deleteMyAccount(f: FormData) {
  const u = await requireUser();
  if (str(f, "confirm").toUpperCase() !== "LÖSCHEN") back("/einstellungen/datenschutz", "Bitte zur Bestätigung LÖSCHEN eintippen.", "error");
  if (u.role === "admin") {
    const admins = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.role, "admin"));
    if (admins.length <= 1) back("/einstellungen/datenschutz", "Du bist der einzige Admin. Lege zuerst einen weiteren Admin an.", "error");
  }
  await audit(u.id, "konto_selbst_geloescht", "user", u.id);
  await db.delete(schema.users).where(eq(schema.users.id, u.id));
  await destroySession();
  redirect("/login?geloescht=1");
}

/** Vereinsangaben für Impressum und Datenschutzhinweise speichern. */
export async function saveLegal(f: FormData) {
  const user = await requireAdmin();
  const legal = Object.fromEntries(LEGAL_FIELDS.map((x) => [x.key, str(f, x.key).slice(0, 300)])) as Legal;
  await setSetting("legal", legal);
  await audit(user.id, "vereinsangaben", "settings", "legal");
  back("/einstellungen/regeln#verein", "Vereinsangaben gespeichert.");
}

/* ================================================================== */
/* Abmeldung („Ich bin verhindert“) – Rücklauf von den Tänzern          */
/* ================================================================== */

export async function reportAbsence(dayId: string, f: FormData) {
  const user = await requireUser();
  const path = `/einteilung?tag=${dayId}`;
  if (!user.dancerId) back(path, "Dein Konto ist mit keinem Tänzer verknüpft.", "error");
  const [day] = await db.select().from(schema.paradeDays).where(eq(schema.paradeDays.id, dayId));
  if (!day || day.date < new Date().toISOString().slice(0, 10)) back(path, "Für vergangene Tage ist keine Abmeldung möglich.", "error");
  const note = str(f, "note").slice(0, 120) || null;
  await db
    .insert(schema.absenceReports)
    .values({ dayId, dancerId: user.dancerId, note })
    .onConflictDoUpdate({ target: [schema.absenceReports.dayId, schema.absenceReports.dancerId], set: { note, createdAt: new Date(), handledAt: null } });
  await audit(user.id, "abgemeldet", "parade_day", dayId);
  const [me] = await db.select().from(schema.dancers).where(eq(schema.dancers.id, user.dancerId));
  const admins = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.role, "admin"));
  await sendPushToUsers(
    admins.map((a) => a.id),
    {
      title: "Abmeldung eingegangen",
      body: `${me ? `${me.firstName} ${me.lastName}` : "Ein Tänzer"} kann am ${formatDate(day.date, { weekday: "short", day: "numeric", month: "long" })} nicht.${note ? ` Notiz: ${note}` : ""}`,
      url: path,
    },
  );
  back(path, "Abmeldung gesendet. Die Tanzleitung wird informiert und passt die Einteilung an.");
}

export async function withdrawAbsence(dayId: string) {
  const user = await requireUser();
  if (user.dancerId)
    await db
      .delete(schema.absenceReports)
      .where(and(eq(schema.absenceReports.dayId, dayId), eq(schema.absenceReports.dancerId, user.dancerId), isNull(schema.absenceReports.handledAt)));
  back(`/einteilung?tag=${dayId}`, "Abmeldung zurückgenommen.");
}

/** Admin: offene Abmeldungen übernehmen – aus der Anwesenheit nehmen, Lücken füllen, Einteilung stabil halten und veröffentlichen. */
export async function applyAbsences(dayId: string) {
  const user = await requireAdmin();
  const open = await db
    .select()
    .from(schema.absenceReports)
    .where(and(eq(schema.absenceReports.dayId, dayId), isNull(schema.absenceReports.handledAt)));
  const path = `/einteilung?tag=${dayId}`;
  if (!open.length) back(path, "Keine offenen Abmeldungen.");
  const ids = open.map((a) => a.dancerId);
  const loaded = await loadDay(dayId);
  if (!loaded) back("/einteilung", "Aufzugstag nicht gefunden.", "error");
  await db.transaction(async (tx) => {
    await tx.delete(schema.dayAttendance).where(and(eq(schema.dayAttendance.dayId, dayId), inArray(schema.dayAttendance.dancerId, ids)));
    if (loaded.parades.length)
      await tx.delete(schema.assignments).where(and(inArray(schema.assignments.paradeId, loaded.parades.map((p) => p.id)), inArray(schema.assignments.dancerId, ids)));
    await tx.update(schema.absenceReports).set({ handledAt: new Date() }).where(inArray(schema.absenceReports.id, open.map((a) => a.id)));
  });
  await audit(user.id, "abmeldungen_uebernommen", "parade_day", dayId, { anzahl: ids.length });
  if (!loaded.day.attendanceConfirmedAt) back(path, `${ids.length} Abmeldung(en) übernommen. Sie werden beim Import der Anwesenheit berücksichtigt.`);
  await runAllocation(dayId, user.id, { keep: true });
  if (!loaded.day.publishedAt) back(path, `${ids.length} Abmeldung(en) übernommen und Lücken im Entwurf gefüllt.`);
  const pub = await publishDay(dayId, user.id, true);
  back(path, `${ids.length} Abmeldung(en) übernommen, Lücken gefüllt und veröffentlicht. ${pub.ok ? pub.notified : 0} betroffene Tänzer benachrichtigt.`);
}

/** Admin: Abmeldung zur Kenntnis nehmen, ohne die Einteilung zu ändern. */
export async function dismissAbsence(id: string, dayId: string) {
  await requireAdmin();
  await db.update(schema.absenceReports).set({ handledAt: new Date() }).where(eq(schema.absenceReports.id, id));
  back(`/einteilung?tag=${dayId}`, "Abmeldung als erledigt markiert.");
}
