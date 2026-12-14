import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate, loadDay } from "@/lib/days";
import { PageHeader } from "@/components/ui";
import { AttendanceEditor } from "./editor";
import { matchAttendanceText, saveAttendance } from "../../../actions";

export default async function AttendancePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const loaded = await loadDay(id);
  if (!loaded) notFound();
  const dancers = await db
    .select({ id: schema.dancers.id, firstName: schema.dancers.firstName, lastName: schema.dancers.lastName, role: schema.dancers.role })
    .from(schema.dancers)
    .where(eq(schema.dancers.active, true))
    .orderBy(asc(schema.dancers.lastName), asc(schema.dancers.firstName));
  return (
    <>
      <PageHeader
        back={{ href: `/admin/tage/${id}`, label: "Zurück zum Aufzugstag" }}
        title="Anwesenheitsliste"
        subtitle={`${formatDate(loaded.day.date)} – Abweichungen für einzelne Aufzüge kannst du im jeweiligen Aufzug festlegen.`}
      />
      <AttendanceEditor dancers={dancers} initial={[...loaded.attendance]} save={saveAttendance.bind(null, id)} match={matchAttendanceText} />
    </>
  );
}
