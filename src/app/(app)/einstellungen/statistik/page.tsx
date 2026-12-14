import Link from "next/link";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { getDances } from "@/lib/days";
import { Card, CardHeader, PageHeader, cn } from "@/components/ui";

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ session?: string }> }) {
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  const sp = await searchParams;
  const seasons = await db.select().from(schema.seasons).orderBy(asc(schema.seasons.startsOn));
  const season = seasons.find((s) => s.id === sp.session) ?? seasons.find((s) => s.isActive) ?? seasons.at(-1);
  if (!season) return <PageHeader back={{ href: "/einstellungen", label: "Einstellungen" }} title="Tanzstatistik" subtitle="Noch keine Daten." />;
  const dances = await getDances();

  // Gezählt werden nur veröffentlichte Tage (Entwürfe verfälschen sonst die Statistik).
  const counted = and(eq(schema.paradeDays.seasonId, season.id), ne(schema.paradeDays.status, "draft"));
  const [perDance, daysPresent, paradesPresent, dancers, [{ days }]] = await Promise.all([
    db
      .select({ dancerId: schema.assignments.dancerId, danceId: schema.assignments.danceId, n: sql<number>`count(*)::int` })
      .from(schema.assignments)
      .innerJoin(schema.parades, eq(schema.parades.id, schema.assignments.paradeId))
      .innerJoin(schema.paradeDays, eq(schema.paradeDays.id, schema.parades.dayId))
      .where(counted)
      .groupBy(schema.assignments.dancerId, schema.assignments.danceId),
    db
      .select({ dancerId: schema.dayAttendance.dancerId, n: sql<number>`count(*)::int` })
      .from(schema.dayAttendance)
      .innerJoin(schema.paradeDays, eq(schema.paradeDays.id, schema.dayAttendance.dayId))
      .where(counted)
      .groupBy(schema.dayAttendance.dancerId),
    // Aufzüge, bei denen jemand anwesend war (Tagesanwesenheit minus Abmeldungen je Aufzug)
    db.execute<{ dancer_id: string; n: number }>(sql`
      select da.dancer_id, count(*)::int as n
      from day_attendance da
      join parade_days d on d.id = da.day_id
      join parades p on p.day_id = d.id
      where d.season_id = ${season.id} and d.status <> 'draft'
        and not exists (select 1 from parade_absences pa where pa.parade_id = p.id and pa.dancer_id = da.dancer_id)
      group by da.dancer_id`),
    db.select().from(schema.dancers).orderBy(asc(schema.dancers.lastName)),
    db.select({ days: sql<number>`count(*)::int` }).from(schema.paradeDays).where(counted),
  ]);

  const rows = dancers
    .map((d) => {
      const by = Object.fromEntries(dances.map((x) => [x.id, perDance.find((p) => p.dancerId === d.id && p.danceId === x.id)?.n ?? 0]));
      const total = Object.values(by).reduce((s, n) => s + n, 0);
      const present = paradesPresent.rows.find((p) => p.dancer_id === d.id)?.n ?? 0;
      return {
        d,
        by,
        total,
        days: daysPresent.find((p) => p.dancerId === d.id)?.n ?? 0,
        present,
        rate: present ? total / present : 0,
      };
    })
    .filter((r) => r.days > 0 || r.total > 0)
    .sort((a, b) => b.rate - a.rate);

  const rates = rows.filter((r) => r.present > 0).map((r) => r.rate);
  const avg = rates.reduce((s, x) => s + x, 0) / Math.max(1, rates.length);
  const sd = Math.sqrt(rates.reduce((s, x) => s + (x - avg) ** 2, 0) / Math.max(1, rates.length));
  const maxRate = Math.max(0.01, ...rates);

  return (
    <>
      <PageHeader
        back={{ href: "/einstellungen", label: "Einstellungen" }}
        title="Tanzstatistik"
        subtitle={`${season.name} · ${days} veröffentlichte Aufzugstage`}
        actions={
          seasons.length > 1 && (
            <div className="flex gap-1">
              {seasons.map((s) => (
                <Link key={s.id} href={`?session=${s.id}`} className={cn("rounded-lg px-3 py-1.5 text-sm", s.id === season.id ? "bg-garde-700 text-white" : "bg-white")}>
                  {s.name}
                </Link>
              ))}
            </div>
          )
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <div className="font-display text-3xl font-bold text-garde-700">{rows.reduce((s, r) => s + r.total, 0)}</div>
          <div className="text-sm text-muted">Einsätze insgesamt</div>
        </Card>
        <Card className="p-5">
          <div className="font-display text-3xl font-bold text-garde-700">{avg.toFixed(2)}</div>
          <div className="text-sm text-muted">Ø Tänze pro anwesendem Aufzugstag</div>
        </Card>
        <Card className="p-5">
          <div className="font-display text-3xl font-bold text-garde-700">{avg ? `${Math.round((sd / avg) * 100)} %` : "–"}</div>
          <div className="text-sm text-muted">Streuung (je kleiner, desto gerechter)</div>
        </Card>
      </div>
      <Card className="overflow-hidden">
        <CardHeader title="Einsätze je Tänzer" sub="Quote = Tänze je Aufzugstag, an dem die Person anwesend war. Sortiert von häufig nach selten." />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="bg-beige-100 text-left">
                <th className="px-4 py-2">Tänzer</th>
                {dances.map((d) => (
                  <th key={d.id} className="px-2 py-2 text-center text-xs">{d.name.replace("Tanz der ", "")}</th>
                ))}
                <th className="px-2 py-2 text-center">Gesamt</th>
                <th className="px-2 py-2 text-center">Tage</th>
                <th className="px-4 py-2">Quote</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.d.id} className={cn("border-t border-beige-200", r.d.id === user.dancerId && "bg-gold-300/25 font-semibold")}>
                  <td className="px-4 py-1.5">
                    {isAdmin ? (
                      <Link href={`/einstellungen/taenzer/${r.d.id}`} className="hover:underline">{r.d.firstName} {r.d.lastName}</Link>
                    ) : (
                      `${r.d.firstName} ${r.d.lastName}`
                    )}
                  </td>
                  {dances.map((d) => (
                    <td key={d.id} className={cn("px-2 py-1.5 text-center", !r.by[d.id] && "text-beige-300")}>{r.by[d.id]}</td>
                  ))}
                  <td className="px-2 py-1.5 text-center font-semibold">{r.total}</td>
                  <td className="px-2 py-1.5 text-center">{r.days}</td>
                  <td className="px-4 py-1.5">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-28 overflow-hidden rounded-full bg-beige-100">
                        <div className={cn("h-full rounded-full", r.rate > avg + sd ? "bg-garde-600" : r.rate < avg - sd ? "bg-gold-400" : "bg-garde-800/60")} style={{ width: `${(r.rate / maxRate) * 100}%` }} />
                      </div>
                      <span className="w-10 text-right tabular-nums">{r.rate.toFixed(2)}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-beige-200 px-4 py-2 text-xs text-muted">Rot: deutlich häufiger als der Durchschnitt · Gold: deutlich seltener. Diese Quote fließt in jede neue Auslosung ein.</p>
      </Card>
    </>
  );
}
