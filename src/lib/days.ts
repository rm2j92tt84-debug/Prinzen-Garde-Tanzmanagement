import "server-only";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { allocateDay, type AllocScopeEntry, type AllocShortage } from "@/lib/allocation/engine";
import { getSettings } from "@/lib/settings";
import { audit } from "@/lib/audit";
import { sendPush } from "@/lib/push";

export async function getDances() {
  return db.select().from(schema.dances).orderBy(asc(schema.dances.sortOrder));
}

/** Lädt einen Aufzugstag mit allen Aufzügen, Besetzungsgrößen, Anwesenheit und Einteilungen. */
/**
 * In der App gibt es nur Aufzugstage. Intern hängt die Einteilung an genau einem
 * (unsichtbaren) Aufzug je Tag – so bleibt das Datenmodell für später erweiterbar.
 */
export async function ensureDayParade(dayId: string) {
  const [existing] = await db.select().from(schema.parades).where(eq(schema.parades.dayId, dayId)).limit(1);
  if (existing) return existing;
  const [p] = await db.insert(schema.parades).values({ dayId, startTime: "00:00", name: "Aufzugstag" }).returning();
  const dances = await getDances();
  await db.insert(schema.paradeSlots).values(dances.map((d) => ({ paradeId: p.id, danceId: d.id, size: d.defaultSize })));
  return p;
}

export async function loadDay(dayId: string) {
  const [day] = await db.select().from(schema.paradeDays).where(eq(schema.paradeDays.id, dayId));
  if (!day) return null;
  await ensureDayParade(dayId);
  const parades = await db
    .select()
    .from(schema.parades)
    .where(eq(schema.parades.dayId, dayId))
    .orderBy(asc(schema.parades.startTime), asc(schema.parades.name));
  const paradeIds = parades.map((p) => p.id);
  const [slots, absences, assignments, attendance] = await Promise.all([
    paradeIds.length
      ? db.select().from(schema.paradeSlots).where(inArray(schema.paradeSlots.paradeId, paradeIds))
      : [],
    paradeIds.length
      ? db.select().from(schema.paradeAbsences).where(inArray(schema.paradeAbsences.paradeId, paradeIds))
      : [],
    paradeIds.length
      ? db.select().from(schema.assignments).where(inArray(schema.assignments.paradeId, paradeIds))
      : [],
    db.select().from(schema.dayAttendance).where(eq(schema.dayAttendance.dayId, dayId)),
  ]);
  const present = new Set(attendance.map((a) => a.dancerId));
  return {
    day,
    parades: parades.map((p) => {
      const absent = new Set(absences.filter((a) => a.paradeId === p.id).map((a) => a.dancerId));
      return {
        ...p,
        slots: slots.filter((s) => s.paradeId === p.id),
        absent,
        present: [...present].filter((id) => !absent.has(id)),
        assignments: assignments.filter((a) => a.paradeId === p.id),
      };
    }),
    attendance: present,
  };
}

export type LoadedDay = NonNullable<Awaited<ReturnType<typeof loadDay>>>;

/** Einsätze und Anwesenheitstage je Tänzer in der Session – ohne den angegebenen Tag. */
export async function seasonStats(seasonId: string, excludeDayId: string) {
  const counts = await db
    .select({ dancerId: schema.assignments.dancerId, n: sql<number>`count(*)::int` })
    .from(schema.assignments)
    .innerJoin(schema.parades, eq(schema.parades.id, schema.assignments.paradeId))
    .innerJoin(schema.paradeDays, eq(schema.paradeDays.id, schema.parades.dayId))
    .where(
      and(
        eq(schema.paradeDays.seasonId, seasonId),
        ne(schema.paradeDays.id, excludeDayId),
        ne(schema.paradeDays.status, "draft"),
      ),
    )
    .groupBy(schema.assignments.dancerId);
  const days = await db
    .select({ dancerId: schema.dayAttendance.dancerId, n: sql<number>`count(*)::int` })
    .from(schema.dayAttendance)
    .innerJoin(schema.paradeDays, eq(schema.paradeDays.id, schema.dayAttendance.dayId))
    .where(
      and(
        eq(schema.paradeDays.seasonId, seasonId),
        ne(schema.paradeDays.id, excludeDayId),
        ne(schema.paradeDays.status, "draft"),
      ),
    )
    .groupBy(schema.dayAttendance.dancerId);
  return {
    assignments: new Map(counts.map((c) => [c.dancerId, c.n])),
    daysPresent: new Map(days.map((c) => [c.dancerId, c.n])),
  };
}

