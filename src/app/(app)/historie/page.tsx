import Link from "next/link";
import { requireDancer } from "@/lib/dancer-guard";
import { danceNames, myPlan, publishedDays, todayIso } from "@/lib/published";
import { formatDate } from "@/lib/days";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";

export default async function History() {
  const u = await requireDancer();
  const [names, all] = await Promise.all([danceNames(), publishedDays()]);
  const past = all.filter((d) => d.snapshot && d.day.date < todayIso()).reverse();
  const entries = past.flatMap(({ day, snapshot }) =>
    myPlan(snapshot!, u.dancerId).flatMap((p) => p.mine.map((d) => ({ day, parade: p, dance: d }))),
  );
  const perDance = [...names].map(([id, name]) => ({ name, n: entries.filter((e) => e.dance === id).length }));
  return (
    <>
      <PageHeader title="Einteilungshistorie" subtitle={`${entries.length} Einsätze an ${past.length} vergangenen Aufzugstagen`} />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {perDance.map((d) => (
          <Card key={d.name} className="p-4 text-center">
            <div className="font-display text-2xl font-bold text-garde-700">{d.n}</div>
            <div className="text-xs text-muted">{d.name}</div>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader title="Vergangene Einsätze" />
        {past.length === 0 ? (
          <EmptyState>Noch keine vergangenen Einsätze.</EmptyState>
        ) : (
          <ul className="divide-y divide-beige-200">
            {past.map(({ day, snapshot }) => {
              const plan = myPlan(snapshot!, u.dancerId);
              return (
                <li key={day.id} className="px-5 py-3">
                  <Link href={`/tag/${day.id}`} className="font-medium text-garde-800 hover:underline">{formatDate(day.date)}</Link>
                  <ul className="mt-1 space-y-1 text-sm">
                    {plan.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-2">
                        <span className="w-12 font-mono text-muted">{p.startTime}</span>
                        <span className="text-muted">{p.name}:</span>
                        {p.mine.length ? p.mine.map((d) => <Badge key={d} tone="red">{names.get(d)}</Badge>) : <span className="text-muted">–</span>}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
