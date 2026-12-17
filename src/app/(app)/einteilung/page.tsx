import Link from "next/link";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { formatDate, getDances, latestPublication, loadDay } from "@/lib/days";
import type { Snapshot } from "@/lib/published";
import { Flash } from "@/components/flash";
import { DaySwitcher } from "@/components/day-switcher";
import { PushHint } from "@/components/push";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, EmptyState, LinkButton, buttonClass, inputClass, cn } from "@/components/ui";
import { Stage, groupDot, type StageSeat } from "@/components/stage";
import { FORMATIONS, GROUPS, KORPS, activeVariant, effectiveGroup, positionOf, type Group } from "@/lib/formations";
import { explainSize, needsErfahren } from "@/lib/allocation/engine";
import { getSettings } from "@/lib/settings";
import { applyAbsences, clearPosition, setDanceSize, discardEdits, dismissAbsence, reportAbsence, saveEdits, setPosition, withdrawAbsence } from "../actions";

const shortName = (n: string) => n.replace("Tanz der ", "");
const short = (d: { firstName: string; lastName: string }) => `${d.firstName} ${d.lastName.charAt(0)}.`;

type Member = { dancerId: string; position: string | null; manual?: boolean };

export default async function AssignmentPage({
  searchParams,
}: {
  searchParams: Promise<{ tag?: string; tanz?: string; pos?: string; edit?: string; msg?: string; tone?: string }>;
}) {
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  const sp = await searchParams;
  const [days, dances] = await Promise.all([db.find("paradeDays", {}).then((r) => r.sort((a, b) => a.date.localeCompare(b.date))), getDances()]);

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
  const edit = isAdmin && sp.edit === "1";
  const editQ = edit ? "&edit=1" : "";
  const self = `/einteilung?tag=${day.id}&tanz=${dance.key}${editQ}`;
  const loaded = (await loadDay(day.id))!;
  const parade = loaded.parades[0];

  // Admin sieht den aktuellen Arbeitsstand, alle anderen den zuletzt veröffentlichten.
  let all: Member[] | null = null;
  let allDances: { danceId: number; dancerId: string; position: string | null }[] = [];
  const pub = await latestPublication(day.id);
  const published = pub?.snapshot as Snapshot | undefined;
  // Ungespeicherte Änderungen = Unterschied zwischen Arbeitsstand und letzter Veröffentlichung
  const keyOf = (a: { danceId: number; dancerId: string; position?: string | null }) => `${a.danceId}|${a.position}|${a.dancerId}`;
  const pubKeys = new Set((published?.parades ?? []).flatMap((p) => p.assignments).map(keyOf));
  const liveKeys = new Set(parade.assignments.map(keyOf));
  const pending = isAdmin && published ? [...liveKeys].filter((k) => !pubKeys.has(k)).length + [...pubKeys].filter((k) => !liveKeys.has(k)).length : 0;
  if (isAdmin) {
    allDances = parade.assignments.map((a) => ({ danceId: a.danceId, dancerId: a.dancerId, position: a.position }));
    all = parade.assignments.filter((a) => a.danceId === dance.id).map((a) => ({ dancerId: a.dancerId, position: a.position, manual: a.source === "manual" }));
  } else {
    const snap = published;
    if (snap) {
      allDances = snap.parades.flatMap((p) => p.assignments).map((a) => ({ ...a, position: a.position ?? null }));
      all = allDances.filter((a) => a.danceId === dance.id).map((a) => ({ dancerId: a.dancerId, position: a.position }));
    }
  }
  const myDances = allDances.filter((a) => a.dancerId === user.dancerId);

  /* ---------- Abmeldungen („Ich bin verhindert“) ---------- */
  const upcoming = day.date >= today;
  const openAbsences = isAdmin
    ? await db.find("absenceReports", { dayId: day.id, handledAt: null })
    : [];
  const myAbsence = user.dancerId ? await db.get("absenceReports", `${day.id}_${user.dancerId}`) : null;

  const ids = [...new Set([...loaded.attendance, ...allDances.map((m) => m.dancerId), ...openAbsences.map((a) => a.dancerId)])];
  const people = await db.getMany("dancers", ids);
  const person = new Map(people.map((p) => [p.id, p]));
  const groupOf = (id: string) => {
    const d = person.get(id);
    return d ? effectiveGroup(d.korps, d.dancesAs) : null;
  };

  /* ---------- Admin: dieselbe Person mehrfach in einem Tanz? ---------- */
  // Auch zwei Einträge mit gleichem Namen zählen (z. B. jemand wurde versehentlich doppelt als Tänzer angelegt).
  const nameKey = (id: string) => {
    const d = person.get(id);
    return d ? `${d.firstName} ${d.lastName}`.toLocaleLowerCase("de").replace(/\s+/g, " ").trim() : id;
  };
  const duplicates = isAdmin
    ? dances.flatMap((d) => {
        const byName = new Map<string, typeof allDances>();
        for (const a of allDances.filter((x) => x.danceId === d.id)) byName.set(nameKey(a.dancerId), [...(byName.get(nameKey(a.dancerId)) ?? []), a]);
        return [...byName.values()]
          .filter((list) => list.length > 1)
          .map((list) => {
            const p = person.get(list[0].dancerId);
            return {
              dance: d,
              name: p ? `${p.firstName} ${p.lastName}` : "Unbekannt",
              positions: list.map((a) => positionOf(d.key, a.position)?.label ?? "ohne Position"),
            };
          });
      })
    : [];
  const dupText = duplicates.map((x) => `${shortName(x.dance.name)}: ${x.name} (${x.positions.join(", ")})`).join("; ");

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

  /* ---------- Admin: Warum ist der Tanz nicht größer? ---------- */
  let why: { nextSize: number; missing: string[] } | null = null;
  const manualSize = day.sizes?.[String(dance.id)];
  if (isAdmin && !manualSize && formation && parade.present.length && (variant?.size ?? 0) < formation.variants[0].size) {
    const eligAll = await db.find("dancerDances", { dancerId: { in: parade.present } });
    const present = parade.present
      .map((id) => person.get(id))
      .filter((d) => d?.active)
      .map((d) => ({ group: effectiveGroup(d!.korps, d!.dancesAs), eligible: eligAll.filter((e) => e.dancerId === d!.id).map((e) => e.danceId), erfahren: d!.erfahren, tiefschritt: d!.tiefschritt }));
    why = explainSize(dance.key, dance.id, variant?.size ?? 0, present, positionRules, special);
  }

  /* ---------- Admin: ausgewählte Position bearbeiten ---------- */
  const selected = edit ? positionOf(dance.key, sp.pos) : undefined;
  let editor: React.ReactNode = null;
  if (selected && all) {
    const allowed = positionRules[dance.key]?.[selected.role] ?? [];
    const elig = await db.find("dancerDances", { dancerId: { in: ids } });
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
            <p className="text-xs text-muted">
              Erlaubt: {allowed.map((g) => GROUPS[g]).join(", ") || "niemand (siehe Regeln)"}
              {selected.prefer && ` · bevorzugt: ${selected.prefer.map((g) => GROUPS[g]).join(", ")}`}
            </p>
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
      {duplicates.length > 0 && (
        <div role="alert" className="mb-4 rounded-lg border-2 border-red-400 bg-red-50 px-4 py-3 text-sm text-red-900">
          <div className="font-bold">⚠ Doppelt eingetragen – bitte vor dem Senden prüfen</div>
          <ul className="mt-1 list-disc pl-5">
            {duplicates.map((x) => (
              <li key={`${x.dance.id}|${x.name}`}>
                <Link href={`/einteilung?tag=${day.id}&tanz=${x.dance.key}${editQ}`} className="font-semibold underline">{x.dance.name}</Link>: {x.name} steht{" "}
                {x.positions.length}× drin ({x.positions.join(", ")})
              </li>
            ))}
          </ul>
        </div>
      )}
      {isAdmin && !edit && pending > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm">
          <span>Für diesen Tag gibt es {pending} ungespeicherte Änderung{pending > 1 ? "en" : ""} – die Tänzer sehen noch die alte Einteilung.</span>
          <LinkButton href={`${self}&edit=1`} size="sm">Weiter bearbeiten</LinkButton>
        </div>
      )}
      {isAdmin && openAbsences.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm">
          <div className="font-semibold text-garde-800">
            {openAbsences.length === 1 ? "1 Abmeldung" : `${openAbsences.length} Abmeldungen`} für {formatDate(day.date, { weekday: "short", day: "numeric", month: "long" })}
          </div>
          <ul className="mt-1 space-y-1">
            {openAbsences.map((a) => {
              const d = person.get(a.dancerId);
              const assigned = parade.assignments.filter((x) => x.dancerId === a.dancerId).length;
              return (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>{d ? `${d.firstName} ${d.lastName}` : "—"}</strong>
                    <span className="text-muted"> · {assigned ? `in ${assigned} Tanz/Tänzen eingeteilt` : "nicht eingeteilt"}{a.note ? ` · „${a.note}“` : ""}</span>
                  </span>
                  <form action={dismissAbsence.bind(null, a.id, day.id)}>
                    <button className="text-xs text-muted underline hover:text-garde-700">ohne Änderung erledigt</button>
                  </form>
                </li>
              );
            })}
          </ul>
          <form action={applyAbsences.bind(null, day.id)} className="mt-2">
            <ConfirmButton size="sm" confirm="Abmeldungen übernehmen? Die Personen werden aus Anwesenheit und Einteilung genommen, die Lücken werden möglichst ohne weitere Umstellungen gefüllt und – falls schon veröffentlicht – die betroffenen Tänzer benachrichtigt.">
              Übernehmen &amp; Lücken füllen
            </ConfirmButton>
          </form>
        </div>
      )}
      <DaySwitcher
        days={days.map((d) => ({ id: d.id, label: `${formatDate(d.date, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}${d.title ? ` · ${d.title}` : ""}` }))}
        current={day.id}
        extra={`&tanz=${dance.key}${editQ}`}
      />

      {/* Die fünf Tänze */}
      <nav className="mt-4 grid grid-cols-6 gap-2 sm:grid-cols-5">
        {dances.map((d, i) => (
          <Link
            key={d.id}
            href={`/einteilung?tag=${day.id}&tanz=${d.key}${editQ}`}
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

      {user.dancerId && upcoming && (
        <div className="mt-4 rounded-lg border border-beige-300 bg-white px-4 py-3 text-sm">
          {myAbsence && !myAbsence.handledAt ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>✓ Du hast dich für diesen Tag <strong>abgemeldet</strong>. Die Tanzleitung passt die Einteilung an.</span>
              <form action={withdrawAbsence.bind(null, day.id)}>
                <button className="text-xs font-semibold text-garde-700 underline">Abmeldung zurücknehmen</button>
              </form>
            </div>
          ) : myAbsence?.handledAt && !myDances.length ? (
            <span>Du bist für diesen Tag abgemeldet.</span>
          ) : (
            <details>
              <summary className="cursor-pointer font-semibold text-garde-700 select-none">Du kannst an diesem Tag nicht? Hier abmelden</summary>
              <form action={reportAbsence.bind(null, day.id)} className="mt-2 flex flex-wrap items-center gap-2">
                <input name="note" maxLength={120} placeholder="Notiz (optional, z. B. „erst ab 14 Uhr“)" className={cn(inputClass, "max-w-xs flex-1")} />
                <ConfirmButton size="sm" variant="secondary" confirm="Für diesen Tag abmelden? Die Tanzleitung wird benachrichtigt.">Ich bin verhindert</ConfirmButton>
              </form>
              <p className="mt-1 text-xs text-muted">Bitte keine Gründe zu Gesundheit o. Ä. angeben.</p>
            </details>
          )}
        </div>
      )}

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-beige-200 bg-beige-50 px-5 py-3">
          <div>
            <h1 className="font-display text-xl font-bold text-garde-800">{dance.name}</h1>
            <p className="text-sm text-muted">{formatDate(day.date)}{formation && ` · ${formation.description}`}</p>
          </div>
          <div className="flex items-center gap-3">
            {all && <span className="text-sm text-muted">{filled} Tänzer{isAdmin && missing ? ` · ${missing} Pflichtplätze frei` : ""}</span>}
            {isAdmin && all && !edit && (
              <LinkButton href={`${self}&edit=1`} size="sm">✎ Bearbeiten</LinkButton>
            )}
          </div>
        </div>
        {edit && formation?.manualSizes && (
          <div className="flex flex-wrap items-center gap-2 border-b border-beige-200 bg-gold-300/15 px-5 py-3 text-sm">
            <span className="font-semibold text-garde-800">Besetzung:</span>
            {[...formation.manualSizes.map((m) => ({ value: String(m.size), label: m.label, on: manualSize === m.size })), { value: "auto", label: "Automatisch", on: !manualSize }].map((o) =>
              o.on ? (
                <span key={o.value} aria-current="true" className={buttonClass("primary", "sm")}>✓ {o.label}</span>
              ) : (
              <form key={o.value} action={setDanceSize.bind(null, day.id, dance.id)}>
                <input type="hidden" name="returnTo" value={self} />
                <input type="hidden" name="size" value={o.value} />
                <ConfirmButton
                  size="sm"
                  variant="secondary"
                  confirm={o.value !== "auto" && variant && Number(o.value) < variant.size ? `${dance.name} auf ${o.label} verkleinern? Die hinteren bzw. äußeren Plätze werden geleert.` : undefined}
                >
                  {o.label}
                </ConfirmButton>
              </form>
              ),
            )}
            <span className="text-xs text-muted">
              {manualSize ? `Von Hand gewählt – gilt auch bei späteren Nachmeldungen. Aktuell tanzen ${filled}.` : `Die App wählt die größte Besetzung, für die genug Tänzer da sind (aktuell ${filled}).`}
            </span>
          </div>
        )}
        {!all ? (
          <EmptyState>Die Einteilung für diesen Tag folgt.</EmptyState>
        ) : (
          <div className="space-y-3 p-3 sm:p-5">
            {formation && <Stage formation={formation} seats={seats} me={user.dancerId} linkFor={edit ? (k) => `${self}&pos=${k}#bearbeiten` : undefined} selected={selected?.key} />}
            {formation && filled > 0 && (
              <details className="group rounded-lg border border-beige-200 bg-white text-sm">
                <summary className="cursor-pointer list-none px-3 py-2 font-semibold text-garde-700 select-none">
                  <span className="group-open:hidden">▸</span><span className="hidden group-open:inline">▾</span> Aufstellung als Liste
                </summary>
                <ul className="grid gap-x-6 border-t border-beige-200 px-3 py-2 sm:grid-cols-2">
                  {formation.positions
                    .map((p) => ({ p, m: all?.find((x) => x.position === p.key) }))
                    .filter(({ m }) => m)
                    .map(({ p, m }) => {
                      const d = person.get(m!.dancerId);
                      return (
                        <li key={p.key} className={cn("flex justify-between gap-3 border-b border-beige-100 py-1.5 last:border-0", m!.dancerId === user.dancerId && "font-bold text-garde-700")}>
                          <span className="text-muted">{p.label}</span>
                          <span className="text-right font-semibold">{d ? `${d.firstName} ${d.lastName}` : "—"}</span>
                        </li>
                      );
                    })}
                </ul>
              </details>
            )}
            {formation && !variant && legacy.length === 0 && (
              <p className="rounded-lg bg-garde-50 px-3 py-2 text-sm text-garde-800">
                Dieser Tanz ist an diesem Tag nicht besetzt – es sind nicht genug passende Tänzer für eine erlaubte Besetzung da.
              </p>
            )}
            {why && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
                <strong>Warum nicht {why.nextSize} Tänzer?</strong>{" "}
                {why.missing.length
                  ? `Für die nächstgrößere Besetzung fehlt: ${why.missing.join(" · ")}.`
                  : "Genug Personen sind da, aber sie lassen sich nicht regelkonform auf alle Plätze verteilen (z. B. Führungs- oder Tiefschritt-Plätze, Höchstzahl pro Tag oder Konflikte mit anderen Tänzen)."}
                {" "}Tipp: Unter Tänzer verwalten „Tanzerfahren“, „Tiefschritte“ und die Tanzberechtigungen prüfen.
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
              <span>RS = Reiterseite · KS = Kommandantenseite</span>
              <span>⤓ Tiefschritte</span>
              <span>★ Führung (Tanzerfahrene)</span>
              {isAdmin && <span>✎ manuell gesetzt</span>}
            </div>
          </div>
        )}
      </Card>
      {editor}
      {edit && all && (
        <p className="mt-3 mb-24 text-xs text-muted">
          Auf eine Position tippen, um sie zu besetzen oder zu tauschen. Gestrichelte Plätze sind frei bzw. werden nur bei genug Tänzern besetzt.
          Deine Änderungen werden gesammelt und erst mit „Speichern &amp; benachrichtigen“ veröffentlicht – dann bekommen nur die betroffenen Tänzer eine Push-Nachricht.
        </p>
      )}
      {edit && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t-4 border-garde-700 bg-white/95 px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.12)] backdrop-blur">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
            <div className="text-sm">
              <span className="font-bold text-garde-700 uppercase">Bearbeitungsmodus</span>
              <span className="ml-2 text-muted">{pending ? `${pending} ungespeicherte Änderung${pending > 1 ? "en" : ""}` : "noch keine Änderungen"}</span>
            </div>
            <div className="flex gap-2">
              <form action={discardEdits.bind(null, day.id)}>
                <input type="hidden" name="returnTo" value={self} />
                <ConfirmButton variant="secondary" size="sm" confirm={pending ? "Alle ungespeicherten Änderungen verwerfen?" : undefined}>
                  {pending ? "Verwerfen" : "Beenden"}
                </ConfirmButton>
              </form>
              <form action={saveEdits.bind(null, day.id)}>
                <input type="hidden" name="returnTo" value={self} />
                <ConfirmButton
                  size="sm"
                  disabled={!pending && !!published}
                  confirm={duplicates.length ? `Achtung, doppelt eingetragen: ${dupText}. Trotzdem speichern und an alle senden?` : undefined}
                >
                  Speichern &amp; benachrichtigen
                </ConfirmButton>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