export type RunResult = { shortages: AllocShortage[]; warnings: string[]; seed: number; kept: number };

/**
 * Führt die automatische Einteilung aus und speichert sie.
 * scope = undefined → ganzer Tag; sonst nur die angegebenen Aufzüge/Tänze.
 * Gesperrte Einträge bleiben immer erhalten.
 */
export async function runAllocation(
  dayId: string,
  userId: string,
  scope?: AllocScopeEntry[],
): Promise<RunResult> {
  const loaded = await loadDay(dayId);
  if (!loaded) throw new Error("Aufzugstag nicht gefunden");
  const settings = await getSettings();
  const stats = await seasonStats(loaded.day.seasonId, dayId);

  const presentIds = [...loaded.attendance];
  const dancerRows = presentIds.length
    ? await db
        .select({
          id: schema.dancers.id,
          maxPerParade: schema.dancers.maxDancesPerParade,
          active: schema.dancers.active,
        })
        .from(schema.dancers)
        .where(inArray(schema.dancers.id, presentIds))
    : [];
  const elig = presentIds.length
    ? await db.select().from(schema.dancerDances).where(inArray(schema.dancerDances.dancerId, presentIds))
    : [];
  const conflicts = await db.select().from(schema.danceConflicts);

  const active = new Set(dancerRows.filter((d) => d.active).map((d) => d.id));
  const existing = loaded.parades.flatMap((p) => p.assignments);

  const res = allocateDay({
    dancers: dancerRows
      .filter((d) => d.active)
      .map((d) => ({
        id: d.id,
        eligible: elig.filter((e) => e.dancerId === d.id).map((e) => e.danceId),
        maxPerParade: d.maxPerParade,
        seasonAssignments: stats.assignments.get(d.id) ?? 0,
        seasonDaysPresent: stats.daysPresent.get(d.id) ?? 0,
      })),
    parades: loaded.parades.map((p) => ({
      id: p.id,
      present: p.present.filter((id) => active.has(id)),
      slots: p.slots.map((s) => ({ danceId: s.danceId, size: s.size })),
    })),
    existing: existing.map((a) => ({
      paradeId: a.paradeId,
      danceId: a.danceId,
      dancerId: a.dancerId,
      locked: a.locked,
    })),
    scope,
    conflicts: conflicts.map((c) => [c.danceA, c.danceB] as [number, number]),
    defaultMaxPerParade: settings.maxDancesPerParade,
  });

  const paradeIds = loaded.parades.map((p) => p.id);
  const sourceOf = new Map(existing.map((a) => [`${a.paradeId}|${a.danceId}|${a.dancerId}`, a.source]));

  await db.transaction(async (tx) => {
    if (paradeIds.length)
      await tx.delete(schema.assignments).where(inArray(schema.assignments.paradeId, paradeIds));
    if (res.assignments.length)
      await tx.insert(schema.assignments).values(
        res.assignments.map((a) => ({
          paradeId: a.paradeId,
          danceId: a.danceId,
          dancerId: a.dancerId,
          locked: !!a.locked,
          source: sourceOf.get(`${a.paradeId}|${a.danceId}|${a.dancerId}`) ?? ("auto" as const),
        })),
      );
    await markChanged(dayId, tx);
    await audit(userId, "auslosung", "parade_day", dayId, { scope: scope ?? "ganzer Tag", seed: res.seed }, tx);
  });

  return {
    shortages: res.shortages,
    warnings: res.warnings,
    seed: res.seed,
    kept: existing.filter((a) => a.locked).length,
  };
}

