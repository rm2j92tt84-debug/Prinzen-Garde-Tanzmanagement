import { requireAdmin } from "@/lib/auth";
import { Flash } from "@/components/flash";
import { Button, Card, Field, inputClass, PageHeader } from "@/components/ui";
import { createDay } from "../actions";

export default async function NewDayPage({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  await requireAdmin();
  return (
    <>
      <PageHeader title="Neue Einteilung" subtitle="Schritt 1 von 3: Aufzugstag mit seinen Aufzügen anlegen. Danach folgen Anwesenheit und automatische Einteilung." />
      <Flash sp={await searchParams} />
      <Card className="max-w-2xl">
        <form action={createDay} className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Datum">
              <input type="date" name="date" required className={inputClass} />
            </Field>
            <Field label="Bezeichnung (optional)">
              <input name="title" placeholder="z. B. Samstag – Sitzungen" className={inputClass} />
            </Field>
          </div>
          <Field label="Aufzüge (optional, eine Zeile pro Aufzug)" hint="Format: Uhrzeit Name @ Ort – z. B. „11:00 Frühschoppen @ Brauhaus Sion“. Aufzüge können auch später ergänzt werden.">
            <textarea name="parades" rows={5} className={inputClass} placeholder={"11:00 Veranstaltung A @ Ort A\n14:30 Veranstaltung B @ Ort B\n18:00 Veranstaltung C @ Ort C"} />
          </Field>
          <Button>Aufzugstag anlegen</Button>
        </form>
      </Card>
    </>
  );
}
