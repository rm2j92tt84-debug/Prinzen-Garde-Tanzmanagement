import Link from "next/link";
import { db } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/days";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, CardHeader, DayStatusBadge, DemoBadge, EmptyState, Field, inputClass, PageHeader } from "@/components/ui";
import { createDay, createDaysFromText } from "@/app/(app)/actions";

export default async function DaysPage({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  await requireAdmin();
  const today = new Date().toISOString().slice(0, 10);
  const days = (await db.find("paradeDays", {})).sort((a, b) => a.date.localeCompare(b.date));
  return (
    <>
      <PageHeader back={{ href: "/einstellungen", label: "Einstellungen" }} title="Aufzugstage" subtitle="Pro Aufzugstag gibt es eine Einteilung für jeden der fünf Tänze." />
      <Flash sp={await searchParams} />
      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Alle Aufzugstage" />
          {days.length === 0 ? (
            <EmptyState>Noch keine Aufzugstage.</EmptyState>
          ) : (
            <ul className="divide-y divide-beige-200">
              {days.map((d) => (
                <li key={d.id}>
                  <Link href={`/einstellungen/tage/${d.id}`} className={`flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-beige-50 ${d.date < today ? "opacity-60" : ""}`}>
                    <div>
                      <div className="font-medium">{formatDate(d.date)}</div>
                      <div className="text-sm text-muted">{d.title ?? "Aufzugstag"}</div>
                    </div>
                    <span className="flex gap-2">
                      {d.isDemo && <DemoBadge />}
                      <DayStatusBadge status={d.status} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-6 lg:col-span-2">
        <Card className="h-fit">
          <CardHeader title="Neuer Aufzugstag" />
          <form action={createDay} className="space-y-4 p-5">
            <Field label="Datum">
              <input type="date" name="date" required className={inputClass} />
            </Field>
            <Field label="Bezeichnung (optional)">
              <input name="title" placeholder="z. B. Rosenmontag" className={inputClass} />
            </Field>
            <ConfirmButton>Anlegen</ConfirmButton>
          </form>
        </Card>
        <Card className="h-fit">
          <CardHeader title="Aufzugsplan einfügen" sub="Mehrere Tage auf einmal anlegen" />
          <form action={createDaysFromText} className="space-y-4 p-5">
            <Field label="Text mit Daten" hint="Z. B. den Aufzugsplan aus dem PDF kopieren und einfügen. Jedes Datum (TT.MM.JJJJ) wird ein Aufzugstag – vorhandene Tage bleiben, wie sie sind.">
              <textarea name="text" required rows={5} placeholder={"Do 07.01.2027 …\nFr 08.01.2027 …"} className={inputClass} />
            </Field>
            <ConfirmButton variant="secondary">Tage anlegen</ConfirmButton>
          </form>
        </Card>
        </div>
      </div>
    </>
  );
}
