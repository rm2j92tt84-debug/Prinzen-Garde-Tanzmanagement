import Link from "next/link";
import { asc, countDistinct, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/days";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, CardHeader, DayStatusBadge, DemoBadge, EmptyState, Field, inputClass, PageHeader } from "@/components/ui";
import { createDay } from "@/app/(app)/actions";

export default async function DaysPage({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  await requireAdmin();
  const today = new Date().toISOString().slice(0, 10);
  const days = await db
    .select({
      id: schema.paradeDays.id,
      date: schema.paradeDays.date,
      title: schema.paradeDays.title,
      status: schema.paradeDays.status,
      isDemo: schema.paradeDays.isDemo,
      parades: countDistinct(schema.parades.id),
    })
    .from(schema.paradeDays)
    .leftJoin(schema.parades, eq(schema.parades.dayId, schema.paradeDays.id))
    .groupBy(schema.paradeDays.id)
    .orderBy(asc(schema.paradeDays.date));
  return (
    <>
      <PageHeader back={{ href: "/einstellungen", label: "Einstellungen" }} title="Aufzugstage" subtitle="Ein Aufzugstag enthält beliebig viele Aufzüge." />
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
                      <div className="text-sm text-muted">{d.title ?? "Aufzugstag"} · {d.parades} Aufzüge</div>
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
        <Card className="h-fit lg:col-span-2">
          <CardHeader title="Neuer Aufzugstag" />
          <form action={createDay} className="space-y-4 p-5">
            <Field label="Datum">
              <input type="date" name="date" required className={inputClass} />
            </Field>
            <Field label="Bezeichnung (optional)">
              <input name="title" placeholder="z. B. Samstag – Sitzungen" className={inputClass} />
            </Field>
            <Field label="Aufzüge (eine Zeile pro Aufzug)" hint="Uhrzeit Name @ Ort – z. B. „11:00 Frühschoppen @ Brauhaus Sion“">
              <textarea name="parades" rows={4} className={inputClass} placeholder={"11:00 Veranstaltung A @ Ort A\n14:30 Veranstaltung B @ Ort B"} />
            </Field>
            <ConfirmButton>Anlegen</ConfirmButton>
          </form>
        </Card>
      </div>
    </>
  );
}
