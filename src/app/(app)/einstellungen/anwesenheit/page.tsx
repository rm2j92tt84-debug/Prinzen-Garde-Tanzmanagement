import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate, loadDay } from "@/lib/days";
import { Flash } from "@/components/flash";
import { DaySwitcher } from "@/components/day-switcher";
import { Card, EmptyState, LinkButton, Notice, PageHeader } from "@/components/ui";
import { AttendanceEditor } from "./editor";
import { confirmAttendanceAndAssign, matchAttendanceText } from "@/app/(app)/actions";

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ tag?: string; msg?: string; tone?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const days = await db.select().from(schema.paradeDays).orderBy(asc(schema.paradeDays.date));
  const today = new Date().toISOString().slice(0, 10);
  const day = days.find((d) => d.id === sp.tag) ?? days.find((d) => d.date >= today) ?? days.at(-1);
  const header = (
    <PageHeader
      back={{ href: "/einstellungen", label: "Einstellungen" }}
      title="Anwesenheit eintragen"
      subtitle="Wer ist dabei? Nach dem Bestätigen wird die Einteilung automatisch erstellt und per Push an alle verschickt."
    />
  );
  if (!day)
    return (
      <>
        {header}
        <Card>
          <EmptyState>
            Zuerst einen Aufzugstag anlegen.
            <div className="mt-3"><LinkButton href="/einstellungen/tage">Aufzugstage</LinkButton></div>
          </EmptyState>
        </Card>
      </>
    );
  const loaded = (await loadDay(day.id))!;
  const dancers = await db
    .select({ id: schema.dancers.id, firstName: schema.dancers.firstName, lastName: schema.dancers.lastName, role: schema.dancers.role })
    .from(schema.dancers)
    .where(eq(schema.dancers.active, true))
    .orderBy(asc(schema.dancers.lastName), asc(schema.dancers.firstName));
  const hasExisting = loaded.parades.some((p) => p.assignments.length > 0);

  return (
    <>
      {header}
      <Flash sp={sp} />
      <div className="mb-4">
        <DaySwitcher
          basePath="/einstellungen/anwesenheit"
          days={days.map((d) => ({ id: d.id, label: `${formatDate(d.date, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}${d.title ? ` · ${d.title}` : ""}` }))}
          current={day.id}
        />
      </div>
      {loaded.parades.length === 0 ? (
        <Notice tone="warn">
          Für diesen Tag sind noch keine Aufzüge angelegt. <a className="underline" href={`/einstellungen/tage/${day.id}`}>Jetzt anlegen</a>
        </Notice>
      ) : (
        <p className="mb-4 text-sm text-muted">
          {loaded.parades.length} Aufzüge: {loaded.parades.map((p) => `${p.startTime} ${p.name}`).join(" · ")}
        </p>
      )}
      <AttendanceEditor
        key={day.id}
        dancers={dancers}
        initial={[...loaded.attendance]}
        save={confirmAttendanceAndAssign.bind(null, day.id)}
        match={matchAttendanceText}
        hasExisting={hasExisting}
      />
    </>
  );
}
