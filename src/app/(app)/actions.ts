"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { Snapshot } from "@/lib/published";
import { z } from "zod";
import { db, key } from "@/db";
import { requireAdmin, requireUser, hashPassword, verifyPassword, newToken, resetAccount, sha256, ROLE_LABEL } from "@/lib/auth";
import { deleteUserCascade, newUser } from "@/lib/users";
import { LEGAL_FIELDS, type Legal } from "@/lib/legal";
import { audit } from "@/lib/audit";
import { sendPushToUsers } from "@/lib/push";
import { createDays, datesFromText, deleteDancerCascade, deleteDayCascade, ensureDayParade, formatDate, seasonFor, getDances, latestPublication, loadDay, markChanged, notifyDancers, publishDay, publishedDancerIds, runAllocation } from "@/lib/days";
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
  const d = await db.get("dancers", dancerId);
  if (!d) return { error: "Person nicht gefunden." } as const;
  const elig = await db.get("dancerDances", key(dancerId, danceId));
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
  return { parade, pos, day: loaded.day } as const;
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
  const pub = await latestPublication(dayId);
  const snap = pub?.snapshot as Snapshot | undefined;
  if (!snap) back(path, "Es gibt noch keine veröffentlichte Einteilung, auf die zurückgesetzt werden kann.", "warn");
  const parade = loaded.parades[0];
  const b = db.batch();
  parade.assignments.forEach((a) => b.delete("assignments", a.id));
  snap.parades
    .flatMap((p) => p.assignments)
    .filter((a) => a.position)
    .forEach((a) => b.insert("assignments", { paradeId: parade.id, danceId: a.danceId, dancerId: a.dancerId, position: a.position!, locked: false, source: "auto" }));
  b.update("paradeDays", dayId, { status: "published", sizes: snap.sizes ?? null });
  await b.commit();
  await audit(user.id, "aenderungen_verworfen", "parade_day", dayId);
  back(path, "Änderungen verworfen – es gilt wieder die veröffentlichte Einteilung.");
}

/**
 * Besetzung eines Tanzes von Hand wählen (Fußkorpstanz 2×8/2×6/2×4, Regimentstochter 8/6/4) oder zurück auf automatisch.
 * Kleiner: die überzähligen Plätze werden geleert, sonst bleibt alles. Größer/automatisch: Lücken werden aufgefüllt,
 * die übrige Einteilung bleibt möglichst unverändert. Wie jede Bearbeitung erst mit „Speichern & benachrichtigen“ sichtbar.
 */
export async function setDanceSize(dayId: string, danceId: number, f: FormData) {
  const user = await requireAdmin();
  const path = safeReturn(f, "/einteilung");
  const loaded = await loadDay(dayId);
  if (!loaded) back(path, "Aufzugstag nicht gefunden.", "error");
  const dance = (await getDances()).find((d) => d.id === danceId);
  const formation = dance && FORMATIONS[dance.key];
  if (!dance || !formation?.manualSizes) back(path, "Für diesen Tanz gibt es keine Auswahl.", "error");
  const raw = str(f, "size");
  const choice = formation.manualSizes.find((m) => String(m.size) === raw);
  if (raw !== "auto" && !choice) back(path, "Ungültige Besetzung.", "error");

  const sizes = { ...(loaded.day.sizes ?? {}) };
  if (choice) sizes[String(danceId)] = choice.size;
  else delete sizes[String(danceId)];
  const parade = loaded.parades[0];
  const mine = parade.assignments.filter((a) => a.danceId === danceId);
  const target = choice ? formation.variants.find((v) => v.size <= choice.size) : undefined;
  const current = activeVariant(formation, new Set(mine.map((a) => a.position).filter((p): p is string => !!p)));

  const b = db.batch();
  b.update("paradeDays", dayId, { sizes: Object.keys(sizes).length ? sizes : null });
  if (target && current && target.size <= current.size) {
    // Verkleinern: Plätze außerhalb der neuen Besetzung leeren. Liegt die neue Besetzung woanders
    // (Exerzieren: 2 Blöcke außen → 1 Block in der Mitte), werden die neuen Plätze danach aufgefüllt.
    mine.filter((a) => !a.position || !target.positions.includes(a.position)).forEach((a) => b.delete("assignments", a.id));
    markChanged(loaded.day, b);
    await b.commit();
    const filled = new Set(mine.map((a) => a.position));
    if (!target.positions.every((p) => filled.has(p))) await runAllocation(dayId, user.id, { keep: true });
  } else {
    await b.commit();
    await runAllocation(dayId, user.id, { keep: true });
  }
  await audit(user.id, "besetzung_gewaehlt", "parade_day", dayId, { danceId, size: choice?.size ?? "auto" });

  const after = (await loadDay(dayId))!.parades[0].assignments.filter((a) => a.danceId === danceId).length;
  const label = choice ? choice.label : "automatisch";
  const note = choice && after < choice.size ? ` Für ${choice.label} sind nicht genug passende Tänzer da – es tanzen ${after}.` : "";
  back(path, `${dance.name}: Besetzung ${label} – noch nicht gespeichert.${note}`, note ? "warn" : "success");
}

