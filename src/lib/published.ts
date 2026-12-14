import "server-only";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";

export type Snapshot = {
  date: string;
  title: string | null;
  parades: { id: string; name: string; startTime: string; location: string | null; assignments: { danceId: number; dancerId: string }[] }[];
};

/** Letzte veröffentlichte Version jedes Aufzugstages (Tänzer sehen nie Entwürfe). */
export async function publishedDays() {
  const days = await db.select().from(schema.paradeDays).orderBy(asc(schema.paradeDays.date));
  const pubs = days.length
    ? await db
        .select()
        .from(schema.publications)
        .where(inArray(schema.publications.dayId, days.map((d) => d.id)))
        .orderBy(desc(schema.publications.version))
    : [];
  return days.map((day) => {
    const pub = pubs.find((p) => p.dayId === day.id);
    return { day, publication: pub ?? null, snapshot: (pub?.snapshot as Snapshot | undefined) ?? null };
  });
}

export function myPlan(snapshot: Snapshot, dancerId: string) {
  return snapshot.parades.map((p, i) => ({
    ...p,
    index: i + 1,
    mine: p.assignments.filter((a) => a.dancerId === dancerId).map((a) => a.danceId),
  }));
}

export async function danceNames() {
  const d = await db.select().from(schema.dances).orderBy(asc(schema.dances.sortOrder));
  return new Map(d.map((x) => [x.id, x.name]));
}

export async function myDancer(dancerId: string) {
  const [d] = await db.select().from(schema.dancers).where(eq(schema.dancers.id, dancerId));
  return d;
}

export const todayIso = () => new Date().toISOString().slice(0, 10);
