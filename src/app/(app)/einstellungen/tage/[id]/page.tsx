import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { formatDate, getDances, loadDay } from "@/lib/days";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, CardHeader, DayStatusBadge, Field, inputClass, LinkButton, PageHeader } from "@/components/ui";
import { deleteDay, updateDay } from "@/app/(app)/actions";

export default async function DaySettings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; tone?: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const loaded = await loadDay(id);
  if (!loaded) notFound();
  const { day } = loaded;
  const slots = loaded.parades[0].slots;
  const dances = await getDances();

  return (
    <>
      <PageHeader
        back={{ href: "/einstellungen/tage", label: "Aufzugstage" }}
        title={formatDate(day.date)}
        subtitle={<span className="flex items-center gap-2">{day.title ?? "Aufzugstag"} <DayStatusBadge status={day.status} /></span>}
        actions={<LinkButton href={`/einstellungen/anwesenheit?tag=${id}`} variant="gold">Anwesenheit eintragen</LinkButton>}
      />
      <Flash sp={await searchParams} />
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader title="Aufzugstag bearbeiten" />
          <form action={updateDay.bind(null, id)} className="space-y-4 p-5">
            <Field label="Datum">
              <input type="date" name="date" defaultValue={day.date} required className={inputClass} />
            </Field>
            <Field label="Bezeichnung (optional)">
              <input name="title" defaultValue={day.title ?? ""} className={inputClass} placeholder="z. B. Rosenmontag" />
            </Field>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Wie viele Tänzer pro Tanz?</legend>
              <div className="space-y-2">
                {dances.map((d) => (
                  <label key={d.id} className="flex items-center justify-between gap-3 text-sm whitespace-nowrap">
                    {d.name}
                    <span className="w-20 shrink-0">
                      <input type="number" min={0} max={50} name={`size_${d.id}`} defaultValue={slots.find((s) => s.danceId === d.id)?.size ?? d.defaultSize} className={`${inputClass} text-right`} />
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <ConfirmButton>Speichern</ConfirmButton>
          </form>
        </Card>
        <Card className="h-fit">
          <CardHeader title="Tag löschen" />
          <form action={deleteDay.bind(null, id)} className="p-5">
            <p className="mb-3 text-sm text-muted">Löscht den Aufzugstag mit Anwesenheit und Einteilung.</p>
            <ConfirmButton variant="danger" confirm="Aufzugstag mit Anwesenheit und Einteilung endgültig löschen?">Aufzugstag löschen</ConfirmButton>
          </form>
        </Card>
      </div>
    </>
  );
}
