import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { PrivacyText } from "@/components/privacy-text";
import { Card, CardHeader, Field, LinkButton, PageHeader, inputClass } from "@/components/ui";
import { deleteMyAccount, withdrawConsent } from "@/app/(app)/actions";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";

export default async function PrivacySettings({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  const u = await requireUser();
  const { legal } = await getSettings();
  const [row] = await db.select({ at: schema.users.privacyAcceptedAt }).from(schema.users).where(eq(schema.users.id, u.id));
  return (
    <>
      <PageHeader back={{ href: "/einstellungen", label: "Einstellungen" }} title="Datenschutz" />
      <Flash sp={await searchParams} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Datenschutzhinweise" sub={row?.at ? `Du hast am ${row.at.toLocaleDateString("de-DE")} zugestimmt.` : undefined} />
          <div className="p-5">
            <PrivacyText legal={legal} />
          </div>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Meine Daten herunterladen" sub="Auskunft & Datenübertragbarkeit (Art. 15, 20 DSGVO)" />
            <div className="p-5 text-sm">
              <p className="mb-3 text-muted">Alle zu deinem Konto gespeicherten Daten als Datei (JSON).</p>
              <LinkButton href="/einstellungen/datenschutz/export" variant="secondary" prefetch={false}>Herunterladen</LinkButton>
            </div>
          </Card>
          <Card>
            <CardHeader title="Einwilligung widerrufen" />
            <form action={withdrawConsent} className="space-y-3 p-5 text-sm">
              <p className="text-muted">Push-Nachrichten werden abgeschaltet und du wirst abgemeldet. Beim nächsten Anmelden wirst du erneut gefragt.</p>
              <ConfirmButton variant="secondary" size="sm" confirm="Einwilligung widerrufen und abmelden?">Widerrufen</ConfirmButton>
            </form>
          </Card>
          <Card>
            <CardHeader title="Konto löschen" />
            <form action={deleteMyAccount} className="space-y-3 p-5 text-sm">
              <p className="text-muted">
                Löscht deinen Zugang (Handynummer, Passwort, Geräte für Push). Deine Einteilungen als Mitglied verwaltet weiterhin der Verein; für deren Löschung wende
                dich an {legal.email || "einen Admin"}.
              </p>
              <Field label="Zur Bestätigung LÖSCHEN eintippen">
                <input name="confirm" autoComplete="off" className={inputClass} />
              </Field>
              <ConfirmButton variant="danger" size="sm" confirm="Konto endgültig löschen?">Konto löschen</ConfirmButton>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
