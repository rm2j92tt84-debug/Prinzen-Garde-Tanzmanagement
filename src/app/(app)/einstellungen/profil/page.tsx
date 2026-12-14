import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { getDances } from "@/lib/days";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { PushToggle } from "@/components/push";
import { Badge, Card, CardHeader, Field, inputClass, PageHeader } from "@/components/ui";
import { changePassword } from "@/app/(app)/actions";

export default async function Profile({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  const u = await requireUser();
  const [me] = u.dancerId ? await db.select().from(schema.dancers).where(eq(schema.dancers.id, u.dancerId)) : [];
  const elig = u.dancerId ? await db.select().from(schema.dancerDances).where(eq(schema.dancerDances.dancerId, u.dancerId)) : [];
  const dances = await getDances();
  return (
    <>
      <PageHeader back={{ href: "/einstellungen", label: "Einstellungen" }} title="Meine Daten" />
      <Flash sp={await searchParams} />
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader title={me ? `${me.firstName} ${me.lastName}` : "Admin-Konto"} sub={me?.role ?? u.email} />
          <div className="space-y-4 p-5 text-sm">
            {me ? (
              <div>
                <div className="mb-2 text-muted">Ich tanze:</div>
                <ul className="space-y-1">
                  {dances.map((d) => {
                    const yes = elig.some((e) => e.danceId === d.id);
                    return (
                      <li key={d.id} className="flex items-center justify-between rounded-md border border-beige-200 px-3 py-2">
                        {d.name} {yes ? <Badge tone="green">ja</Badge> : <Badge>nein</Badge>}
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-xs text-muted">Änderungen nimmt ein Admin vor.</p>
              </div>
            ) : (
              <p className="text-muted">Dieses Konto ist keinem Tänzer zugeordnet.</p>
            )}
            <div>
              <div className="text-muted">E-Mail</div>
              <div>{u.email}</div>
            </div>
          </div>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Benachrichtigungen" sub="Push-Nachricht bei neuer oder geänderter Einteilung" />
            <div className="p-5">
              <PushToggle />
            </div>
          </Card>
          <Card>
            <CardHeader title="Passwort ändern" />
            <form action={changePassword} className="space-y-3 p-5">
              <Field label="Aktuelles Passwort">
                <input type="password" name="current" required className={inputClass} />
              </Field>
              <Field label="Neues Passwort (mind. 8 Zeichen)">
                <input type="password" name="next" minLength={8} required className={inputClass} />
              </Field>
              <ConfirmButton variant="secondary">Ändern</ConfirmButton>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