/** Nach einer Änderung an einem veröffentlichten Tag: Status auf "geändert". */
export async function markChanged(dayId: string, tx: Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db = db) {
  await tx
    .update(schema.paradeDays)
    .set({ status: sql`case when ${schema.paradeDays.status} = 'draft' then 'draft' else 'changed' end` })
    .where(eq(schema.paradeDays.id, dayId));
}

/** Fehlbestände aus dem aktuellen Stand berechnen (für Anzeige und Freigabe-Prüfung). */
export function computeShortages(loaded: LoadedDay) {
  const out: { paradeId: string; danceId: number; missing: number }[] = [];
  for (const p of loaded.parades)
    for (const s of p.slots) {
      const n = p.assignments.filter((a) => a.danceId === s.danceId).length;
      if (n < s.size) out.push({ paradeId: p.id, danceId: s.danceId, missing: s.size - n });
    }
  return out;
}

/* ------------------------------------------------------------------ */
/* Veröffentlichung                                                    */
/* ------------------------------------------------------------------ */

type Snapshot = {
  date: string;
  title: string | null;
  parades: {
    id: string;
    name: string;
    startTime: string;
    location: string | null;
    assignments: { danceId: number; dancerId: string }[];
  }[];
};

function buildSnapshot(loaded: LoadedDay): Snapshot {
  return {
    date: loaded.day.date,
    title: loaded.day.title,
    parades: loaded.parades.map((p) => ({
      id: p.id,
      name: p.name,
      startTime: p.startTime,
      location: p.location,
      assignments: p.assignments
        .map((a) => ({ danceId: a.danceId, dancerId: a.dancerId }))
        .sort((x, y) => x.danceId - y.danceId || x.dancerId.localeCompare(y.dancerId)),
    })),
  };
}

/** Persönliche Einteilung eines Tänzers als vergleichbarer Text je Aufzug. */
/** Persönliche Tänze eines Tänzers an diesem Aufzugstag (vergleichbare Liste). */
function personalPlan(s: Snapshot, dancerId: string, danceNames: Map<number, string>) {
  return s.parades
    .flatMap((p) => p.assignments.filter((a) => a.dancerId === dancerId).map((a) => a.danceId))
    .sort((a, b) => a - b)
    .map((d) => danceNames.get(d)!) ;
}

export function formatDate(d: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" }) {
  return new Date(`${d}T12:00:00`).toLocaleDateString("de-DE", opts);
}

export async function publishDay(dayId: string, userId: string, allowShortages: boolean) {
  const loaded = await loadDay(dayId);
  if (!loaded) throw new Error("Aufzugstag nicht gefunden");
  const shortages = computeShortages(loaded);
  if (shortages.length && !allowShortages)
    return { ok: false as const, reason: "shortages", shortages };

  const dances = await getDances();
  const danceNames = new Map(dances.map((d) => [d.id, d.name]));
  const snapshot = buildSnapshot(loaded);

  const [prev] = await db
    .select()
    .from(schema.publications)
    .where(eq(schema.publications.dayId, dayId))
    .orderBy(sql`${schema.publications.version} desc`)
    .limit(1);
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

  let inserted: (typeof schema.notifications.$inferSelect)[] = [];
  await db.transaction(async (tx) => {
    await tx.insert(schema.publications).values({
      dayId,
      version: (prev?.version ?? 0) + 1,
      snapshot,
      createdBy: userId,
    });
    await tx
      .update(schema.paradeDays)
      .set({ status: "published", publishedAt: new Date() })
      .where(eq(schema.paradeDays.id, dayId));
    if (notes.length)
      inserted = await tx.insert(schema.notifications).values(notes.map((n) => ({ ...n, dayId }))).returning();
    await audit(userId, "veroeffentlicht", "parade_day", dayId, { version: (prev?.version ?? 0) + 1, benachrichtigt: notes.length }, tx);
  });
  const push = await sendPush(
    inserted.map((n) => ({ notificationId: n.id, dancerId: n.dancerId, title: n.title, body: n.body, url: `/einteilung?tag=${dayId}` })),
  );
  return { ok: true as const, notified: notes.length, pushed: push.reached, version: (prev?.version ?? 0) + 1 };
}
