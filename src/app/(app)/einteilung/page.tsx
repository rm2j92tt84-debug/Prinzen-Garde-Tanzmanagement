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

type Member = { assignmentId?: string; dancerId: string; manual?: boolean };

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
  const loaded = (await loadDay(day.id))!;
  const parade = loaded.parades[0];

  // Admin sieht den aktuellen Stand, Tänzer den zuletzt veröffentlichten.
  let members: Member[] | null = null;
  let size = 0;
  let myDances = new Set<number>();
  if (isAdmin) {
    size = parade.slots.find((s) => s.danceId === dance.id)?.size ?? 0;
    members = parade.assignments
      .filter((a) => a.danceId === dance.id)
      .map((a) => ({ assignmentId: a.id, dancerId: a.dancerId, manual: a.source === "manual" }));
  } else {
    const [pub] = await db.select().from(schema.publications).where(eq(schema.publications.dayId, day.id)).orderBy(desc(schema.publications.version)).limit(1);
    const snap = pub?.snapshot as Snapshot | undefined;
    if (snap) {
      const all = snap.parades.flatMap((p) => p.assignments);
      members = [...new Set(all.filter((a) => a.danceId === dance.id).map((a) => a.dancerId))].map((dancerId) => ({ dancerId }));
      myDances = new Set(all.filter((a) => a.dancerId === user.dancerId).map((a) => a.danceId));
    }
  }

  const ids = [...new Set([...loaded.attendance, ...(members ?? []).map((m) => m.dancerId)])];
  const people = ids.length ? await db.select().from(schema.dancers).where(inArray(schema.dancers.id, ids)) : [];
  const nameOf = (id: string) => {
    const d = people.find((p) => p.id === id);
    return d ? `${d.firstName} ${d.lastName}` : "—";
  };
  const sorted = (members ?? []).sort((a, b) => nameOf(a.dancerId).localeCompare(nameOf(b.dancerId)));

  // Kandidaten für Admin: anwesend, berechtigt, noch nicht in diesem Tanz – wer heute wenig tanzt, zuerst.
  const elig = isAdmin && ids.length ? await db.select().from(schema.dancerDances).where(inArray(schema.dancerDances.dancerId, ids)) : [];
  const load = (id: string) => parade.assignments.filter((a) => a.dancerId === id).length;
  const candidates = isAdmin
    ? parade.present
        .filter((id) => elig.some((e) => e.dancerId === id && e.danceId === dance.id) && !sorted.some((m) => m.dancerId === id))
        .sort((a, b) => load(a) - load(b) || nameOf(a).localeCompare(nameOf(b)))
    : [];
  const options = candidates.map((id) => (
    <option key={id} value={id}>
      {nameOf(id)} ({load(id) ? `tanzt schon ${load(id)}×` : "noch frei"})
    </option>
  ));
  const missing = Math.max(0, size - sorted.length);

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
            {myDances.has(d.id) && <span className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-gold-500" title="Hier bist du eingeteilt" />}
          </Link>
        ))}
      </nav>

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-beige-200 bg-beige-50 px-5 py-3">
          <div>
            <h1 className="font-display text-xl font-bold text-garde-800">{dance.name}</h1>
            <p className="text-sm text-muted">{formatDate(day.date)}</p>
          </div>
          {members && <span className="text-sm text-muted">{sorted.length} Tänzer{isAdmin && size ? ` von ${size}` : ""}</span>}
        </div>
        {!members ? (
          <EmptyState>Die Einteilung für diesen Tag folgt.</EmptyState>
        ) : sorted.length === 0 && missing === 0 ? (
          <EmptyState>Niemand eingeteilt.</EmptyState>
        ) : (
          <div className="p-5">
            <ul className="grid gap-2 sm:grid-cols-2">
              {sorted.map((m) =>
                isAdmin ? (
                  <li key={m.assignmentId} className="flex items-center rounded-lg border border-beige-300 bg-beige-50">
                    <details className="relative flex-1">
                      <summary className="cursor-pointer list-none px-4 py-2.5 font-medium hover:text-garde-700" title="Tauschen">
                        {nameOf(m.dancerId)} {m.manual && <span className="text-xs text-gold-600" title="manuell geändert">✎</span>}
                      </summary>
                      <form action={replaceAssignment.bind(null, m.assignmentId!)} className="absolute left-0 z-10 mt-1 w-72 space-y-2 rounded-lg border border-beige-200 bg-white p-3 shadow-lg">
                        <input type="hidden" name="returnTo" value={self} />
                        <div className="text-xs text-muted">{nameOf(m.dancerId)} austauschen gegen:</div>
                        <select name="dancerId" required defaultValue="" className={inputClass}>
                          <option value="" disabled>{candidates.length ? "Person wählen …" : "Niemand verfügbar"}</option>
                          {options}
                        </select>
                        <ConfirmButton size="sm" className="w-full" disabled={!candidates.length}>Austauschen</ConfirmButton>
                      </form>
                    </details>
                    <form action={removeAssignment.bind(null, m.assignmentId!)}>
                      <input type="hidden" name="returnTo" value={self} />
                      <button className="border-l border-beige-300 px-3 py-2.5 text-muted hover:text-garde-700" title="Entfernen" aria-label={`${nameOf(m.dancerId)} entfernen`}>✕</button>
                    </form>
                  </li>
                ) : (
                  <li
                    key={m.dancerId}
                    className={cn(
                      "rounded-lg border px-4 py-2.5",
                      m.dancerId === user.dancerId ? "border-gold-500 bg-gold-300/40 font-bold text-garde-800" : "border-beige-300 bg-beige-50",
                    )}
                  >
                    {nameOf(m.dancerId)} {m.dancerId === user.dancerId && <span className="text-sm font-normal">(du)</span>}
                  </li>
                ),
              )}
            </ul>
            {isAdmin && missing > 0 && (
              <form action={addAssignment.bind(null, parade.id, dance.id)} className="mt-3 flex gap-2">
                <input type="hidden" name="returnTo" value={self} />
                <select name="dancerId" required defaultValue="" className={cn(inputClass, "border-dashed border-garde-600")}>
                  <option value="" disabled>{candidates.length ? `+ Person hinzufügen (${missing} ${missing === 1 ? "Platz" : "Plätze"} frei)` : `${missing} fehlt – niemand Berechtigtes verfügbar`}</option>
                  {options}
                </select>
                <ConfirmButton variant="secondary" disabled={!candidates.length}>OK</ConfirmButton>
              </form>
            )}
          </div>
        )}
      </Card>
      {isAdmin && members && members.length + missing > 0 && (
        <p className="mt-3 text-xs text-muted">Auf einen Namen tippen zum Tauschen. Änderungen werden sofort veröffentlicht; betroffene Tänzer erhalten eine Push-Nachricht.</p>
      )}
    </>
  );
}
