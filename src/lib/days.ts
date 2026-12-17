import "server-only";
import { db, type Batch, type Parade, type ParadeDay } from "@/db";
import { allocateDay, type AllocShortage } from "@/lib/allocation/engine";
import { FORMATIONS, activeVariant, effectiveGroup, positionOf } from "@/lib/formations";
import type { Snapshot } from "@/lib/published";
import { getSettings } from "@/lib/settings";
import { audit } from "@/lib/audit";
import { sendPush } from "@/lib/push";

export async function getDances() {
  return (await db.find("dances", {})).sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * In der App gibt es nur Aufzugstage. Intern hängt die Einteilung an genau einem
 * (unsichtbaren) Aufzug je Tag, dessen ID die ID des Tages ist.
 */
/** Session zu einem Datum (Nov. bis Okt.); fehlt sie, wird sie angelegt. */
export async function seasonFor(date: string) {
  const s = (await db.find("seasons", {})).find((x) => x.startsOn <= date && x.endsOn >= date);
  if (s) return s;
  const d = new Date(`${date}T12:00:00`);
  const y = d.getMonth() >= 10 ? d.getFullYear() : d.getFullYear() - 1;
  return db.insert("seasons", { name: `Session ${y}/${String(y + 1).slice(2)}`, startsOn: `${y}-11-01`, endsOn: `${y + 1}-10-31`, isActive: false });
}

/** Alle gültigen Daten im Format TT.MM.JJJJ aus einem Text, sortiert und ohne Doppelte (als JJJJ-MM-TT). */
export function datesFromText(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/g)) {
    const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCDate() === d && dt.getUTCMonth() === mo - 1) out.add(dt.toISOString().slice(0, 10));
  }
  return [...out].sort();
}

/** Aufzugstage anlegen; Daten, für die es schon einen Tag gibt, werden übersprungen. */
export async function createDays(dates: string[], userId: string | null) {
  const existing = new Set((await db.find("paradeDays", {})).map((d) => d.date));
  let created = 0;
  for (const date of dates) {
    if (existing.has(date)) continue;
    const season = await seasonFor(date);
    const day = await db.insert("paradeDays", { seasonId: season.id, date, title: null, status: "draft", attendanceConfirmedAt: null, publishedAt: null, isDemo: false });
    await ensureDayParade(day.id);
    existing.add(date);
    created++;
  }
  if (created) await audit(userId, "angelegt", "parade_day", null, { anzahl: created, von: dates[0], bis: dates.at(-1) });
  return { created, skipped: dates.length - created };
}

export async function ensureDayParade(dayId: string): Promise<Parade> {
  const existing = await db.get("parades", dayId);
  if (existing) return existing;
  return db.set("parades", { id: dayId, dayId, startTime: "00:00", name: "Aufzugstag", location: null });
}

export async function loadDay(dayId: string) {
  const day = await db.get("paradeDays", dayId);
  if (!day) return null;
  const parade = await ensureDayParade(dayId);
  const [slots, absences, assignments, attendance] = await Promise.all([
    db.find("paradeSlots", { paradeId: parade.id }),
    db.find("paradeAbsences", { paradeId: parade.id }),
    db.find("assignments", { paradeId: parade.id }),
    db.find("dayAttendance", { dayId }),
  ]);
  const present = new Set(attendance.map((a) => a.dancerId));
  const absent = new Set(absences.map((a) => a.dancerId));
  return {
    day,
    parades: [
      {
        ...parade,
        slots,
        absent,
        present: [...present].filter((id) => !absent.has(id)),
        assignments,
      },
    ],
    attendance: present,
  };
}

export type LoadedDay = NonNullable<Awaited<ReturnType<typeof loadDay>>>;

/** Einsätze und Anwesenheitstage je Tänzer in der Session – ohne den angegebenen Tag. */
export async function seasonStats(seasonId: string, excludeDayId: string) {
  const days = (await db.find("paradeDays", { seasonId })).filter((d) => d.id !== excludeDayId && d.status !== "draft");
  const ids = days.map((d) => d.id);
  const [ass, att] = await Promise.all([db.find("assignments", { paradeId: { in: ids } }), db.find("dayAttendance", { dayId: { in: ids } })]);
  const count = (rows: { dancerId: string }[]) => {
    const m = new Map<string, number>();
    rows.forEach((r) => m.set(r.dancerId, (m.get(r.dancerId) ?? 0) + 1));
    return m;
  };
  return { assignments: count(ass), daysPresent: count(att) };
}

