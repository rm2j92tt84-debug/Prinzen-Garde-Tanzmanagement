import Link from "next/link";
import { and, asc, count, eq, gte } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/days";
import { Card, CardHeader, DayStatusBadge, DemoBadge, EmptyState, LinkButton, PageHeader } from "@/components/ui";

export default async function AdminDashboard() {
  await requireAdmin();
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = await db
    .select({
      id: schema.paradeDays.id,
      date: schema.paradeDays.date,
      title: schema.paradeDays.title,
      status: schema.paradeDays.status,
      isDemo: schema.paradeDays.isDemo,
      parades: count(schema.parades.id),
    })
    .from(schema.paradeDays)
    .leftJoin(schema.parades, eq(schema.parades.dayId, schema.paradeDays.id))
    .where(gte(schema.paradeDays.date, today))
    .groupBy(schema.paradeDays.id)
    .orderBy(asc(schema.paradeDays.date))
    .limit(5);
  const [{ n: activeDancers }] = await db.select({ n: count() }).from(schema.dancers).where(eq(schema.dancers.active, true));
  const [{ n: openDays }] = await db
    .select({ n: count() })
    .from(schema.paradeDays)
    .where(and(gte(schema.paradeDays.date, today), eq(schema.paradeDays.status, "draft")));
  const [{ n: changedDays }] = await db.select({ n: count() }).from(schema.paradeDays).where(eq(schema.paradeDays.status, "changed"));
  const [{ n: demo }] = await db.select({ n: count() }).from(schema.dancers).where(eq(schema.dancers.isDemo, true));

  const stats = [
    { label: "Aktive Tänzer", value: activeDancers, href: "/admin/taenzer" },
    { label: "Kommende Tage im Entwurf", value: openDays, href: "/admin/tage" },
    { label: "Geändert, nicht veröffentlicht", value: changedDays, href: "/admin/tage" },
  ];

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={<>Überblick über die kommenden Aufzugstage {demo > 0 && <DemoBadge />}</>}
        actions={<LinkButton href="/admin/neu" variant="gold">+ Neuer Aufzugstag</LinkButton>}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {stats.map((s) => (
          <Link key={s.label} href={s.href}>
            <Card className="p-5 transition-shadow hover:shadow-md">
              <div className="font-display text-3xl font-bold text-garde-700">{s.value}</div>
              <div className="text-sm text-muted">{s.label}</div>
            </Card>
          </Link>
        ))}
      </div>
      <Card>
        <CardHeader title="Nächste Aufzugstage" right={<Link href="/admin/tage" className="text-sm text-garde-700 hover:underline">Alle anzeigen</Link>} />
        {upcoming.length === 0 ? (
          <EmptyState>Keine kommenden Aufzugstage.</EmptyState>
        ) : (
          <ul className="divide-y divide-beige-200">
            {upcoming.map((d) => (
              <li key={d.id}>
                <Link href={`/admin/tage/${d.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-beige-50 sm:px-5">
                  <div>
                    <div className="font-medium">{formatDate(d.date)}</div>
                    <div className="text-sm text-muted">
                      {d.title ?? "Aufzugstag"} · {d.parades} Aufzug/Aufzüge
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
        )}
      </Card>
    </>
  );
}
