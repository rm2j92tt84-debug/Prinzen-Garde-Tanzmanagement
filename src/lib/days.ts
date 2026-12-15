import "server-only";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { allocateDay, type AllocShortage } from "@/lib/allocation/engine";
import { FORMATIONS, activeVariant, effectiveGroup, positionOf } from "@/lib/formations";
import type { Snapshot } from "@/lib/published";
import { getSettings } from "@/lib/settings";
import { audit } from "@/lib/audit";
import { sendPush } from "@/lib/push";

export async function getDances() {
  return db.select().from(schema.dances).orderBy(asc(schema.dances.sortOrder));
}

/**
 * In der App gibt es nur Aufzugstage. Intern hängt die Einteilung an genau einem
 * (unsichtbaren) Aufzug je Tag – so bleibt das Datenmodell für später erweiterbar.
 */
export async function ensureDayParade(dayId: string) {
  const [existing] = await db.select().from(schema.parades).where(eq(schema.parades.dayId, dayId)).limit(1);
  if (existing) return existing;
  const [p] = await db.insert(schema.parades).values({ dayId, startTime: "00:00", name: "Aufzugstag" }).returning();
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
 * Führt die automatische Einteilung für den ganzen Tag aus und speichert sie.
 * Es wird immer komplett neu eingeteilt: manuelle Änderungen gelten nur bis zur nächsten Auslosung
 * und können dabei wieder ausgetauscht werden.
 */
export async function runAllocation(dayId: string, userId: string, opts: { keep?: boolean } = {}): Promise<RunResult> {
  const loaded = await loadDay(dayId);
  if (!loaded) throw new Error("Aufzugstag nicht gefunden");
  const parade = loaded.parades[0];
  const settings = await getSettings();
  const stats = await seasonStats(loaded.day.seasonId, dayId);
  const dances = await getDances();

  const presentIds = [...loaded.attendance];
  const dancerRows = presentIds.length
    ? await db.select().from(schema.dancers).where(inArray(schema.dancers.id, presentIds))
    : [];
  const elig = presentIds.length
    ? await db.select().from(schema.dancerDances).where(inArray(schema.dancerDances.dancerId, presentIds))
    : [];
  const conflicts = await db.select().from(schema.danceConflicts);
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
  });

  await db.transaction(async (tx) => {
    await tx.delete(schema.assignments).where(eq(schema.assignments.paradeId, parade.id));
    if (res.assignments.length)
      await tx.insert(schema.assignments).values(
        res.assignments.map((a) => ({
          paradeId: parade.id,
          danceId: a.danceId,
          dancerId: a.dancerId,
          position: a.position,
          locked: !!a.locked,
          source: a.locked ? ("manual" as const) : ("auto" as const),
        })),
      );
    await markChanged(dayId, tx);
    await audit(userId, "auslosung", "parade_day", dayId, { seed: res.seed }, tx);
  });

  return {
    shortages: res.shortages,
    warnings: res.warnings,
    seed: res.seed,
    kept: res.assignments.filter((a) => a.locked).length,
  };
}

/** Nach einer Änderung an einem veröffentlichten Tag: Status auf "geändert". */
export async function markChanged(dayId: string, tx: Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db = db) {
  await tx
    .update(schema.paradeDays)
    .set({ status: sql`case when ${schema.paradeDays.status} = 'draft' then 'draft' else 'changed' end` })
    .where(eq(schema.paradeDays.id, dayId));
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

/** Alle Tänzer, die in der zuletzt veröffentlichten Einteilung eines Tages stehen. */
export async function publishedDancerIds(dayId: string) {
  const [pub] = await db
    .select({ snapshot: schema.publications.snapshot })
    .from(schema.publications)
    .where(eq(schema.publications.dayId, dayId))
    .orderBy(sql`${schema.publications.version} desc`)
    .limit(1);
  const ids = new Set<string>();
  (pub?.snapshot as Snapshot | undefined)?.parades.forEach((p) => p.assignments.forEach((a) => ids.add(a.dancerId)));
  return [...ids];
}

/** Benachrichtigt die veröffentlicht eingeteilten Tänzer (z. B. Tag abgesagt oder verschoben). */
export async function notifyDancers(dancerIds: string[], title: string, body: string, dayId: string | null, url = "/einteilung") {
  if (!dancerIds.length) return 0;
  const inserted = await db.insert(schema.notifications).values(dancerIds.map((dancerId) => ({ dancerId, dayId, title, body }))).returning();
  const push = await sendPush(inserted.map((n) => ({ notificationId: n.id, dancerId: n.dancerId, title, body, url })));
  return push.reached;
}
