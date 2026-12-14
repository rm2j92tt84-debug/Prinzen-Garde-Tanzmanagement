import { notFound } from "next/navigation";
import { inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate, getDances, loadDay } from "@/lib/days";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, CardHeader, DayStatusBadge, Field, inputClass, LinkButton, PageHeader, cn } from "@/components/ui";
import { addParade, deleteDay, deleteParade, toggleParadeAbsence, updateDay, updateParade } from "@/app/(app)/actions";

const shortName = (n: string) => n.replace("Tanz der ", "").replace("-Tanz", "");

export default async function DaySettings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; tone?: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const loaded = await loadDay(id);
  if (!loaded) notFound();
  const { day, parades } = loaded;
  const dances = await getDances();
  const present = [...loaded.attendance];
  const people = present.length ? await db.select().from(schema.dancers).where(inArray(schema.dancers.id, present)) : [];
  people.sort((a, b) => a.lastName.localeCompare(b.lastName));

  return (
    <>
      <PageHeader
        back={{ href: "/einstellungen/tage", label: "Aufzugstage" }}
        title={formatDate(day.date)}
        subtitle={<span className="flex items-center gap-2">{day.title ?? "Aufzugstag"} <DayStatusBadge status={day.status} /></span>}
        actions={<LinkButton href={`/einstellungen/anwesenheit?tag=${id}`} variant="gold">Anwesenheit eintragen</LinkButton>}
      />
      <Flash sp={await searchParams} />

      <h2 className="mb-2 text-xs font-semibold tracking-wide text-gold-600 uppercase">Aufzüge & Besetzungsgrößen</h2>
      <div className="space-y-4">
        {parades.map((p, i) => (
          <Card key={p.id}>
            <form action={updateParade.bind(null, p.id)} className="space-y-4 p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-garde-800">Aufzug {i + 1}</div>
              <div className="grid gap-3 sm:grid-cols-[110px_1fr_1fr]">
                <Field label="Uhrzeit">
                  <input type="time" name="startTime" defaultValue={p.startTime} required className={inputClass} />
                </Field>
                <Field label="Name / Veranstaltung">
                  <input name="name" defaultValue={p.name} required className={inputClass} />
                </Field>
                <Field label="Ort">
                  <input name="location" defaultValue={p.location ?? ""} className={inputClass} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {dances.map((d) => (
                  <Field key={d.id} label={shortName(d.name)}>
                    <input type="number" min={0} max={50} name={`size_${d.id}`} defaultValue={p.slots.find((s) => s.danceId === d.id)?.size ?? 0} className={inputClass} />
                  </Field>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ConfirmButton variant="secondary" size="sm">Speichern</ConfirmButton>
                <ConfirmButton formAction={deleteParade.bind(null, p.id)} variant="ghost" size="sm" confirm={`Aufzug „${p.name}“ mit seiner Einteilung löschen?`}>Aufzug löschen</ConfirmButton>
              </div>
            </form>
          </Card>
        ))}
        <Card>
          <CardHeader title="+ Aufzug hinzufügen" />
          <form action={addParade.bind(null, id)} className="grid gap-3 p-5 sm:grid-cols-[110px_1fr_1fr_auto] sm:items-end">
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
        </Card>
      </div>

      {present.length > 0 && parades.length > 1 && (
        <details id="abmeldungen" className="mt-6">
          <summary className="cursor-pointer text-sm font-medium text-garde-700">Abmeldungen für einzelne Aufzüge (z. B. kommt später)</summary>
          <Card className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="bg-beige-100 text-left">
                  <th className="px-4 py-2">Tänzer</th>
                  {parades.map((p) => <th key={p.id} className="px-2 py-2 text-center">{p.startTime}</th>)}
                </tr>
              </thead>
              <tbody>
                {people.map((d) => (
                  <tr key={d.id} className="border-t border-beige-200">
                    <td className="px-4 py-1">{d.firstName} {d.lastName}</td>
                    {parades.map((p) => {
                      const absent = p.absent.has(d.id);
                      return (
                        <td key={p.id} className="px-2 py-1 text-center">
                          <form action={toggleParadeAbsence.bind(null, p.id, d.id, !absent)}>
                            <button className={cn("w-16 rounded px-2 py-0.5 text-xs", absent ? "bg-garde-50 text-garde-700" : "bg-emerald-50 text-emerald-700")}>{absent ? "fehlt" : "da"}</button>
                          </form>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-4 py-2 text-xs text-muted">Wirkt bei der nächsten Einteilung. Bereits eingeteilte Personen werden beim Abmelden aus diesem Aufzug entfernt.</p>
          </Card>
        </details>
      )}

      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-medium text-garde-700">Datum ändern oder Tag löschen</summary>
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
            <ConfirmButton variant="danger" confirm="Aufzugstag mit allen Aufzügen und Einteilungen endgültig löschen?">Aufzugstag löschen</ConfirmButton>
          </form>
        </Card>
      </details>
    </>
  );
}