export type RunResult = { shortages: AllocShortage[]; warnings: string[]; seed: number; kept: number };

/**
 * Führt die automatische Einteilung für den ganzen Tag aus und speichert sie.
 * Ohne `keep` wird komplett neu eingeteilt; mit `keep` bleibt die bisherige Einteilung möglichst erhalten.
 */
export async function runAllocation(dayId: string, userId: string, opts: { keep?: boolean } = {}): Promise<RunResult> {
  const loaded = await loadDay(dayId);
  if (!loaded) throw new Error("Aufzugstag nicht gefunden");
  const parade = loaded.parades[0];
  const settings = await getSettings();
  const stats = await seasonStats(loaded.day.seasonId, dayId);
  const dances = await getDances();

  const presentIds = [...loaded.attendance];
  const [dancerRows, elig, conflicts] = await Promise.all([
    db.getMany("dancers", presentIds),
    db.find("dancerDances", { dancerId: { in: presentIds } }),
    db.find("danceConflicts", {}),
  ]);
  const active = dancerRows.filter((d) => d.active);

  const res = allocateDay({
    dances: dances.map((d) => ({ id: d.id, key: d.key })),
    dancers: active.map((d) => ({
      id: d.id,
      group: effectiveGroup(d.korps, d.dancesAs),
      tiefschritt: d.tiefschritt,
      erfahren: d.erfahren,
      eligible: elig.filter((e) => e.dancerId === d.id).map((e) => e.danceId),
      maxPerDay: d.maxDancesPerParade,
      seasonAssignments: stats.assignments.get(d.id) ?? 0,
      seasonDaysPresent: stats.daysPresent.get(d.id) ?? 0,
    })),
    present: parade.present.filter((id) => active.some((d) => d.id === id)),
    rules: settings.positionRules,
    special: settings.special,
    existing: [],
    // „Möglichst beibehalten“: bisherige Einteilung bevorzugen, nur Lücken füllen
    previous: opts.keep ? parade.assignments.filter((a) => a.position).map((a) => ({ danceId: a.danceId, dancerId: a.dancerId, position: a.position! })) : [],
    conflicts: conflicts.map((c) => [c.danceA, c.danceB] as [number, number]),
    defaultMaxPerDay: settings.maxDancesPerDay,
    maxSizes: Object.fromEntries(Object.entries(loaded.day.sizes ?? {}).map(([k, v]) => [Number(k), v])),
  });

  const b = db.batch();
  parade.assignments.forEach((a) => b.delete("assignments", a.id));
  for (const a of res.assignments)
    b.insert("assignments", {
      paradeId: parade.id,
      danceId: a.danceId,
      dancerId: a.dancerId,
      position: a.position ?? null,
      locked: !!a.locked,
      source: a.locked ? "manual" : "auto",
    });
  markChanged(loaded.day, b);
  await b.commit();
  await audit(userId, "auslosung", "parade_day", dayId, { seed: res.seed });

  return {
    shortages: res.shortages,
    warnings: res.warnings,
    seed: res.seed,
    kept: res.assignments.filter((a) => a.locked).length,
  };
}

/** Nach einer Änderung an einem veröffentlichten Tag: Status auf "geändert". */
export function markChanged(day: ParadeDay, b: Batch) {
  if (day.status !== "draft") b.update("paradeDays", day.id, { status: "changed" });
}

