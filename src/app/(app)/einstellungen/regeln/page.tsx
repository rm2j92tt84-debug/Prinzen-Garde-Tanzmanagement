import { desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { getDances } from "@/lib/days";
import { getSettings } from "@/lib/settings";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Badge, Card, CardHeader, Field, inputClass, Notice, PageHeader, cn } from "@/components/ui";
import { inviteUser, saveSettings } from "@/app/(app)/actions";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string; einladung?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const [settings, dances, conflicts, admins, log] = await Promise.all([
    getSettings(),
    getDances(),
    db.select().from(schema.danceConflicts),
    db.select().from(schema.users).where(eq(schema.users.role, "admin")),
    db
      .select({ at: schema.auditLog.at, action: schema.auditLog.action, entity: schema.auditLog.entity, email: schema.users.email })
      .from(schema.auditLog)
      .leftJoin(schema.users, eq(schema.users.id, schema.auditLog.userId))
      .orderBy(desc(schema.auditLog.at))
      .limit(25),
  ]);
  const pairs = dances.flatMap((a, i) => dances.slice(i + 1).map((b) => [a, b] as const));
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;

  return (
    <>
      <PageHeader back={{ href: "/einstellungen", label: "Einstellungen" }} title="Regeln & Admins" />
      <Flash sp={sp} />
      {sp.einladung && (
        <Notice>
          <div className="font-medium">Einladungslink für den neuen Admin (nur jetzt sichtbar):</div>
          <code className="mt-1 block rounded bg-white px-2 py-1 text-xs break-all select-all">{`${origin}/einladung/${sp.einladung}`}</code>
        </Notice>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Regeln für die Auslosung" />
          <form action={saveSettings} className="space-y-5 p-5">
            <Field label="Höchstzahl Tänze pro Person und Aufzugstag" hint="Kann pro Tänzer abweichend festgelegt werden.">
              <input type="number" min={1} max={5} name="maxDancesPerParade" defaultValue={settings.maxDancesPerParade} className={cn(inputClass, "w-24")} />
            </Field>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Standard-Besetzungsgrößen für neue Aufzugstage</legend>
              <div className="space-y-2">
                {dances.map((d) => (
                  <label key={d.id} className="flex items-center justify-between text-sm">
                    {d.name}
                    <input type="number" min={0} max={50} name={`default_${d.id}`} defaultValue={d.defaultSize} className={cn(inputClass, "w-20 text-right")} />
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Nicht kombinierbar am selben Aufzugstag</legend>
              <div className="grid gap-1 sm:grid-cols-2">
                {pairs.map(([a, b]) => (
                  <label key={`${a.id}-${b.id}`} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      name="conflict"
                      value={`${a.id}-${b.id}`}
                      defaultChecked={conflicts.some((c) => (c.danceA === a.id && c.danceB === b.id) || (c.danceA === b.id && c.danceB === a.id))}
                      className="accent-garde-700"
                    />
                    {a.name} + {b.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <ConfirmButton>Speichern</ConfirmButton>
          </form>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Admin-Konten" />
            <ul className="divide-y divide-beige-200 text-sm">
              {admins.map((a) => (
                <li key={a.id} className="flex justify-between px-5 py-2">
                  {a.email} {a.passwordHash ? <Badge tone="green">aktiv</Badge> : <Badge tone="amber">eingeladen</Badge>}
                </li>
              ))}
            </ul>
            <form action={inviteUser} className="flex gap-2 border-t border-beige-200 p-4">
              <input type="hidden" name="role" value="admin" />
              <input type="email" name="email" required placeholder="E-Mail des neuen Admins" className={inputClass} />
              <ConfirmButton variant="secondary" size="sm">Einladen</ConfirmButton>
            </form>
          </Card>
          <Card>
            <CardHeader title="Änderungsprotokoll" sub="Die letzten 25 Aktionen" />
            <ul className="max-h-96 divide-y divide-beige-200 overflow-y-auto text-xs">
              {log.map((l, i) => (
                <li key={i} className="flex justify-between gap-2 px-5 py-1.5">
                  <span>
                    <span className="font-medium">{l.action.replace(/_/g, " ")}</span> · {l.entity}
                  </span>
                  <span className="text-muted">
                    {l.email ?? "System"} · {l.at.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
