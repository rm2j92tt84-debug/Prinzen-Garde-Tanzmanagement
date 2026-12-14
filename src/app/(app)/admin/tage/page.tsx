import Link from "next/link";
import { asc, desc, eq, gte, lt, countDistinct } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/days";
import { Flash } from "@/components/flash";
import { Card, CardHeader, DayStatusBadge, DemoBadge, EmptyState, LinkButton, PageHeader } from "@/components/ui";

async function list(upcoming: boolean) {
  const today = new Date().toISOString().slice(0, 10);
  return db
    .select({
      id: schema.paradeDays.id,
      date: schema.paradeDays.date,
      title: schema.paradeDays.title,
      status: schema.paradeDays.status,
      isDemo: schema.paradeDays.isDemo,
      parades: countDistinct(schema.parades.id),
      present: countDistinct(schema.dayAttendance.dancerId),
    })
    .from(schema.paradeDays)
    .leftJoin(schema.parades, eq(schema.parades.dayId, schema.paradeDays.id))
    .leftJoin(schema.dayAttendance, eq(schema.dayAttendance.dayId, schema.paradeDays.id))
    .where(upcoming ? gte(schema.paradeDays.date, today) : lt(schema.paradeDays.date, today))
    .groupBy(schema.paradeDays.id)
    .orderBy(upcoming ? asc(schema.paradeDays.date) : desc(schema.paradeDays.date));
}

type Row = Awaited<ReturnType<typeof list>>[number];

function DayList({ rows }: { rows: Row[] }) {
  if (!rows.length) return <EmptyState>Keine Einträge.</EmptyState>;
  return (
    <ul className="divide-y divide-beige-200">
      {rows.map((d) => (
        <li key={d.id}>
          <Link href={`/admin/tage/${d.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-beige-50 sm:px-5">
            <div className="flex items-center gap-4">
              <div className="w-14 rounded-lg border border-gold-300 bg-beige-50 py-1 text-center">
                <div className="text-xs text-muted uppercase">{formatDate(d.date, { weekday: "short" })}</div>
                <div className="font-display text-xl font-bold text-garde-700">{formatDate(d.date, { day: "numeric" })}</div>
                <div className="text-xs text-muted">{formatDate(d.date, { month: "short" })}</div>
              </div>
              <div>
                <div className="font-medium">{d.title ?? "Aufzugstag"}</div>
                <div className="text-sm text-muted">
                  {d.parades} Aufzug/Aufzüge · {d.present ? `${d.present} anwesend` : "Anwesenheit offen"}
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              {d.isDemo && <DemoBadge />}
              <DayStatusBadge status={d.status} />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function DaysPage({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  await requireAdmin();
  const [upcoming, past] = await Promise.all([list(true), list(false)]);
  return (
    <>
      <PageHeader title="Aufzugstage" subtitle="Erst den Tag wählen, dann die einzelnen Aufzüge." actions={<LinkButton href="/admin/neu" variant="gold">+ Neuer Aufzugstag</LinkButton>} />
      <Flash sp={await searchParams} />
      <Card className="mb-6">
        <CardHeader title="Kommende Aufzugstage" />
        <DayList rows={upcoming} />
      </Card>
      <Card>
        <CardHeader title="Vergangene Aufzugstage" />
        <DayList rows={past} />
      </Card>
    </>
  );
}
