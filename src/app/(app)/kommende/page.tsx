import Link from "next/link";
import { asc, eq, gte } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireDancer } from "@/lib/dancer-guard";
import { myPlan, publishedDays, todayIso } from "@/lib/published";
import { formatDate } from "@/lib/days";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";

export default async function UpcomingDays() {
  const u = await requireDancer();
  const all = (await publishedDays()).filter((d) => d.day.date >= todayIso());
  const parades = await db
    .select({ dayId: schema.parades.dayId, startTime: schema.parades.startTime, name: schema.parades.name, location: schema.parades.location })
    .from(schema.parades)
    .innerJoin(schema.paradeDays, eq(schema.paradeDays.id, schema.parades.dayId))
    .where(gte(schema.paradeDays.date, todayIso()))
    .orderBy(asc(schema.parades.startTime));
  return (
    <>
      <PageHeader title="Kommende Aufzugstage" subtitle="Alle geplanten Termine – auch solche, deren Einteilung noch folgt." />
      {all.length === 0 && <Card><EmptyState>Keine kommenden Termine.</EmptyState></Card>}
      <div className="space-y-4">
        {all.map(({ day, snapshot }) => {
          const plan = snapshot ? myPlan(snapshot, u.dancerId) : null;
          const list = plan ?? parades.filter((p) => p.dayId === day.id).map((p, i) => ({ ...p, index: i + 1, mine: [] as number[] }));
          return (
            <Card key={day.id}>
              <Link href={`/tag/${day.id}`} className="flex flex-wrap items-center justify-between gap-2 border-b border-beige-200 px-5 py-3 hover:bg-beige-50">
                <div>
                  <div className="font-display text-lg font-semibold text-garde-800">{formatDate(day.date)}</div>
                  <div className="text-sm text-muted">{day.title}</div>
                </div>
                {plan ? <Badge tone="green">Einteilung veröffentlicht</Badge> : <Badge>Einteilung folgt</Badge>}
              </Link>
              <ul className="px-5 py-2 text-sm">
                {list.map((p) => (
                  <li key={`${p.index}`} className="flex gap-3 py-1">
                    <span className="w-12 font-mono font-semibold">{p.startTime}</span>
                    <span>{p.name}{p.location ? ` · ${p.location}` : ""}</span>
                    {plan && <span className="ml-auto text-garde-700">{p.mine.length ? `${p.mine.length}×` : "–"}</span>}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
    </>
  );
}