/** Person auf eine Position setzen. War sie schon in diesem Tanz, wechselt sie die Position. */
export async function setPosition(dayId: string, danceId: number, positionKey: string, f: FormData) {
  const user = await requireAdmin();
  const path = safeReturn(f, "/einteilung");
  const dancerId = str(f, "dancerId");
  if (!dancerId) back(path, "Bitte eine Person auswählen.", "error");
  const c = await checkPosition(dayId, danceId, positionKey, dancerId);
  if ("error" in c) back(path, c.error, "error");
  const b = db.batch();
  // Position freimachen und die Person aus einer anderen Position dieses Tanzes nehmen.
  c.parade.assignments
    .filter((a) => a.danceId === danceId && (a.position === positionKey || a.dancerId === dancerId))
    .forEach((a) => b.delete("assignments", a.id));
  b.insert("assignments", { paradeId: c.parade.id, danceId, dancerId, position: positionKey, locked: true, source: "manual" });
  markChanged(c.day, b);
  await b.commit();
  await audit(user.id, "position_gesetzt", "assignment", c.parade.id, { danceId, position: positionKey, dancerId });
  back(path, `${c.pos.label} besetzt – noch nicht gespeichert.`);
}

export async function clearPosition(dayId: string, danceId: number, positionKey: string, f: FormData) {
  const user = await requireAdmin();
  const path = safeReturn(f, "/einteilung");
  const loaded = await loadDay(dayId);
  if (!loaded) back(path, "Aufzugstag nicht gefunden.", "error");
  const parade = loaded.parades[0];
  const b = db.batch();
  parade.assignments.filter((a) => a.danceId === danceId && a.position === positionKey).forEach((a) => b.delete("assignments", a.id));
  markChanged(loaded.day, b);
  await b.commit();
  await audit(user.id, "position_geleert", "assignment", parade.id, { danceId, position: positionKey });
  back(path, "Position geleert – noch nicht gespeichert.");
}

/* ================================================================== */
/* Anwesenheit → automatische Einteilung → Veröffentlichung → Push     */
/* ================================================================== */

export async function matchAttendanceText(text: string): Promise<NameMatch[]> {
  await requireAdmin();
  const dancers = (await db.find("dancers", { active: true })).map((d) => ({ id: d.id, firstName: d.firstName, lastName: d.lastName }));
  return matchNames(splitNames(text), dancers);
}

