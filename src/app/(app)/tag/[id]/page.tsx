import { notFound } from "next/navigation";
import { inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireDancer } from "@/lib/dancer-guard";
import { danceNames, publishedDays } from "@/lib/published";
import { formatDate } from "@/lib/days";
import { Card, CardHeader, EmptyState, PageHeader, cn } from "@/components/ui";

/** Vollständige veröffentlichte Einteilung eines Tages – alle Aufzüge, alle Tänze. */
export default async function DayView({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireDancer();
  const { id } = await params;
  const entry = (await publishedDays()).find((d) => d.day.id === id);
  if (!entry) notFound();
  const names = await danceNames();
  const snap = entry.snapshot;
  const ids = [...new Set(snap?.parades.flatMap((p) => p.assignments.map((a) => a.dancerId)) ?? [])];
  const people = ids.length ? await db.select().from(schema.dancers).where(inArray(schema.dancers.id, ids)) : [];
  const nameOf = (id: string) => {
    const d = people.find((p) => p.id === id);
    return d ? `${d.firstName} ${d.lastName}` : "—";
  };
  return (
    <>
      <PageHeader back={{ href: "/start", label: "Startseite" }} title={formatDate(entry.day.date)} subtitle={entry.day.title ?? undefined} />
      {!snap ? (
        <Card><EmptyState>Die Einteilung für diesen Tag ist noch nicht veröffentlicht.</EmptyState></Card>
      ) : (
        <div className="space-y-6">
          {snap.parades.map((p, i) => (
            <Card key={p.id} id={p.id}>
              <CardHeader title={`Aufzug ${i + 1} – ${p.startTime} Uhr`} sub={`${p.name}${p.location ? ` · ${p.location}` : ""}`} />
              <div className="grid gap-px bg-beige-200 sm:grid-cols-2 lg:grid-cols-3">
                {[...names].map(([danceId, danceName]) => {
                  const members = p.assignments.filter((a) => a.danceId === danceId);
                  return (
                    <div key={danceId} className="bg-white px-4 py-3">
                      <div className="mb-1 text-xs font-semibold tracking-wide text-gold-600 uppercase">{danceName}</div>
                      {members.length ? (
                        <ul className="space-y-0.5 text-sm">
                          {members.map((m) => (
                            <li key={m.dancerId} className={cn(m.dancerId === u.dancerId && "font-bold text-garde-700")}>
                              {nameOf(m.dancerId)} {m.dancerId === u.dancerId && "← du"}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-sm text-muted">–</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
          <p className="text-xs text-muted">Stand: Version {entry.publication!.version} vom {entry.publication!.createdAt.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</p>
        </div>
      )}
    </>
  );
}
