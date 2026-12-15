import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate, getDances } from "@/lib/days";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Badge, Card, CardHeader, DemoBadge, EmptyState, PageHeader } from "@/components/ui";
import { DancerForm } from "../form";
import { getSettings } from "@/lib/settings";
import { KORPS, allowedByGroup, positionOf } from "@/lib/formations";
import { formatPhone } from "@/lib/phone";
import Link from "next/link";
import { deleteDancer, resetUserAccount, updateDancer } from "@/app/(app)/actions";

export default async function DancerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; tone?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const [dancer] = await db.select().from(schema.dancers).where(eq(schema.dancers.id, id));
  if (!dancer) notFound();
  const [elig, dances, [account], history, settings] = await Promise.all([
    db.select().from(schema.dancerDances).where(eq(schema.dancerDances.dancerId, id)),
    getDances(),
    db.select().from(schema.users).where(eq(schema.users.dancerId, id)),
    db
      .select({
        date: schema.paradeDays.date,
        dayId: schema.paradeDays.id,
        dance: schema.dances.name,
        danceKey: schema.dances.key,
        position: schema.assignments.position,
      })
      .from(schema.assignments)
      .innerJoin(schema.parades, eq(schema.parades.id, schema.assignments.paradeId))
      .innerJoin(schema.paradeDays, eq(schema.paradeDays.id, schema.parades.dayId))
      .innerJoin(schema.dances, eq(schema.dances.id, schema.assignments.danceId))
      .where(eq(schema.assignments.dancerId, id))
      .orderBy(desc(schema.paradeDays.date), schema.dances.sortOrder),
    getSettings(),
  ]);

  return (
    <>
      <PageHeader
        back={{ href: "/einstellungen/taenzer", label: "Tänzerverwaltung" }}
        title={`${dancer.firstName} ${dancer.lastName}`}
        subtitle={<span className="flex gap-2">{dancer.korps ? KORPS[dancer.korps as keyof typeof KORPS] : "Kein Korps zugeordnet"} {dancer.isDemo && <DemoBadge />}</span>}
      />
      <Flash sp={sp} />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Stammdaten & Berechtigungen" />
          <DancerForm
            action={updateDancer.bind(null, id)}
            dances={dances}
            dancer={dancer}
            eligible={elig.map((e) => e.danceId)}
            allowedByGroup={allowedByGroup(settings.positionRules, dances)}
            submit="Speichern"
            phone={account?.phone}
            accountActive={!!account?.passwordHash}
          />
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Benutzerkonto" />
            <div className="space-y-3 p-5 text-sm">
              {account?.phone || account?.email ? (
                <>
                  <p className="flex flex-wrap items-center gap-2">
                    {formatPhone(account.phone) || account.email}
                    {account.passwordHash ? <Badge tone="green">aktiv</Badge> : <Badge tone="amber">wartet auf Anmeldung</Badge>}
                    {account.role !== "dancer" && <Badge tone="red">{account.role === "admin" ? "Admin" : "Vorstand"}</Badge>}
                  </p>
                  {account.passwordHash ? (
                    <form action={resetUserAccount.bind(null, account.id)}>
                      <input type="hidden" name="returnTo" value={`/einstellungen/taenzer/${id}`} />
                      <ConfirmButton variant="secondary" size="sm" confirm="Konto zurücksetzen? Das Passwort wird gelöscht und die Person auf allen Geräten abgemeldet. Sie kann sich danach über den Gruppenlink neu anmelden.">
                        Konto zurücksetzen (Passwort vergessen)
                      </ConfirmButton>
                    </form>
                  ) : (
                    <p className="text-xs text-muted">
                      Die Person öffnet den <Link href="/einstellungen/regeln#gruppenlink" className="underline">Anmeldelink aus der Gruppe</Link>, gibt diese Nummer ein und legt ihr Passwort fest.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-muted">Noch kein Zugang. Trage links eine Handynummer ein und speichere – dann kann sich die Person über den Gruppenlink anmelden.</p>
              )}
            </div>
          </Card>
          <Card>
            <CardHeader title="Bisherige Einsätze" sub={`${history.length} insgesamt`} />
            {history.length === 0 ? (
              <EmptyState>Noch keine Einsätze.</EmptyState>
            ) : (
              <ul className="max-h-80 divide-y divide-beige-200 overflow-y-auto text-sm">
                {history.map((x, i) => (
                  <li key={i} className="px-4 py-2">
                    <div className="font-medium">{x.dance}</div>
                    <div className="text-xs text-muted">
                      {formatDate(x.date, { day: "2-digit", month: "2-digit", year: "2-digit" })}
                      {positionOf(x.danceKey, x.position) && ` · ${positionOf(x.danceKey, x.position)!.label}`}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <form action={deleteDancer.bind(null, id)}>
            <ConfirmButton variant="danger" size="sm" confirm="Tänzer mit allen Einteilungen endgültig löschen? Tipp: Für ausgeschiedene Mitglieder besser „inaktiv“ setzen.">
              Tänzer löschen
            </ConfirmButton>
          </form>
        </div>
      </div>
    </>
  );
}