export async function confirmAttendanceAndAssign(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const ids = [...new Set(f.getAll("present").map(String))];
  const path = `/einstellungen/anwesenheit?tag=${dayId}`;
  const loaded = await loadDay(dayId);
  if (!loaded) back("/einstellungen/anwesenheit", "Aufzugstag nicht gefunden.", "error");
  if (!ids.length) back(path, "Bitte mindestens eine anwesende Person auswählen.", "error");

  {
    const b = db.batch();
    const keepIds = new Set(ids);
    const oldAtt = await db.find("dayAttendance", { dayId });
    oldAtt.filter((a) => !keepIds.has(a.dancerId)).forEach((a) => b.delete("dayAttendance", a.id));
    ids.forEach((dancerId) => b.set("dayAttendance", { id: key(dayId, dancerId), dayId, dancerId }));
    b.update("paradeDays", dayId, { attendanceConfirmedAt: new Date() });
    // Wer nicht (mehr) da ist, fliegt aus der Einteilung – auch aus manuellen Einträgen.
    loaded.parades[0].assignments.filter((a) => !keepIds.has(a.dancerId)).forEach((a) => b.delete("assignments", a.id));
    await b.commit();
  }
  await audit(user.id, "anwesenheit_bestätigt", "parade_day", dayId, { anzahl: ids.length });
  // Abmeldungen von Personen, die jetzt nicht mehr anwesend sind, sind damit erledigt
  {
    const b = db.batch();
    (await db.find("absenceReports", { dayId, handledAt: null }))
      .filter((a) => !ids.includes(a.dancerId))
      .forEach((a) => b.update("absenceReports", a.id, { handledAt: new Date() }));
    await b.commit();
  }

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

export async function createDay(f: FormData) {
  const user = await requireAdmin();
  const date = str(f, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) back("/einstellungen/tage", "Bitte ein gültiges Datum wählen.", "error");
  const season = await seasonFor(date);
  const day = await db.insert("paradeDays", { seasonId: season.id, date, title: str(f, "title") || null, status: "draft", attendanceConfirmedAt: null, publishedAt: null, isDemo: false });
  await ensureDayParade(day.id);
  await audit(user.id, "angelegt", "parade_day", day.id, { date });
  back("/einstellungen/tage", `Aufzugstag ${date.split("-").reverse().join(".")} angelegt.`);
}

/** Mehrere Aufzugstage auf einmal: alle Daten (TT.MM.JJJJ) aus eingefügtem Text, z. B. aus dem Aufzugsplan. */
export async function createDaysFromText(f: FormData) {
  const user = await requireAdmin();
  // Vergangene Daten (z. B. „Stand: 19.11.2026“ im Plan) werden ignoriert.
  const today = new Date().toISOString().slice(0, 10);
  const all = datesFromText(str(f, "text"));
  const dates = all.filter((d) => d >= today);
  if (!dates.length) back("/einstellungen/tage", all.length ? "Alle gefundenen Daten liegen in der Vergangenheit." : "Im Text wurde kein Datum (TT.MM.JJJJ) gefunden.", "error");
  const r = await createDays(dates, user.id);
  const past = all.length - dates.length;
  back(
    "/einstellungen/tage",
    `${r.created} Aufzugstag${r.created === 1 ? "" : "e"} angelegt${r.skipped ? `, ${r.skipped} gab es schon` : ""}${past ? `, ${past} vergangene${past === 1 ? "s Datum" : " Daten"} ignoriert` : ""}.`,
  );
}

export async function updateDay(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const date = str(f, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) back(`/einstellungen/tage/${dayId}`, "Bitte ein gültiges Datum wählen.", "error");
  const before = await db.get("paradeDays", dayId);
  if (!before) back("/einstellungen/tage", "Aufzugstag nicht gefunden.", "error");
  const season = await seasonFor(date);
  await db.update("paradeDays", dayId, { date, title: str(f, "title") || null, seasonId: season.id });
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
  const day = await db.get("paradeDays", dayId);
  const affected = day?.publishedAt && day.date >= new Date().toISOString().slice(0, 10) ? await publishedDancerIds(dayId) : [];
  await deleteDayCascade(dayId);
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
  const d = await db.insert("dancers", { ...v, active: true, role: null, photoUrl: null, isDemo: false, createdAt: new Date() });
  const danceIds = f.getAll("dances").map(Number);
  const b = db.batch();
  danceIds.forEach((danceId) => b.set("dancerDances", { id: key(d.id, danceId), dancerId: d.id, danceId }));
  await b.commit();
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
  {
    const b = db.batch();
    b.update("dancers", dancerId, v);
    (await db.find("dancerDances", { dancerId })).filter((e) => !danceIds.includes(e.danceId)).forEach((e) => b.delete("dancerDances", e.id));
    danceIds.forEach((danceId) => b.set("dancerDances", { id: key(dancerId, danceId), dancerId, danceId }));
    await b.commit();
  }
  if (f.has("phone")) await syncDancerPhone(dancerId, str(f, "phone"), `/einstellungen/taenzer/${dancerId}`);
  await audit(user.id, "bearbeitet", "dancer", dancerId, { tänze: danceIds });
  back(`/einstellungen/taenzer/${dancerId}`, "Gespeichert.");
}

export async function deleteDancer(dancerId: string) {
  const user = await requireAdmin();
  // Datenschutz: das zugehörige Tänzer-Konto (Login, Geräte, Sitzungen) mit löschen – Admin-/Vorstandskonten bleiben, nur die Verknüpfung entfällt
  const accounts = await db.find("users", { dancerId });
  for (const a of accounts) {
    if (a.role === "dancer") await deleteUserCascade(a.id);
    else await db.update("users", a.id, { dancerId: null });
  }
  await deleteDancerCascade(dancerId);
  await audit(user.id, "gelöscht", "dancer", dancerId, { kontenGeloescht: accounts.filter((a) => a.role === "dancer").length });
  back("/einstellungen/taenzer", "Tänzer gelöscht.");
}

/* ---------- Konten per Handynummer ---------- */

/**
 * Legt das Konto eines Tänzers zu seiner Handynummer an bzw. ändert die Nummer.
 * Die Person aktiviert es selbst über den Gruppenlink (Nummer eingeben → Passwort festlegen).
 */
async function syncDancerPhone(dancerId: string, raw: string, path: string) {
  const account = await db.first("users", { dancerId });
  if (!raw) {
    if (account && !account.passwordHash && !account.email && account.role === "dancer") await deleteUserCascade(account.id);
    else if (account) await db.update("users", account.id, { phone: null });
    return;
  }
  const phone = normalizePhone(raw);
  if (!phone) back(path, "Die Handynummer ist ungültig. Beispiel: 0170 1234567", "error");
  const other = await db.first("users", { phone });
  if (other && other.id !== account?.id) {
    if (other.dancerId && other.dancerId !== dancerId) back(path, "Diese Handynummer gehört bereits zu einer anderen Person.", "error");
    // z. B. ein Admin-Konto ohne Tänzer: mit diesem Tänzer verknüpfen statt doppelt anlegen
    await db.update("users", other.id, { dancerId });
    if (account) await deleteUserCascade(account.id);
    return;
  }
  if (account) await db.update("users", account.id, { phone });
  else await db.insert("users", newUser({ phone, role: "dancer", dancerId }));
}

/** Admin oder Vorstand/Korpsstab anlegen (oder eine vorhandene Nummer zur Rolle befördern). */
export async function createStaffAccount(f: FormData) {
  const admin = await requireAdmin();
  const path = "/einstellungen/regeln";
  const name = str(f, "name");
  const phone = normalizePhone(str(f, "phone"));
  const role = f.get("role") === "admin" ? "admin" : "vorstand";
  if (!phone) back(path, "Bitte eine gültige Handynummer angeben.", "error");
  const existing = await db.first("users", { phone });
  if (existing) await db.update("users", existing.id, { role, name: existing.name ?? (name || null) });
  else await db.insert("users", newUser({ phone, role, name: name || null }));
  await audit(admin.id, "konto_angelegt", "user", phone, { role });
  back(path, `${ROLE_LABEL[role]}-Konto für ${formatPhone(phone)} angelegt. Die Person meldet sich über den Gruppenlink an.`);
}

/** Admin-/Vorstandsrechte entziehen. Tänzer bleiben Tänzer, reine Verwaltungskonten werden gelöscht. */
export async function removeStaffAccount(userId: string) {
  const admin = await requireAdmin();
  if (userId === admin.id) back("/einstellungen/regeln", "Du kannst dir die Rechte nicht selbst entziehen.", "error");
  const u = await db.get("users", userId);
  if (!u) back("/einstellungen/regeln");
  if (u.dancerId) await db.update("users", userId, { role: "dancer" });
  else await deleteUserCascade(userId);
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
  const other = await db.first("users", { phone });
  if (other && other.id !== u.id) back(path, "Diese Handynummer ist bereits einem anderen Konto zugeordnet.", "error");
  await db.update("users", u.id, { phone });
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
  await db.deleteWhere("danceConflicts", {});
  const pairs = f.getAll("conflict").map(String);
  {
    const b = db.batch();
    pairs.forEach((p) => {
      const [danceA, danceB] = p.split("-").map(Number);
      b.set("danceConflicts", { id: key(danceA, danceB), danceA, danceB });
    });
    await b.commit();
  }
  await audit(user.id, "einstellungen", "settings", null, { max, pairs, rules });
  back("/einstellungen/regeln", "Regeln gespeichert. Sie gelten ab der nächsten Einteilung.");
}


/** Tänzer können selbst angeben, ob sie Tiefschritte können. */
export async function saveMyTiefschritt(f: FormData) {
  const u = await requireUser();
  if (!u.dancerId) back("/einstellungen/profil", "Dieses Konto ist keinem Tänzer zugeordnet.", "error");
  const value = f.get("tiefschritt") !== null;
  await db.update("dancers", u.dancerId, { tiefschritt: value });
  await audit(u.id, "tiefschritt", "dancer", u.dancerId, { value });
  back("/einstellungen/profil", value ? "Gespeichert: Du kannst Tiefschritte." : "Gespeichert: Keine Tiefschritte.");
}

/** Admin verknüpft das eigene Konto mit einem Tänzer (damit auch Admins ihre Einteilung + Push bekommen). */
export async function linkMyDancer(f: FormData) {
  const u = await requireAdmin();
  const dancerId = str(f, "dancerId");
  if (dancerId) {
    const other = await db.first("users", { dancerId });
    if (other && other.id !== u.id) back("/einstellungen/profil", "Diese Person hat bereits ein eigenes Konto.", "error");
  }
  await db.update("users", u.id, { dancerId: dancerId || null });
  await audit(u.id, "konto_verknuepft", "user", u.id, { dancerId: dancerId || null });
  back("/einstellungen/profil", dancerId ? "Dein Konto ist jetzt mit deinem Tänzer verknüpft." : "Verknüpfung entfernt.");
}

/* ================================================================== */
/* Für alle: Passwort & Push                                           */
/* ================================================================== */

export async function changePassword(f: FormData) {
  const u = await requireUser();
  const row = await db.get("users", u.id);
  if (!row?.passwordHash || !(await verifyPassword(str(f, "current"), row.passwordHash)))
    back("/einstellungen/profil", "Aktuelles Passwort ist falsch.", "error");
  const next = String(f.get("next") ?? "");
  if (next.length < 8) back("/einstellungen/profil", "Das neue Passwort braucht mindestens 8 Zeichen.", "error");
  await db.update("users", u.id, { passwordHash: await hashPassword(next) });
  back("/einstellungen/profil", "Passwort geändert.");
}

const subSchema = z.object({ endpoint: z.string().url(), keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }) });

