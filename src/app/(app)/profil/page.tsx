import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireDancer } from "@/lib/dancer-guard";
import { myDancer, danceNames } from "@/lib/published";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Badge, Card, CardHeader, Field, inputClass, PageHeader } from "@/components/ui";
import { changePassword } from "../dancer-actions";

export default async function Profile({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  const u = await requireDancer();
  const [me, names, elig] = await Promise.all([
    myDancer(u.dancerId),
    danceNames(),
    db.select().from(schema.dancerDances).where(eq(schema.dancerDances.dancerId, u.dancerId)),
  ]);
  return (
    <>
      <PageHeader title="Profil" />
      <Flash sp={await searchParams} />
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader title={`${me.firstName} ${me.lastName}`} sub={me.role ?? undefined} />
          <div className="space-y-3 p-5 text-sm">
            <div>
              <div className="text-muted">E-Mail</div>
              <div>{u.email}</div>
            </div>
            <div>
              <div className="mb-1 text-muted">Tanzberechtigungen</div>
              <div className="flex flex-wrap gap-1">
                {elig.map((e) => <Badge key={e.danceId} tone="red">{names.get(e.danceId)}</Badge>)}
              </div>
            </div>
            <p className="text-xs text-muted">Änderungen an deinen Daten oder Berechtigungen nimmt ein Admin vor.</p>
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
    </>
  );
}
