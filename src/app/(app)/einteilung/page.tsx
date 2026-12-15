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
import { Stage, groupDot, type StageSeat } from "@/components/stage";
import { FORMATIONS, GROUPS, KORPS, activeVariant, effectiveGroup, positionOf, type Group } from "@/lib/formations";
import { needsErfahren } from "@/lib/allocation/engine";
import { getSettings } from "@/lib/settings";
import { clearPosition, setPosition } from "../actions";

const shortName = (n: string) => n.replace("Tanz der ", "");
const short = (d: { firstName: string; lastName: string }) => `${d.firstName} ${d.lastName.charAt(0)}.`;

type Member = { dancerId: string; position: string | null; manual?: boolean };

export default async function AssignmentPage({
  searchParams,
}: {
  searchParams: Promise<{ tag?: string; tanz?: string; pos?: string; msg?: string; tone?: string }>;
}) {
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
  const formation = FORMATIONS[dance.key];
  const self = `/einteilung?tag=${day.id}&tanz=${dance.key}`;
  const loaded = (await loadDay(day.id))!;
  const parade = loaded.parades[0];

  // Admin sieht den aktuellen Stand, Tänzer den zuletzt veröffentlichten.
  let all: Member[] | null = null;
  let allDances: { danceId: number; dancerId: string; position: string | null }[] = [];
  if (isAdmin) {
    allDances = parade.assignments.map((a) => ({ danceId: a.danceId, dancerId: a.dancerId, position: a.position }));
    all = parade.assignments.filter((a) => a.danceId === dance.id).map((a) => ({ dancerId: a.dancerId, position: a.position, manual: a.source === "manual" }));
  } else {
    const [pub] = await db.select().from(schema.publications).where(eq(schema.publications.dayId, day.id)).orderBy(desc(schema.publications.version)).limit(1);
    const snap = pub?.snapshot as Snapshot | undefined;
    if (snap) {
      allDances = snap.parades.flatMap((p) => p.assignments).map((a) => ({ ...a, position: a.position ?? null }));
      all = allDances.filter((a) => a.danceId === dance.id).map((a) => ({ dancerId: a.dancerId, position: a.position }));
    }
  }
  const myDances = allDances.filter((a) => a.dancerId === user.dancerId);

  const ids = [...new Set([...loaded.attendance, ...allDances.map((m) => m.dancerId)])];
  const people = ids.length ? await db.select().from(schema.dancers).where(inArray(schema.dancers.id, ids)) : [];
  const person = new Map(people.map((p) => [p.id, p]));
  const groupOf = (id: string) => {
    const d = person.get(id);
    return d ? effectiveGroup(d.korps, d.dancesAs) : null;
  };

  const filledKeys = new Set((all ?? []).filter((m) => m.position).map((m) => m.position!));
  const variant = formation ? activeVariant(formation, filledKeys) : undefined;
  const { special, positionRules } = await getSettings();
  const seats: StageSeat[] = formation
    ? formation.positions.map((p) => {
        const m = all?.find((x) => x.position === p.key);
        const d = m && person.get(m.dancerId);
        const lead = needsErfahren(dance.key, variant, p.key, special);
        const ts = special.tiefschritt && !!p.tiefschritt;
        return m
          ? { key: p.key, dancerId: m.dancerId, name: d ? short(d) : "—", group: groupOf(m.dancerId), manual: m.manual, lead, tiefschritt: ts }
          : { key: p.key, missing: !!variant?.positions.includes(p.key), inactive: !variant?.positions.includes(p.key), lead, tiefschritt: ts };
      })
    : [];
  const missing = seats.filter((s) => s.missing).length;
  const filled = seats.filter((s) => s.name).length;
  const legacy = (all ?? []).filter((m) => !m.position); // Veröffentlichung vor Einführung der Formationen

  /* ---------- Admin: ausgewählte Position bearbeiten ---------- */
  const selected = isAdmin ? positionOf(dance.key, sp.pos) : undefined;
  let editor: React.ReactNode = null;
  if (selected && all) {
    const allowed = positionRules[dance.key]?.[selected.role] ?? [];
    const elig = ids.length ? await db.select().from(schema.dancerDances).where(inArray(schema.dancerDances.dancerId, ids)) : [];
    const current = all.find((m) => m.position === selected.key);
    const needLead = needsErfahren(dance.key, activeVariant(formation, new Set([...filledKeys, selected.key])), selected.key, special);
    const load = (id: string) => parade.assignments.filter((a) => a.dancerId === id).length;
    const candidates = parade.present
      .filter((id) => {
        const d = person.get(id);
        const g = groupOf(id);
        return (
          d?.active &&
          id !== current?.dancerId &&
          g && allowed.includes(g) &&
          (!special.tiefschritt || !selected.tiefschritt || d.tiefschritt) &&
          (!needLead || d.erfahren) &&
          elig.some((e) => e.dancerId === id && e.danceId === dance.id)
        );
      })
      .sort((a, b) => load(a) - load(b) || short(person.get(a)!).localeCompare(short(person.get(b)!)));
    const back = `${self}&pos=${selected.key}`;
    editor = (
      <Card id="bearbeiten" className="mt-4 border-gold-400">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-beige-200 bg-beige-50 px-5 py-3">
          <div>
            <h2 className="font-display text-lg font-bold text-garde-800">
              {selected.label} {special.tiefschritt && selected.tiefschritt && <span className="text-sm font-normal">· Tiefschritte</span>}
              {needLead && <span className="text-sm font-normal"> · Führung (Tanzerfahrene)</span>}
            </h2>
            <p className="text-xs text-muted">Erlaubt: {allowed.map((g) => GROUPS[g]).join(", ") || "niemand (siehe Regeln)"}</p>
          </div>
          <Link href={self} scroll={false} className="text-sm text-muted hover:text-garde-700">Schließen ✕</Link>
        </div>
        <div className="space-y-3 p-5 text-sm">
          <div>
            Aktuell: <strong>{current ? `${person.get(current.dancerId)?.firstName} ${person.get(current.dancerId)?.lastName}` : "frei"}</strong>
          </div>
          <form action={setPosition.bind(null, day.id, dance.id, selected.key)} className="flex flex-col gap-2 sm:flex-row">
            <input type="hidden" name="returnTo" value={back} />
            <select name="dancerId" required defaultValue="" className={inputClass}>
              <option value="" disabled>{candidates.length ? "Person wählen …" : "Niemand Passendes anwesend"}</option>
              {candidates.map((id) => {
                const d = person.get(id)!;
                const other = all.find((m) => m.dancerId === id);
                const pos = other && positionOf(dance.key, other.position);
                return (
                  <option key={id} value={id}>
                    {d.firstName} {d.lastName} · {d.korps ? KORPS[d.korps as keyof typeof KORPS] : "–"} ·{" "}
                    {pos ? `wechselt von ${pos.label}` : load(id) ? `tanzt heute ${load(id)}×` : "noch frei"}
                  </option>
                );
              })}
            </select>
            <ConfirmButton disabled={!candidates.length}>{current ? "Austauschen" : "Einsetzen"}</ConfirmButton>
          </form>
          {current && (
            <form action={clearPosition.bind(null, day.id, dance.id, selected.key)}>
              <input type="hidden" name="returnTo" value={self} />
              <ConfirmButton variant="secondary" size="sm">Position leeren</ConfirmButton>
            </form>
          )}
        </div>
      </Card>
    );
  }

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
              "relative rounded-xl border px-1 py-3 text-center text-xs font-semibold transition-colors sm:col-span-1 sm:text-sm",
              i < 3 ? "col-span-2" : "col-span-3",
              d.id === dance.id ? "border-garde-700 bg-garde-700 text-white shadow" : "border-beige-300 bg-white text-garde-800 hover:bg-beige-100",
            )}
          >
            {shortName(d.name)}
            {myDances.some((m) => m.danceId === d.id) && <span className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-gold-500" title="Hier bist du eingeteilt" />}
          </Link>
        ))}
      </nav>

      {!isAdmin && myDances.length > 0 && (
        <Card className="mt-4 border-gold-400 bg-gold-300/20 px-5 py-3 text-sm">
          <div className="font-semibold text-garde-800">Deine Tänze an diesem Tag</div>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {dances
              .filter((d) => myDances.some((m) => m.danceId === d.id))
              .map((d) => {
                const pos = positionOf(d.key, myDances.find((m) => m.danceId === d.id)?.position);
                return (
                  <li key={d.id}>
                    <Link href={`/einteilung?tag=${day.id}&tanz=${d.key}`} className="hover:underline">
                      {d.name}
                      {pos && <span className="text-muted"> · {pos.label}{pos.tiefschritt && special.tiefschritt ? " (Tiefschritte)" : ""}</span>}
                    </Link>
                  </li>
                );
              })}
          </ul>
        </Card>
      )}

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-beige-200 bg-beige-50 px-5 py-3">
          <div>
            <h1 className="font-display text-xl font-bold text-garde-800">{dance.name}</h1>
            <p className="text-sm text-muted">{formatDate(day.date)}{formation && ` · ${formation.description}`}</p>
          </div>
          {all && <span className="text-sm text-muted">{filled} Tänzer{isAdmin && missing ? ` · ${missing} Pflichtplätze frei` : ""}</span>}
        </div>
        {!all ? (
          <EmptyState>Die Einteilung für diesen Tag folgt.</EmptyState>
        ) : (
          <div className="space-y-3 p-3 sm:p-5">
            {formation && <Stage formation={formation} seats={seats} me={user.dancerId} linkFor={isAdmin ? (k) => `${self}&pos=${k}#bearbeiten` : undefined} selected={selected?.key} />}
            {formation && !variant && legacy.length === 0 && (
              <p className="rounded-lg bg-garde-50 px-3 py-2 text-sm text-garde-800">
                Dieser Tanz ist an diesem Tag nicht besetzt – es sind nicht genug passende Tänzer für eine erlaubte Besetzung da.
              </p>
            )}
            {legacy.length > 0 && (
              <p className="text-sm">Ohne Position eingeteilt: {legacy.map((m) => (person.get(m.dancerId) ? short(person.get(m.dancerId)!) : "—")).join(", ")}</p>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              {(Object.keys(GROUPS) as Group[]).map((g) => (
                <span key={g} className="flex items-center gap-1.5">
                  <span className={cn("inline-block h-3 w-3 rounded-sm", groupDot[g])} /> {GROUPS[g]}
                </span>
              ))}
              <span>⤓ Tiefschritte</span>
              <span>★ Führung (Tanzerfahrene)</span>
              {isAdmin && <span>✎ manuell gesetzt</span>}
            </div>
          </div>
        )}
      </Card>
      {editor}
      {isAdmin && all && (
        <p className="mt-3 text-xs text-muted">
          Auf eine Position tippen, um sie zu besetzen oder zu tauschen. Gestrichelte Plätze sind frei bzw. werden nur bei genug Tänzern besetzt. Änderungen werden sofort veröffentlicht; betroffene Tänzer erhalten eine Push-Nachricht.
        </p>
      )}
    </>
  );
}