/** Löscht einen Aufzugstag mit allem, was daran hängt. */
export async function deleteDayCascade(dayId: string) {
  const b = db.batch();
  const [att, ass, slots, abs, pubs, notes, reports] = await Promise.all([
    db.find("dayAttendance", { dayId }),
    db.find("assignments", { paradeId: dayId }),
    db.find("paradeSlots", { paradeId: dayId }),
    db.find("paradeAbsences", { paradeId: dayId }),
    db.find("publications", { dayId }),
    db.find("notifications", { dayId }),
    db.find("absenceReports", { dayId }),
  ]);
  att.forEach((r) => b.delete("dayAttendance", r.id));
  ass.forEach((r) => b.delete("assignments", r.id));
  slots.forEach((r) => b.delete("paradeSlots", r.id));
  abs.forEach((r) => b.delete("paradeAbsences", r.id));
  pubs.forEach((r) => b.delete("publications", r.id));
  notes.forEach((r) => b.delete("notifications", r.id));
  reports.forEach((r) => b.delete("absenceReports", r.id));
  b.delete("parades", dayId);
  b.delete("paradeDays", dayId);
  await b.commit();
}

/** Löscht einen Tänzer mit allem, was daran hängt (Konten werden vorher gesondert behandelt). */
export async function deleteDancerCascade(dancerId: string) {
  const b = db.batch();
  const [elig, att, ass, abs, notes, reports] = await Promise.all([
    db.find("dancerDances", { dancerId }),
    db.find("dayAttendance", { dancerId }),
    db.find("assignments", { dancerId }),
    db.find("paradeAbsences", { dancerId }),
    db.find("notifications", { dancerId }),
    db.find("absenceReports", { dancerId }),
  ]);
  elig.forEach((r) => b.delete("dancerDances", r.id));
  att.forEach((r) => b.delete("dayAttendance", r.id));
  ass.forEach((r) => b.delete("assignments", r.id));
  abs.forEach((r) => b.delete("paradeAbsences", r.id));
  notes.forEach((r) => b.delete("notifications", r.id));
  reports.forEach((r) => b.delete("absenceReports", r.id));
  b.delete("dancers", dancerId);
  await b.commit();
}

/** Letzte Veröffentlichung eines Tages (oder null). */
export async function latestPublication(dayId: string) {
  const pubs = await db.find("publications", { dayId });
  return pubs.sort((a, b) => b.version - a.version)[0] ?? null;
}

