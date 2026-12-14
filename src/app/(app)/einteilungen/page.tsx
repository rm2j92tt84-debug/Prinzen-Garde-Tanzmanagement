import { requireDancer } from "@/lib/dancer-guard";
import { danceNames, myPlan, publishedDays, todayIso } from "@/lib/published";
import { DayPlan } from "@/components/day-plan";
import { Card, EmptyState, PageHeader } from "@/components/ui";

export default async function MyAssignments() {
  const u = await requireDancer();
  const [names, all] = await Promise.all([danceNames(), publishedDays()]);
  const days = all.filter((d) => d.snapshot && d.day.date >= todayIso());
  return (
    <>
      <PageHeader title="Meine Einteilungen" subtitle="Alle veröffentlichten kommenden Aufzugstage." />
      {days.length === 0 ? (
        <Card><EmptyState>Noch keine Einteilungen veröffentlicht.</EmptyState></Card>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {days.map(({ day, snapshot, publication }) => (
            <DayPlan key={day.id} dayId={day.id} date={snapshot!.date} title={snapshot!.title} parades={myPlan(snapshot!, u.dancerId)} names={names} changed={(publication?.version ?? 1) > 1} />
          ))}
        </div>
      )}
    </>
  );
}
