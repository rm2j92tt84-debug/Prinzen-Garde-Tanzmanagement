import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { destroySession, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { PRIVACY_VERSION } from "@/lib/legal";
import { AuthShell } from "@/components/auth-shell";
import { PrivacySummary } from "@/components/privacy-text";
import { Button, Notice } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Einwilligungs-Sheet: erscheint beim ersten Anmelden und nach jeder wesentlichen Änderung der Hinweise. */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ fehler?: string }> }) {
  const u = await requireUser();
  if (u.privacyVersion >= PRIVACY_VERSION) redirect("/einteilung");
  const sp = await searchParams;

  async function accept(f: FormData) {
    "use server";
    const me = await requireUser();
    if (f.get("ok") === null) redirect("/zustimmung?fehler=1");
    await db.update(schema.users).set({ privacyVersion: PRIVACY_VERSION, privacyAcceptedAt: new Date() }).where(eq(schema.users.id, me.id));
    await audit(me.id, "datenschutz_zugestimmt", "user", me.id, { fassung: PRIVACY_VERSION });
    redirect("/einteilung");
  }
  async function decline() {
    "use server";
    await destroySession();
    redirect("/login?abgelehnt=1");
  }

  return (
    <AuthShell title="Datenschutz" subtitle="Bevor es losgeht">
      <div className="space-y-4 p-6">
        <p className="text-sm">Bitte lies die wichtigsten Punkte, wie die App mit deinen Daten umgeht:</p>
        <PrivacySummary />
        <p className="text-sm">
          Ausführlich: <Link href="/datenschutz" target="_blank" className="font-semibold text-garde-700 underline">Datenschutzhinweise lesen</Link>
        </p>
        {sp.fehler && <Notice tone="error">Bitte setze den Haken, um fortzufahren.</Notice>}
        <form action={accept} className="space-y-4">
          <label className="flex items-start gap-2 rounded-lg border border-beige-300 bg-beige-50 p-3 text-sm">
            <input type="checkbox" name="ok" required className="mt-1 h-4 w-4 accent-garde-700" />
            <span>
              Ich habe die Datenschutzhinweise gelesen und willige ein, dass die Prinzen-Garde Köln meine Daten wie beschrieben in dieser App verarbeitet. Ich
              kann die Einwilligung jederzeit unter Einstellungen → Datenschutz widerrufen.
            </span>
          </label>
          <Button className="w-full" size="lg">Zustimmen und weiter</Button>
        </form>
        <form action={decline}>
          <button className="w-full text-center text-xs text-muted underline">Nicht zustimmen und abmelden</button>
        </form>
      </div>
    </AuthShell>
  );
}