export async function savePushSubscription(sub: unknown) {
  const u = await requireUser();
  const s = subSchema.parse(sub);
  // Ein Gerät = ein Eintrag (ID aus der Geräteadresse), auch wenn sich auf dem Gerät jemand anderes anmeldet
  await db.set("pushSubscriptions", { id: sha256(s.endpoint), userId: u.id, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, createdAt: new Date() });
  return { ok: true };
}

export async function removePushSubscription(endpoint: string) {
  const u = await requireUser();
  const sub = await db.get("pushSubscriptions", sha256(endpoint));
  if (sub?.userId === u.id) await db.delete("pushSubscriptions", sub.id);
  return { ok: true };
}

/** Öffentlicher Push-Schlüssel für den Browser (nicht geheim). */
export async function getPushPublicKey() {
  const { getVapid } = await import("@/lib/push");
  return (await getVapid()).publicKey;
}

/** Testnachricht an die eigenen Geräte. */
export async function sendTestPush() {
  const u = await requireUser();
  const webpush = await import("web-push");
  const { vapidSubject, getVapid } = await import("@/lib/push");
  const v = await getVapid();
  webpush.setVapidDetails(vapidSubject(), v.publicKey, v.privateKey);
  const subs = await db.find("pushSubscriptions", { userId: u.id });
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
      if (code === 404 || code === 410) await db.delete("pushSubscriptions", s.id);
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

/** Vereinsangaben für die Datenschutzhinweise speichern. */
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
  const day = await db.get("paradeDays", dayId);
  if (!day || day.date < new Date().toISOString().slice(0, 10)) back(path, "Für vergangene Tage ist keine Abmeldung möglich.", "error");
  const note = str(f, "note").slice(0, 120) || null;
  await db.set("absenceReports", { id: key(dayId, user.dancerId), dayId, dancerId: user.dancerId, note, createdAt: new Date(), handledAt: null });
  await audit(user.id, "abgemeldet", "parade_day", dayId);
  const me = await db.get("dancers", user.dancerId);
  const admins = await db.find("users", { role: "admin" });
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
  if (user.dancerId) {
    const r = await db.get("absenceReports", key(dayId, user.dancerId));
    if (r && !r.handledAt) await db.delete("absenceReports", r.id);
  }
  back(`/einteilung?tag=${dayId}`, "Abmeldung zurückgenommen.");
}

