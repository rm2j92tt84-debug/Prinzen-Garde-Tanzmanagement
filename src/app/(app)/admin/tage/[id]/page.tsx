import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { computeShortages, formatDate, getDances, loadDay } from "@/lib/days";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Badge, Card, CardHeader, DayStatusBadge, DemoBadge, EmptyState, Field, inputClass, LinkButton, Notice, PageHeader, cn } from "@/components/ui";
import { addParade, allocateWholeDay, deleteDay, publish, updateDay } from "../../actions";

export default async function DayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; tone?: string; bestaetigen?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const loaded = await loadDay(id);
  if (!loaded) notFound();
  const { day, parades } = loaded;
  const dances = await getDances();

  const ids = [...new Set([...loaded.attendance, ...parades.flatMap((p) => p.assignments.map((a) => a.dancerId))])];
  const people = ids.length ? await db.select().from(schema.dancers).where(inArray(schema.dancers.id, ids)) : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  const short = (dancerId: string) => {
    const d = byId.get(dancerId);
    return d ? `${d.firstName} ${d.lastName.charAt(0)}.` : "?";
  };

  const shortages = computeShortages(loaded);
  const totalAssigned = parades.reduce((s, p) => s + p.assignments.length, 0);
  const pubs = await db
    .select()
    .from(schema.publications)
    .where(eq(schema.publications.dayId, id))
    .orderBy(desc(schema.publications.version));

  // Einsätze je Tänzer über den Tag
  const load = [...loaded.attendance]
    .map((dancerId) => ({
      dancerId,
      perParade: parades.map((p) => ({
        present: p.present.includes(dancerId),
        dances: p.assignments.filter((a) => a.dancerId === dancerId).map((a) => a.danceId),
      })),
    }))
    .map((r) => ({ ...r, total: r.perParade.reduce((s, x) => s + x.dances.length, 0) }))
    .sort((a, b) => b.total - a.total || short(a.dancerId).localeCompare(short(b.dancerId)));

  const steps = [
    { label: "Aufzüge anlegen", done: parades.length > 0 },
    { label: "Anwesenheit bestätigen", done: !!day.attendanceConfirmedAt && loaded.attendance.size > 0 },
    { label: "Automatisch einteilen", done: totalAssigned > 0 },
    { label: "Prüfen & veröffentlichen", done: day.status === "published" },
  ];

  return (
    <>
      <PageHeader
        back={{ href: "/admin/tage", label: "Alle Aufzugstage" }}
        title={formatDate(day.date)}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {day.title ?? "Aufzugstag"} <DayStatusBadge status={day.status} /> {day.isDemo && <DemoBadge />}
          </span>
        }
      />
      <Flash sp={sp} />

      {/* Fortschritt */}
      <ol className="mb-6 grid gap-2 sm:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.label} className={cn("flex items-center gap-2 rounded-lg border px-3 py-2 text-sm", s.done ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-beige-200 bg-white text-muted")}>
            <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold", s.done ? "bg-emerald-600 text-white" : "bg-beige-200 text-ink")}>
              {s.done ? "✓" : i + 1}
            </span>
            {s.label}
          </li>
        ))}
      </ol>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Aufzüge */}
        <Card className="lg:col-span-2">
          <CardHeader title="Aufzüge an diesem Tag" sub="Jeder Aufzug hat seine eigene Einteilung für alle fünf Tänze." />
          {parades.length === 0 ? (
            <EmptyState>Noch keine Aufzüge. Lege unten den ersten an.</EmptyState>
          ) : (
            <ul className="divide-y divide-beige-200">
              {parades.map((p, i) => {
                const open = shortages.filter((s) => s.paradeId === p.id).reduce((s, x) => s + x.missing, 0);
                const capacity = p.slots.reduce((s, x) => s + x.size, 0);
                return (
                  <li key={p.id}>
                    <Link href={`/admin/aufzuege/${p.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-beige-50 sm:px-5">
                      <div className="flex items-center gap-3">
                        <span className="rounded-md bg-garde-700 px-2 py-1 font-mono text-sm font-semibold text-white">{p.startTime}</span>
                        <div>
                          <div className="font-medium">
                            Aufzug {i + 1} – {p.name}
                          </div>
                          <div className="text-sm text-muted">{p.location ?? "Ort offen"} · {p.present.length} anwesend</div>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        {p.assignments.length === 0 ? (
                          <Badge>nicht eingeteilt</Badge>
                        ) : open > 0 ? (
                          <Badge tone="red">{open} Plätze offen</Badge>
                        ) : (
                          <Badge tone="green">{p.assignments.length}/{capacity} besetzt</Badge>
                        )}
                        {p.assignments.some((a) => a.locked) && <Badge tone="gold">🔒 {p.assignments.filter((a) => a.locked).length}</Badge>}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <details className="border-t border-beige-200">
            <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-garde-700">+ Aufzug hinzufügen</summary>
            <form action={addParade.bind(null, id)} className="grid gap-3 px-5 pb-5 sm:grid-cols-[110px_1fr_1fr_auto] sm:items-end">
              <Field label="Uhrzeit">
                <input type="time" name="startTime" required className={inputClass} />
              </Field>
              <Field label="Name / Veranstaltung">
                <input name="name" required className={inputClass} />
              </Field>
              <Field label="Ort">
                <input name="location" className={inputClass} />
              </Field>
              <ConfirmButton>Hinzufügen</ConfirmButton>
            </form>
          </details>
        </Card>

        {/* Anwesenheit & Aktionen */}
        <div className="space-y-6">
          <Card>
            <CardHeader title="Anwesenheit" />
            <div className="space-y-3 p-5">
              <div className="flex items-baseline gap-2">
                <span className="font-display text-3xl font-bold text-garde-700">{loaded.attendance.size}</span>
                <span className="text-muted">Tänzer anwesend</span>
              </div>
              {day.attendanceConfirmedAt ? (
                <p className="text-sm text-muted">Bestätigt am {day.attendanceConfirmedAt.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</p>
              ) : (
                <p className="text-sm text-muted">Noch nicht erfasst.</p>
              )}
              <LinkButton href={`/admin/tage/${id}/anwesenheit`} variant="secondary" className="w-full">
                Anwesenheitsliste {loaded.attendance.size ? "bearbeiten" : "erfassen / importieren"}
              </LinkButton>
            </div>
          </Card>
          <Card>
            <CardHeader title="Einteilung" />
            <div className="space-y-3 p-5">
              <form action={allocateWholeDay.bind(null, id)}>
                <ConfirmButton
                  variant="gold"
                  size="lg"
                  className="w-full"
                  disabled={!parades.length || !loaded.attendance.size}
                  pendingLabel="Lose aus …"
                  confirm={totalAssigned ? "Alle nicht gesperrten Einteilungen dieses Tages werden neu ausgelost. Gesperrte (🔒) bleiben erhalten. Fortfahren?" : undefined}
                >
                  {totalAssigned ? "Ganzen Tag neu auslosen" : "Automatische Einteilung erstellen"}
                </ConfirmButton>
              </form>
              <p className="text-xs text-muted">Berücksichtigt Berechtigungen, Anwesenheit je Aufzug, Besetzungsgrößen und die Verteilung über den ganzen Tag und die Session.</p>
              {totalAssigned > 0 && (
                <form action={publish.bind(null, id, !!sp.bestaetigen)} className="border-t border-beige-200 pt-3">
                  {sp.bestaetigen && shortages.length > 0 && <Notice tone="warn">Wirklich mit {shortages.reduce((s, x) => s + x.missing, 0)} offenen Plätzen veröffentlichen?</Notice>}
                  <ConfirmButton className="w-full" disabled={day.status === "published"} confirm="Einteilung veröffentlichen und betroffene Tänzer benachrichtigen?">
                    {day.status === "published" ? "Veröffentlicht ✓" : sp.bestaetigen ? "Trotzdem veröffentlichen" : day.status === "changed" ? "Änderungen veröffentlichen" : "Veröffentlichen"}
                  </ConfirmButton>
                  {pubs.length > 0 && <p className="mt-2 text-xs text-muted">Zuletzt: Version {pubs[0].version}, {pubs[0].createdAt.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</p>}
                </form>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Gesamtübersicht */}
      {totalAssigned > 0 && (
        <Card className="mt-6 overflow-hidden">
          <CardHeader title="Gesamtübersicht der Tanzeinteilungen" sub={shortages.length ? `${shortages.reduce((s, x) => s + x.missing, 0)} Plätze unbesetzt – rot markiert` : "Alle Plätze besetzt"} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="bg-beige-100 text-left">
                  <th className="px-4 py-2 font-semibold">Tanz</th>
                  {parades.map((p, i) => (
                    <th key={p.id} className="px-4 py-2 font-semibold">
                      <Link href={`/admin/aufzuege/${p.id}`} className="hover:underline">
                        Aufzug {i + 1} · {p.startTime}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dances.map((d) => (
                  <tr key={d.id} className="border-t border-beige-200 align-top">
                    <td className="px-4 py-2 font-medium text-garde-800">{d.name}</td>
                    {parades.map((p) => {
                      const as = p.assignments.filter((a) => a.danceId === d.id);
                      const size = p.slots.find((s) => s.danceId === d.id)?.size ?? 0;
                      return (
                        <td key={p.id} className="px-4 py-2">
                          <div className="flex flex-wrap gap-1">
                            {as.map((a) => (
                              <span key={a.id} className="rounded bg-beige-100 px-1.5 py-0.5">
                                {short(a.dancerId)}
                                {a.locked && " 🔒"}
                              </span>
                            ))}
                            {Array.from({ length: Math.max(0, size - as.length) }, (_, k) => (
                              <span key={k} className="rounded border border-dashed border-garde-600 px-1.5 py-0.5 text-garde-700">fehlt</span>
                            ))}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Verteilung über den Tag */}
      {totalAssigned > 0 && (
        <Card className="mt-6 overflow-hidden">
          <CardHeader title="Einsätze je Tänzer an diesem Tag" sub="Zeigt, wie gleichmäßig die Tänze über den Tag verteilt sind." />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="bg-beige-100 text-left">
                  <th className="px-4 py-2">Tänzer</th>
                  {parades.map((p, i) => (
                    <th key={p.id} className="px-4 py-2">A{i + 1}</th>
                  ))}
                  <th className="px-4 py-2 text-right">Gesamt</th>
                </tr>
              </thead>
              <tbody>
                {load.map((r) => (
                  <tr key={r.dancerId} className="border-t border-beige-200">
                    <td className="px-4 py-1.5">{short(r.dancerId)}</td>
                    {r.perParade.map((x, i) => (
                      <td key={i} className="px-4 py-1.5 text-xs">
                        {!x.present ? (
                          <span className="text-muted">abwesend</span>
                        ) : x.dances.length ? (
                          x.dances.map((dId) => dances.find((d) => d.id === dId)?.name.replace("Tanz der ", "").replace("-Tanz", "")).join(", ")
                        ) : (
                          <span className="text-muted">–</span>
                        )}
                      </td>
                    ))}
                    <td className="px-4 py-1.5 text-right font-semibold">{r.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Bearbeiten / Löschen */}
      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-medium text-garde-700">Aufzugstag bearbeiten oder löschen</summary>
        <Card className="mt-3">
          <form action={updateDay.bind(null, id)} className="grid gap-3 p-5 sm:grid-cols-[180px_1fr_auto] sm:items-end">
            <Field label="Datum">
              <input type="date" name="date" defaultValue={day.date} required className={inputClass} />
            </Field>
            <Field label="Bezeichnung">
              <input name="title" defaultValue={day.title ?? ""} className={inputClass} />
            </Field>
            <ConfirmButton variant="secondary">Speichern</ConfirmButton>
          </form>
          <form action={deleteDay.bind(null, id)} className="border-t border-beige-200 px-5 py-4">
            <ConfirmButton variant="danger" confirm="Aufzugstag mit allen Aufzügen, Einteilungen und Veröffentlichungen endgültig löschen?">
              Aufzugstag löschen
            </ConfirmButton>
          </form>
        </Card>
      </details>
    </>
  );
}
