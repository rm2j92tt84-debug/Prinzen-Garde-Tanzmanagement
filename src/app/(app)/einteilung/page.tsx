import Link from "next/link";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { formatDate, getDances, loadDay } from "@/lib/days";
import type { Snapshot } from "@/lib/published";
import { Flash } from "@/components/flash";
import { DaySwitcher } from "@/components/day-switcher";
import { PushHint } from "@/components/push";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, EmptyState, LinkButton, inputClass, cn } from "@/components/ui";
import { addAssignment, removeAssignment, replaceAssignment } from "../actions";

const shortName = (n: string) => n.replace("Tanz der ", "").replace("-Tanz", "");

type Row = { id: string; index: number; startTime: string; name: string; location: string | null; size: number; members: { assignmentId?: string; dancerId: string; manual?: boolean }[]; present: string[] };

export default async function AssignmentPage({ searchParams }: { searchParams: Promise<{ tag?: string; tanz?: string; msg?: string; tone?: string }> }) {
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  const sp = await searchParams;
  const [days, dances] = await Promise.all([db.select().from(schema.paradeDays).orderBy(asc(schema.paradeDays.date)), getDances()]);

  if (!days.length)
    return (
      <Card>
        <EmptyState>
          Noch keine Aufzugstage angelegt.
          {isAdmin && <div className="mt-3"><LinkButton href="/einstellungen/tage">Aufzugstag anlegen</LinkButton></div>}
        </EmptyState>
      </Card>
    );

  const today = new Date().toISOString().slice(0, 10);
  const day = days.find((d) => d.id === sp.tag) ?? days.find((d) => d.date >= today) ?? days[days.length - 1];
  const dance = dances.find((d) => d.key === sp.tanz) ?? dances[0];
  const self = `/einteilung?tag=${day.id}&tanz=${dance.key}`;

  // Admin sieht den aktuellen Stand, Tänzer den zuletzt veröffentlichten.
  let rows: Row[] | null = null;
  let myDances = new Set<number>();
  const loaded = await loadDay(day.id);
  if (isAdmin) {
    rows = loaded!.parades.map((p, i) => ({
      id: p.id,
      index: i + 1,
      startTime: p.startTime,
      name: p.name,
      location: p.location,
      size: p.slots.find((s) => s.danceId === dance.id)?.size ?? 0,
      members: p.assignments.filter((a) => a.danceId === dance.id).map((a) => ({ assignmentId: a.id, dancerId: a.dancerId, manual: a.source === "manual" })),
      present: p.present,
    }));
  } else {
    const [pub] = await db.select().from(schema.publications).where(eq(schema.publications.dayId, day.id)).orderBy(desc(schema.publications.version)).limit(1);
    const snap = pub?.snapshot as Snapshot | undefined;
    if (snap)
      rows = snap.parades.map((p, i) => ({
        id: p.id,
        index: i + 1,
        startTime: p.startTime,
        name: p.name,
        location: p.location,
        size: 0,
        members: p.assignments.filter((a) => a.danceId === dance.id).map((a) => ({ dancerId: a.dancerId })),
        present: [],
      }));
    myDances = new Set(snap?.parades.flatMap((p) => p.assignments.filter((a) => a.dancerId === user.dancerId).map((a) => a.danceId)) ?? []);
  }

  // Namen & (für Admin) Kandidaten
  const ids = [...new Set([...(loaded?.attendance ?? []), ...(rows ?? []).flatMap((r) => r.members.map((m) => m.dancerId))])];
  const people = ids.length ? await db.select().from(schema.dancers).where(inArray(schema.dancers.id, ids)) : [];
  const nameOf = (id: string) => {
    const d = people.find((p) => p.id === id);
    return d ? `${d.firstName} ${d.lastName}` : "—";
  };
  const elig = isAdmin && ids.length ? await db.select().from(schema.dancerDances).where(inArray(schema.dancerDances.dancerId, ids)) : [];
  const dayLoad = (id: string) => loaded!.parades.reduce((s, p) => s + p.assignments.filter((a) => a.dancerId === id).length, 0);
  const candidates = (r: Row) =>
    r.present
      .filter((id) => elig.some((e) => e.dancerId === id && e.danceId === dance.id) && !r.members.some((m) => m.dancerId === id))
      .sort((a, b) => dayLoad(a) - dayLoad(b) || nameOf(a).localeCompare(nameOf(b)));
  const options = (r: Row) =>
    candidates(r).map((id) => (
      <option key={id} value={id}>
        {nameOf(id)} ({dayLoad(id)}× heute)
      </option>
    ));

  return (
    <>
      <PushHint />
      <Flash sp={sp} />
      <DaySwitcher
        days={days.map((d) => ({ id: d.id, label: `${formatDate(d.date, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}${d.title ? ` · ${d.title}` : ""}` }))}
        current={day.id}
        extra={`&tanz=${dance.key}`}
      />

      {/* Die fünf Tänze */}
      <nav className="mt-4 grid grid-cols-6 gap-2 sm:grid-cols-5">
        {dances.map((d, i) => (
          <Link
            key={d.id}
            href={`/einteilung?tag=${day.id}&tanz=${d.key}`}
            className={cn(
              "relative rounded-xl border px-2 py-3 text-center text-sm font-semibold transition-colors sm:col-span-1",
              i < 3 ? "col-span-2" : "col-span-3",
              d.id === dance.id ? "border-garde-700 bg-garde-700 text-white shadow" : "border-beige-300 bg-white text-garde-800 hover:bg-beige-100",
            )}
          >
            {shortName(d.name)}
            {!isAdmin && myDances.has(d.id) && <span className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-gold-500" title="Hier bist du eingeteilt" />}
          </Link>
        ))}
      </nav>

      <Card className="mt-4 overflow-hidden">
        <div className="border-b border-beige-200 bg-beige-50 px-5 py-3">
          <h1 className="font-display text-xl font-bold text-garde-800">{dance.name}</h1>
          <p className="text-sm text-muted">{formatDate(day.date)}</p>
        </div>
        {!rows ? (
          <EmptyState>Die Einteilung für diesen Tag folgt.</EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState>Für diesen Tag sind noch keine Aufzüge angelegt.</EmptyState>
        ) : (
          <ul className="divide-y divide-beige-200">
            {rows.map((r) => {
              const missing = Math.max(0, r.size - r.members.length);
              return (
                <li key={r.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:gap-5">
                  <div className="shrink-0 sm:w-48">
                    <div className="font-mono text-lg font-semibold text-garde-800">{r.startTime} Uhr</div>
                    <div className="text-sm font-medium">{r.name}</div>
                    {r.location && <div className="text-xs text-muted">{r.location}</div>}
                  </div>
                  <div className="flex flex-1 flex-wrap content-start gap-2">
                    {r.members.length === 0 && missing === 0 && <span className="text-sm text-muted">Niemand eingeteilt</span>}
                    {r.members.map((m) =>
                      isAdmin ? (
                        <div key={m.assignmentId} className="flex items-center rounded-lg border border-beige-300 bg-beige-50">
                          <details className="relative">
                            <summary className="cursor-pointer list-none px-3 py-1.5 text-sm font-medium hover:text-garde-700" title="Tauschen">
                              {nameOf(m.dancerId)} {m.manual && <span className="text-xs text-gold-600">✎</span>}
                            </summary>
                            <form action={replaceAssignment.bind(null, m.assignmentId!)} className="absolute left-0 z-10 mt-1 w-72 space-y-2 rounded-lg border border-beige-200 bg-white p-3 shadow-lg">
                              <input type="hidden" name="returnTo" value={self} />
                              <div className="text-xs text-muted">{nameOf(m.dancerId)} austauschen gegen:</div>
                              <select name="dancerId" required defaultValue="" className={inputClass}>
                                <option value="" disabled>Person wählen …</option>
                                {options(r)}
                              </select>
                              <ConfirmButton size="sm" className="w-full">Austauschen</ConfirmButton>
                            </form>
                          </details>
                          <form action={removeAssignment.bind(null, m.assignmentId!)}>
                            <input type="hidden" name="returnTo" value={self} />
                            <button className="border-l border-beige-300 px-2 py-1.5 text-sm text-muted hover:text-garde-700" title="Entfernen" aria-label={`${nameOf(m.dancerId)} entfernen`}>✕</button>
                          </form>
                        </div>
                      ) : (
                        <span
                          key={m.dancerId}
                          className={cn(
                            "rounded-lg border px-3 py-1.5 text-sm",
                            m.dancerId === user.dancerId ? "border-gold-500 bg-gold-300/40 font-bold text-garde-800" : "border-beige-300 bg-beige-50",
                          )}
                        >
                          {nameOf(m.dancerId)}
                        </span>
                      ),
                    )}
                    {isAdmin && missing > 0 && (
                      <form action={addAssignment.bind(null, r.id, dance.id)} className="flex w-full gap-2 sm:w-auto">
                        <input type="hidden" name="returnTo" value={self} />
                        <select name="dancerId" required defaultValue="" className={cn(inputClass, "border-dashed border-garde-600 sm:w-64")}>
                          <option value="" disabled>{candidates(r).length ? `+ Person hinzufügen (${missing} frei)` : `${missing} fehlt – niemand verfügbar`}</option>
                          {options(r)}
                        </select>
                        <ConfirmButton size="sm" variant="secondary" disabled={!candidates(r).length}>OK</ConfirmButton>
                      </form>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {isAdmin && rows && rows.length > 0 && <p className="mt-3 text-xs text-muted">Auf einen Namen tippen zum Tauschen. Änderungen werden sofort veröffentlicht; betroffene Tänzer erhalten eine Push-Nachricht.</p>}
    </>
  );
}
