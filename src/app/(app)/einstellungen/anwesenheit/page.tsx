import { db, byName } from "@/db";
import { KORPS } from "@/lib/formations";
import { requireAdmin } from "@/lib/auth";
import { formatDate, loadDay } from "@/lib/days";
import { Flash } from "@/components/flash";
import { DaySwitcher } from "@/components/day-switcher";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { AttendanceEditor } from "./editor";
import { confirmAttendanceAndAssign, matchAttendanceText } from "@/app/(app)/actions";

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ tag?: string; msg?: string; tone?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const days = (await db.find("paradeDays", {})).sort((a, b) => a.date.localeCompare(b.date));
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
  const dancers = (
    await db
      .find("dancers", { active: true })
  )
    .sort(byName)
    .map((d) => ({ id: d.id, firstName: d.firstName, lastName: d.lastName, korps: d.korps })).map((d) => ({ ...d, role: d.korps && d.korps in KORPS ? KORPS[d.korps as keyof typeof KORPS] : "Ohne Korps" }));
  const reports = await db.find("absenceReports", { dayId: day.id, handledAt: null });
  const reportDancers = new Map((await db.getMany("dancers", reports.map((r) => r.dancerId))).map((d) => [d.id, d]));
  const absent = reports
    .filter((r) => reportDancers.has(r.dancerId))
    .map((r) => ({ firstName: reportDancers.get(r.dancerId)!.firstName, lastName: reportDancers.get(r.dancerId)!.lastName, note: r.note }));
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
      {absent.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm">
          <strong>Abgemeldet für diesen Tag:</strong>{" "}
          {absent.map((a) => `${a.firstName} ${a.lastName}${a.note ? ` („${a.note}“)` : ""}`).join(", ")}
          <div className="text-muted">Bitte nicht als anwesend markieren, falls sie in der Liste auftauchen.</div>
        </div>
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
