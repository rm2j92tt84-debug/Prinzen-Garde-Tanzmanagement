import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { getDances } from "@/lib/days";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { PushToggle } from "@/components/push";
import { Badge, Card, CardHeader, Field, inputClass, PageHeader } from "@/components/ui";
import { changePassword, linkMyDancer, saveMyPhone, saveMyTiefschritt } from "@/app/(app)/actions";
import { formatPhone } from "@/lib/phone";
import { ROLE_LABEL } from "@/lib/auth";
import { GROUPS, KORPS, effectiveGroup } from "@/lib/formations";

export default async function Profile({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  const u = await requireUser();
  const [me] = u.dancerId ? await db.select().from(schema.dancers).where(eq(schema.dancers.id, u.dancerId)) : [];
  const elig = u.dancerId ? await db.select().from(schema.dancerDances).where(eq(schema.dancerDances.dancerId, u.dancerId)) : [];
  const dances = await getDances();
  const allDancers =
    u.role === "admin"
      ? await db.select({ id: schema.dancers.id, firstName: schema.dancers.firstName, lastName: schema.dancers.lastName }).from(schema.dancers).orderBy(asc(schema.dancers.lastName), asc(schema.dancers.firstName))
      : [];
  return (
    <>
      <PageHeader back={{ href: "/einstellungen", label: "Einstellungen" }} title="Meine Daten" />
      <Flash sp={await searchParams} />
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader
            title={me ? `${me.firstName} ${me.lastName}` : u.name ?? `${ROLE_LABEL[u.role]}-Konto`}
            sub={[me ? (me.korps && me.korps in KORPS ? KORPS[me.korps as keyof typeof KORPS] : "Kein Korps zugeordnet") : null, u.role !== "dancer" ? ROLE_LABEL[u.role] : null].filter(Boolean).join(" · ")}
          />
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
                {me.dancesAs && (
                  <p className="mt-2 text-xs">Tanzt als: {effectiveGroup(me.korps, me.dancesAs) ? GROUPS[effectiveGroup(me.korps, me.dancesAs)!] : "tanzt nicht"}</p>
                )}
                {me.erfahren && <p className="mt-2 text-xs">★ Tanzerfahren – du kannst Führungspositionen tanzen.</p>}
                <p className="mt-2 text-xs text-muted">Änderungen nimmt ein Admin vor.</p>
                <form action={saveMyTiefschritt} className="mt-4 space-y-2 rounded-lg border border-beige-200 p-3">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" name="tiefschritt" defaultChecked={me.tiefschritt} className="mt-0.5 accent-garde-700" />
                    <span>
                      <span className="font-medium">Ich kann Tiefschritte</span>
                      <span className="block text-xs text-muted">Dann kannst du im Fußkorpstanz auf den Tiefschritt-Positionen (2. Reihe außen) eingeteilt werden – sonst nicht.</span>
                    </span>
                  </label>
                  <ConfirmButton variant="secondary" size="sm">Speichern</ConfirmButton>
                </form>
              </div>
            ) : (
              <p className="text-muted">
                {u.role === "vorstand"
                  ? "Vorstand/Korpsstab-Konto: Du siehst alle Einteilungen, Tänzer und Statistiken, kannst aber nichts ändern."
                  : "Dieses Konto ist keinem Tänzer zugeordnet – du bekommst daher keine eigene Einteilung und keine Push-Nachrichten zu Einteilungen."}
              </p>
            )}
            {u.role === "admin" && (
              <form action={linkMyDancer} className="space-y-2 rounded-lg border border-beige-200 p-3">
                <Field label="Ich tanze selbst als …">
                  <select name="dancerId" defaultValue={u.dancerId ?? ""} className={inputClass}>
                    <option value="">– tanze nicht selbst –</option>
                    {allDancers.map((d) => (
                      <option key={d.id} value={d.id}>{d.lastName}, {d.firstName}</option>
                    ))}
                  </select>
                </Field>
                <p className="text-xs text-muted">Verknüpft dein Admin-Konto mit deinem Eintrag in der Tänzerliste. Dann erhältst du deine Einteilung und Push-Nachrichten wie alle Tänzer.</p>
                <ConfirmButton variant="secondary" size="sm">Speichern</ConfirmButton>
              </form>
            )}
            <form action={saveMyPhone} className="space-y-2 rounded-lg border border-beige-200 p-3">
              <Field label="Handynummer (Anmeldename)" hint={u.phone ? undefined : "Noch keine Nummer hinterlegt – du meldest dich bisher mit deiner E-Mail an."}>
                <input name="phone" type="tel" inputMode="tel" required defaultValue={formatPhone(u.phone)} placeholder="0170 1234567" className={inputClass} />
              </Field>
              <ConfirmButton variant="secondary" size="sm">Speichern</ConfirmButton>
            </form>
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