/** Admin: offene Abmeldungen übernehmen – aus der Anwesenheit nehmen, Lücken füllen, Einteilung stabil halten und veröffentlichen. */
export async function applyAbsences(dayId: string) {
  const user = await requireAdmin();
  const open = await db.find("absenceReports", { dayId, handledAt: null });
  const path = `/einteilung?tag=${dayId}`;
  if (!open.length) back(path, "Keine offenen Abmeldungen.");
  const ids = open.map((a) => a.dancerId);
  const loaded = await loadDay(dayId);
  if (!loaded) back("/einteilung", "Aufzugstag nicht gefunden.", "error");
  {
    const b = db.batch();
    ids.forEach((dancerId) => b.delete("dayAttendance", key(dayId, dancerId)));
    loaded.parades[0].assignments.filter((a) => ids.includes(a.dancerId)).forEach((a) => b.delete("assignments", a.id));
    open.forEach((a) => b.update("absenceReports", a.id, { handledAt: new Date() }));
    await b.commit();
  }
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
  await db.update("absenceReports", id, { handledAt: new Date() });
  back(`/einteilung?tag=${dayId}`, "Abmeldung als erledigt markiert.");
}

/* ================================================================== */
/* Umzug: Daten erneut aus der bisherigen App übernehmen               */
/* ================================================================== */

