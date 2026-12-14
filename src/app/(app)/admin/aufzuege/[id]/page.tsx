import { notFound } from "next/navigation";
import { asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate, getDances, loadDay } from "@/lib/days";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Badge, Card, CardHeader, DayStatusBadge, Field, inputClass, PageHeader, cn } from "@/components/ui";
import {
  addAssignment,
  allocateDance,
  allocateParade,
  deleteParade,
  removeAssignment,
  replaceAssignment,
  setDanceLock,
  setSlotSizes,
  toggleLock,
  toggleParadeAbsence,
  updateParade,
} from "../../actions";

export default async function ParadePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; tone?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const [row] = await db.select().from(schema.parades).where(eq(schema.parades.id, id));
  if (!row) notFound();
  const loaded = (await loadDay(row.dayId))!;
  const idx = loaded.parades.findIndex((p) => p.id === id);
  const parade = loaded.parades[idx];
  const dances = await getDances();

  const dayIds = [...loaded.attendance];
  const people = dayIds.length
    ? await db.select().from(schema.dancers).where(inArray(schema.dancers.id, [...dayIds, ...parade.assignments.map((a) => a.dancerId)]))
    : [];
  const byId = new Map(people.map((p) => [p.id, p]));
  const elig = dayIds.length ? await db.select().from(schema.dancerDances).where(inArray(schema.dancerDances.dancerId, dayIds)) : [];
  const isEligible = (dancerId: string, danceId: number) => elig.some((e) => e.dancerId === dancerId && e.danceId === danceId);
  const fullName = (dancerId: string) => {
    const d = byId.get(dancerId);
    return d ? `${d.firstName} ${d.lastName}` : "Unbekannt";
  };
  const dayLoad = (dancerId: string) => loaded.parades.reduce((s, p) => s + p.assignments.filter((a) => a.dancerId === dancerId).length, 0);
  const inParade = (dancerId: string) => parade.assignments.filter((a) => a.dancerId === dancerId).length;

  const candidates = (danceId: number) =>
    parade.present
      .filter((d) => isEligible(d, danceId) && !parade.assignments.some((a) => a.danceId === danceId && a.dancerId === d))
      .sort((a, b) => dayLoad(a) - dayLoad(b) || fullName(a).localeCompare(fullName(b)));

  const otherDays = await db.select().from(schema.paradeDays).where(eq(schema.paradeDays.seasonId, loaded.day.seasonId)).orderBy(asc(schema.paradeDays.date));
  const options = (danceId: number) =>
    candidates(danceId).map((d) => (
      <option key={d} value={d}>
        {fullName(d)} – heute {dayLoad(d)}×{inParade(d) ? `, hier schon ${inParade(d)}×` : ""}
      </option>
    ));

  return (
    <>
      <PageHeader
        back={{ href: `/admin/tage/${loaded.day.id}`, label: formatDate(loaded.day.date) }}
        title={`Aufzug ${idx + 1} – ${parade.name}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {parade.startTime} Uhr · {parade.location ?? "Ort offen"} · {parade.present.length} anwesend <DayStatusBadge status={loaded.day.status} />
          </span>
        }
        actions={
          <form action={allocateParade.bind(null, id)}>
            <ConfirmButton variant="gold" pendingLabel="Lose aus …" confirm="Alle nicht gesperrten Einteilungen dieses Aufzugs neu auslosen? Gesperrte (🔒) bleiben erhalten.">
              Aufzug neu auslosen
            </ConfirmButton>
          </form>
        }
      />
      <Flash sp={await searchParams} />

      <div className="grid gap-4 md:grid-cols-2">
        {dances.map((d) => {
          const as = parade.assignments.filter((a) => a.danceId === d.id);
          const size = parade.slots.find((s) => s.danceId === d.id)?.size ?? 0;
          const missing = Math.max(0, size - as.length);
          const allLocked = as.length > 0 && as.every((a) => a.locked);
          const eligibleCount = parade.present.filter((p) => isEligible(p, d.id)).length;
          return (
            <Card key={d.id} className={cn(missing > 0 && as.length > 0 && "border-garde-100")}>
              <CardHeader
                title={d.name}
                sub={`${as.length}/${size} besetzt · ${eligibleCount} berechtigt anwesend`}
                right={missing > 0 ? <Badge tone="red">{missing} fehlt</Badge> : size > 0 ? <Badge tone="green">vollständig</Badge> : <Badge>nicht benötigt</Badge>}
              />
              <ul className="divide-y divide-beige-200">
                {as.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{fullName(a.dancerId)}</span>
                      {a.source === "manual" && <Badge>manuell</Badge>}
                      {!isEligible(a.dancerId, d.id) && <Badge tone="red">nicht berechtigt</Badge>}
                      {!parade.present.includes(a.dancerId) && <Badge tone="red">nicht anwesend</Badge>}
                    </div>
                    <div className="flex items-center gap-1">
                      <form action={toggleLock.bind(null, a.id)}>
                        <button className="rounded px-2 py-1 text-sm hover:bg-beige-100" title={a.locked ? "Entsperren" : "Sperren"}>
                          {a.locked ? "🔒" : "🔓"}
                        </button>
                      </form>
                      <details className="relative">
                        <summary className="cursor-pointer list-none rounded px-2 py-1 text-sm text-garde-700 hover:bg-beige-100">Tauschen</summary>
                        <form action={replaceAssignment.bind(null, a.id)} className="absolute right-0 z-10 mt-1 w-72 space-y-2 rounded-lg border border-beige-200 bg-white p-3 shadow-lg">
                          <select name="dancerId" className={inputClass} required defaultValue="">
                            <option value="" disabled>Person wählen …</option>
                            {options(d.id)}
                          </select>
                          <ConfirmButton size="sm" className="w-full">Austauschen</ConfirmButton>
                        </form>
                      </details>
                      <form action={removeAssignment.bind(null, a.id)}>
                        <button className="rounded px-2 py-1 text-sm text-muted hover:bg-garde-50 hover:text-garde-700" title="Entfernen">✕</button>
                      </form>
                    </div>
                  </li>
                ))}
                {missing > 0 && (
                  <li className="px-4 py-3">
                    <form action={addAssignment.bind(null, id, d.id)} className="flex gap-2">
                      <select name="dancerId" className={inputClass} required defaultValue="">
                        <option value="" disabled>
                          {candidates(d.id).length ? `Freien Platz besetzen (${missing} offen) …` : "Keine berechtigte Person verfügbar"}
                        </option>
                        {options(d.id)}
                      </select>
                      <ConfirmButton size="sm" variant="secondary" disabled={!candidates(d.id).length}>Hinzufügen</ConfirmButton>
                    </form>
                  </li>
                )}
              </ul>
              <div className="flex flex-wrap gap-2 border-t border-beige-200 bg-beige-50 px-4 py-2">
                <form action={allocateDance.bind(null, id, d.id)}>
                  <ConfirmButton size="sm" variant="ghost" pendingLabel="…">↻ Tanz neu auslosen</ConfirmButton>
                </form>
                {as.length > 0 && (
                  <form action={setDanceLock.bind(null, id, d.id, !allLocked)}>
                    <ConfirmButton size="sm" variant="ghost">{allLocked ? "Besetzung entsperren" : "Besetzung sperren"}</ConfirmButton>
                  </form>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Besetzungsgrößen" sub="Wie viele Tänzer pro Tanz bei diesem Aufzug benötigt werden." />
          <form action={setSlotSizes.bind(null, id)} className="space-y-2 p-5">
            {dances.map((d) => (
              <label key={d.id} className="flex items-center justify-between gap-3 text-sm whitespace-nowrap">
                {d.name}
                <input type="number" min={0} max={50} name={`size_${d.id}`} defaultValue={parade.slots.find((s) => s.danceId === d.id)?.size ?? 0} className={cn(inputClass, "w-20 text-right")} />
              </label>
            ))}
            <ConfirmButton variant="secondary" className="mt-2">Größen speichern</ConfirmButton>
          </form>
        </Card>

        <Card id="anwesenheit">
          <CardHeader title="Anwesenheit bei diesem Aufzug" sub="Grundlage ist die Tagesliste. Hier einzelne Personen für diesen Aufzug abmelden." />
          <div className="grid max-h-96 gap-1 overflow-y-auto p-4 sm:grid-cols-2">
            {dayIds
              .sort((a, b) => fullName(a).localeCompare(fullName(b)))
              .map((dancerId) => {
                const absent = parade.absent.has(dancerId);
                return (
                  <form key={dancerId} action={toggleParadeAbsence.bind(null, id, dancerId, !absent)}>
                    <button className={cn("flex w-full items-center justify-between rounded-md border px-3 py-1.5 text-left text-sm", absent ? "border-beige-200 text-muted line-through" : "border-gold-300 bg-beige-50")}>
                      {fullName(dancerId)}
                      <span className="text-xs no-underline">{absent ? "abwesend" : "da"}</span>
                    </button>
                  </form>
                );
              })}
            {dayIds.length === 0 && <p className="text-sm text-muted">Noch keine Tagesanwesenheit erfasst.</p>}
          </div>
        </Card>
      </div>

      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-medium text-garde-700">Aufzug bearbeiten, verschieben oder löschen</summary>
        <Card className="mt-3">
          <form action={updateParade.bind(null, id)} className="grid gap-3 p-5 sm:grid-cols-2">
            <Field label="Uhrzeit">
              <input type="time" name="startTime" defaultValue={parade.startTime} required className={inputClass} />
            </Field>
            <Field label="Aufzugstag">
              <select name="dayId" defaultValue={parade.dayId} className={inputClass}>
                {otherDays.map((d) => (
                  <option key={d.id} value={d.id}>
                    {formatDate(d.date, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })} {d.title ? `– ${d.title}` : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Name / Veranstaltung">
              <input name="name" defaultValue={parade.name} required className={inputClass} />
            </Field>
            <Field label="Ort">
              <input name="location" defaultValue={parade.location ?? ""} className={inputClass} />
            </Field>
            <div className="sm:col-span-2">
              <ConfirmButton variant="secondary">Speichern</ConfirmButton>
            </div>
          </form>
          <form action={deleteParade.bind(null, id)} className="border-t border-beige-200 px-5 py-4">
            <ConfirmButton variant="danger" confirm="Diesen Aufzug mit seiner Einteilung löschen?">Aufzug löschen</ConfirmButton>
          </form>
        </Card>
      </details>
    </>
  );
}