/** Offene Plätze je Tanz: Besetzung, die zu den eingeteilten Positionen gehört, aber nicht voll ist. */
export function computeShortages(loaded: LoadedDay, dances: { id: number; key: string }[]) {
  const parade = loaded.parades[0];
  const out: { danceId: number; missing: number }[] = [];
  for (const d of dances) {
    const f = FORMATIONS[d.key];
    if (!f) continue;
    const filled = new Set(parade.assignments.filter((a) => a.danceId === d.id && a.position).map((a) => a.position!));
    const v = activeVariant(f, filled);
    const missing = v ? v.positions.filter((p) => !filled.has(p)).length : 0;
    if (missing) out.push({ danceId: d.id, missing });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Veröffentlichung                                                    */
/* ------------------------------------------------------------------ */

function buildSnapshot(loaded: LoadedDay): Snapshot {
  return {
    date: loaded.day.date,
    title: loaded.day.title,
    sizes: loaded.day.sizes ?? null,
    parades: loaded.parades.map((p) => ({
      id: p.id,
      name: p.name,
      startTime: p.startTime,
      location: p.location,
      assignments: p.assignments
        .map((a) => ({ danceId: a.danceId, dancerId: a.dancerId, position: a.position }))
        .sort((x, y) => x.danceId - y.danceId || x.dancerId.localeCompare(y.dancerId)),
    })),
  };
}

/** Persönliche Einteilung eines Tänzers als vergleichbarer Text je Aufzug. */
/** Persönliche Tänze eines Tänzers an diesem Aufzugstag (vergleichbare Liste). */
function personalPlan(s: Snapshot, dancerId: string, dances: Map<number, { name: string; key: string; sortOrder: number }>) {
  return s.parades
    .flatMap((p) => p.assignments.filter((a) => a.dancerId === dancerId))
    .sort((a, b) => (dances.get(a.danceId)?.sortOrder ?? 0) - (dances.get(b.danceId)?.sortOrder ?? 0))
    .map((a) => {
      const d = dances.get(a.danceId)!;
      const pos = positionOf(d.key, a.position);
      return pos ? `${d.name} (${pos.label})` : d.name;
    });
}

export function formatDate(d: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" }) {
  return new Date(`${d}T12:00:00`).toLocaleDateString("de-DE", opts);
}

export async function publishDay(dayId: string, userId: string, allowShortages: boolean) {
  const loaded = await loadDay(dayId);
  if (!loaded) throw new Error("Aufzugstag nicht gefunden");
  const dances = await getDances();
  const shortages = computeShortages(loaded, dances);
  if (shortages.length && !allowShortages)
    return { ok: false as const, reason: "shortages", shortages };
  const danceNames = new Map(dances.map((d) => [d.id, d]));
  const snapshot = buildSnapshot(loaded);

  const prev = await latestPublication(dayId);
  const prevSnap = prev?.snapshot as Snapshot | undefined;

  // Betroffen: alle, deren persönliche Einteilung sich gegenüber der letzten Version geändert hat.
  // Alle Anwesenden plus alle, die vorher eingeteilt waren.
  const involved = new Set<string>(loaded.attendance);
  for (const s of [snapshot, prevSnap]) s?.parades.forEach((p) => p.assignments.forEach((a) => involved.add(a.dancerId)));

  const dateText = formatDate(loaded.day.date, { weekday: "long", day: "numeric", month: "long" });
  const notes: { dancerId: string; title: string; body: string }[] = [];
  for (const id of involved) {
    const now = personalPlan(snapshot, id, danceNames);
    const before = prevSnap ? personalPlan(prevSnap, id, danceNames) : null;
    // Erste Veröffentlichung: alle Anwesenden. Danach: nur wessen Einteilung sich geändert hat.
    const changed = !prevSnap || JSON.stringify(before) !== JSON.stringify(now);
    if (!changed) continue;
    const title = prevSnap ? "Geänderte Tanzeinteilung" : "Neue Tanzeinteilung!";
    const lines = now.length
      ? `Du bist für folgende Tänze eingeteilt:\n${now.map((l) => `• ${l}`).join("\n")}`
      : before?.length
        ? "Du bist an diesem Tag nicht mehr eingeteilt."
        : "Du bist an diesem Tag für keinen Tanz eingeteilt.";
    notes.push({
      dancerId: id,
      title,
      body: `Für ${dateText} wurde ${prevSnap ? "die Einteilung geändert" : "eine neue Einteilung veröffentlicht"}.\n\n${lines}\n\nÖffne die App, um deine vollständige Einteilung zu sehen.`,
    });
  }

  const version = (prev?.version ?? 0) + 1;
  const b = db.batch();
  b.insert("publications", { dayId, version, snapshot, createdBy: userId, createdAt: new Date() });
  b.update("paradeDays", dayId, { status: "published", publishedAt: new Date() });
  const inserted = notes.map((n) =>
    b.insert("notifications", { ...n, dayId, readAt: null, pushedAt: null, createdAt: new Date() }),
  );
  await b.commit();
  await audit(userId, "veroeffentlicht", "parade_day", dayId, { version, benachrichtigt: notes.length });
  const push = await sendPush(
    inserted.map((n) => ({ notificationId: n.id, dancerId: n.dancerId, title: n.title, body: n.body, url: `/einteilung?tag=${dayId}` })),
  );
  return { ok: true as const, notified: notes.length, pushed: push.reached, version };
}

/** Alle Tänzer, die in der zuletzt veröffentlichten Einteilung eines Tages stehen. */
export async function publishedDancerIds(dayId: string) {
  const pub = await latestPublication(dayId);
  const ids = new Set<string>();
  (pub?.snapshot as Snapshot | undefined)?.parades.forEach((p) => p.assignments.forEach((a) => ids.add(a.dancerId)));
  return [...ids];
}

/** Benachrichtigt die veröffentlicht eingeteilten Tänzer (z. B. Tag abgesagt oder verschoben). */
export async function notifyDancers(dancerIds: string[], title: string, body: string, dayId: string | null, url = "/einteilung") {
  if (!dancerIds.length) return 0;
  const b = db.batch();
  const inserted = dancerIds.map((dancerId) => b.insert("notifications", { dancerId, dayId, title, body, readAt: null, pushedAt: null, createdAt: new Date() }));
  await b.commit();
  const push = await sendPush(inserted.map((n) => ({ notificationId: n.id, dancerId: n.dancerId, title, body, url })));
  return push.reached;
}
