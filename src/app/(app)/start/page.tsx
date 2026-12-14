import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireDancer } from "@/lib/dancer-guard";
import { danceNames, myDancer, myPlan, publishedDays, todayIso } from "@/lib/published";
import { formatDate } from "@/lib/days";
import { DayPlan } from "@/components/day-plan";
import { Card, CardHeader, EmptyState, PageHeader, cn } from "@/components/ui";
import { markAllRead } from "../dancer-actions";

export default async function DancerHome() {
  const u = await requireDancer();
  const [me, names, all, notes] = await Promise.all([
    myDancer(u.dancerId),
    danceNames(),
    publishedDays(),
    db.select().from(schema.notifications).where(eq(schema.notifications.dancerId, u.dancerId)).orderBy(desc(schema.notifications.createdAt)).limit(10),
  ]);
  const upcoming = all.filter((d) => d.day.date >= todayIso());
  const next = upcoming.find((d) => d.snapshot);
  const later = upcoming.filter((d) => d !== next).slice(0, 4);
  const unread = notes.filter((n) => !n.readAt).length;

  return (
    <>
      <PageHeader title={`Hallo ${me?.firstName ?? ""}!`} subtitle="Deine nächste Einteilung auf einen Blick." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <h2 className="text-sm font-semibold tracking-wide text-gold-600 uppercase">Nächster Aufzugstag</h2>
          {next?.snapshot ? (
            <DayPlan
              dayId={next.day.id}
              date={next.snapshot.date}
              title={next.snapshot.title}
              parades={myPlan(next.snapshot, u.dancerId)}
              names={names}
              highlight
              changed={(next.publication?.version ?? 1) > 1}
            />
          ) : (
            <Card>
              <EmptyState>Aktuell ist keine kommende Einteilung veröffentlicht.</EmptyState>
            </Card>
          )}
          {later.length > 0 && (
            <Card>
              <CardHeader title="Weitere kommende Aufzugstage" right={<Link href="/kommende" className="text-sm text-garde-700 hover:underline">Alle</Link>} />
              <ul className="divide-y divide-beige-200">
                {later.map(({ day, snapshot }) => {
                  const mine = snapshot ? myPlan(snapshot, u.dancerId).reduce((s, p) => s + p.mine.length, 0) : null;
                  return (
                    <li key={day.id}>
                      <Link href={`/tag/${day.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-beige-50">
                        <div>
                          <div className="font-medium">{formatDate(day.date)}</div>
                          <div className="text-sm text-muted">{day.title}</div>
                        </div>
                        <span className="text-sm text-muted">{mine === null ? "Einteilung folgt" : mine ? `${mine} Tänze` : "nicht eingeteilt"}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
        <Card id="nachrichten" className="h-fit">
          <CardHeader
            title="Benachrichtigungen"
            right={
              unread > 0 && (
                <form action={markAllRead}>
                  <button className="text-xs text-garde-700 hover:underline">Alle gelesen</button>
                </form>
              )
            }
          />
          {notes.length === 0 ? (
            <EmptyState>Keine Benachrichtigungen.</EmptyState>
          ) : (
            <ul className="divide-y divide-beige-200">
              {notes.map((n) => (
                <li key={n.id} className={cn("px-5 py-3 text-sm", !n.readAt && "bg-gold-300/15")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-garde-800">{n.title}</span>
                    {!n.readAt && <span className="h-2 w-2 rounded-full bg-gold-500" />}
                  </div>
                  <p className="mt-1 whitespace-pre-line text-ink/80">{n.body}</p>
                  <div className="mt-1 text-xs text-muted">{n.createdAt.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