/** Ersetzt ALLE Daten hier durch den aktuellen Stand der bisherigen App (für den endgültigen Wechsel). */
export async function reimportLegacy(f: FormData) {
  const admin = await requireAdmin();
  const path = "/einstellungen/regeln#umzug";
  if (str(f, "confirm").toUpperCase() !== "ÜBERNEHMEN") back(path, "Bitte zur Bestätigung ÜBERNEHMEN eintippen.", "error");
  const { fetchLegacy, importLegacy } = await import("@/lib/import");
  const { createSession } = await import("@/lib/auth");
  let r: Awaited<ReturnType<typeof importLegacy>>;
  try {
    r = await importLegacy(await fetchLegacy(str(f, "url"), str(f, "phone"), String(f.get("password") ?? "")));
  } catch (e) {
    back(path, (e as Error).message, "error");
  }
  // Alle Sitzungen wurden ersetzt – die eigene Anmeldung neu anlegen
  const phone = normalizePhone(str(f, "phone"));
  const me = (phone && (await db.first("users", { phone }))) || (await db.get("users", admin.id));
  if (me) {
    await createSession(me.id);
    await audit(me.id, "datenuebernahme", "settings", null, r);
  }
  back("/einteilung", `Daten neu übernommen: ${r.dancers} Tänzer, ${r.users} Konten, ${r.days} Aufzugstage, ${r.assignments} Einteilungen, ${r.devices} Push-Geräte.`);
}
