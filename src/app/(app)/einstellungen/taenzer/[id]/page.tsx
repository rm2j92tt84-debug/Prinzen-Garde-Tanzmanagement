import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { formatDate, getDances } from "@/lib/days";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Badge, Card, CardHeader, DemoBadge, EmptyState, Field, inputClass, PageHeader } from "@/components/ui";
import { DancerForm } from "../form";
import { getSettings } from "@/lib/settings";
import { KORPS, allowedByGroup, positionOf } from "@/lib/formations";
import { InviteShare } from "@/components/invite-share";
import { deleteDancer, inviteUser, updateDancer } from "@/app/(app)/actions";

export default async function DancerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; tone?: string; einladung?: string; an?: string }>;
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
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;

  return (
    <>
      <PageHeader
        back={{ href: "/einstellungen/taenzer", label: "Tänzerverwaltung" }}
        title={`${dancer.firstName} ${dancer.lastName}`}
        subtitle={<span className="flex gap-2">{dancer.korps ? KORPS[dancer.korps as keyof typeof KORPS] : "Kein Korps zugeordnet"} {dancer.isDemo && <DemoBadge />}</span>}
      />
      <Flash sp={sp} />
      {sp.einladung && <InviteShare link={`${origin}/einladung/${sp.einladung}`} email={sp.an} />}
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
          />
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Benutzerkonto" />
            <div className="space-y-3 p-5 text-sm">
              {account ? (
                <p>
                  {account.email} {account.passwordHash ? <Badge tone="green">aktiv</Badge> : <Badge tone="amber">Einladung offen</Badge>}
                </p>
              ) : (
                <p className="text-muted">Noch kein Konto.</p>
              )}
              <form action={inviteUser} className="space-y-2">
                <input type="hidden" name="dancerId" value={id} />
                <Field label="E-Mail">
                  <input type="email" name="email" required defaultValue={account?.email} className={inputClass} />
                </Field>
                <ConfirmButton variant="secondary" size="sm">{account ? "Einladung erneut senden" : "Konto anlegen & einladen"}</ConfirmButton>
              </form>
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
