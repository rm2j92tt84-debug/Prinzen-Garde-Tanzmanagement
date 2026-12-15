import { desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { getDances } from "@/lib/days";
import { getSettings } from "@/lib/settings";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Badge, Card, CardHeader, Field, inputClass, PageHeader, cn } from "@/components/ui";
import { inviteUser, saveMailSettings, saveSettings } from "@/app/(app)/actions";
import { FORMATIONS, GROUPS, GROUP_KEYS } from "@/lib/formations";
import { mailConfig } from "@/lib/mail";
import { InviteShare } from "@/components/invite-share";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string; einladung?: string; an?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const [settings, dances, conflicts, admins, log, mail] = await Promise.all([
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
    mailConfig(),
  ]);
  const pairs = dances.flatMap((a, i) => dances.slice(i + 1).map((b) => [a, b] as const));
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;

  return (
    <>
      <PageHeader back={{ href: "/einstellungen", label: "Einstellungen" }} title="Regeln & Admins" />
      <Flash sp={sp} />
      {sp.einladung && <InviteShare link={`${origin}/einladung/${sp.einladung}`} email={sp.an} />}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Regeln für die Auslosung" />
          <form action={saveSettings} className="space-y-5 p-5">
            <Field label="Höchstzahl Tänze pro Person und Aufzugstag" hint="Kann pro Tänzer abweichend festgelegt werden.">
              <input type="number" min={1} max={5} name="maxDancesPerParade" defaultValue={settings.maxDancesPerParade} className={cn(inputClass, "w-24")} />
            </Field>
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Wer darf welche Positionen tanzen?</legend>
              <p className="mb-3 text-xs text-muted">Gilt ab der nächsten Einteilung. Zusätzlich muss beim Tänzer der Tanz angehakt sein.</p>
              <div className="space-y-3">
                {dances.map((d) => {
                  const f = FORMATIONS[d.key];
                  if (!f) return null;
                  return (
                    <div key={d.id} className="rounded-lg border border-beige-200">
                      <div className="border-b border-beige-200 bg-beige-50 px-3 py-1.5 text-sm font-semibold text-garde-800">{d.name}</div>
                      <div className="divide-y divide-beige-100">
                        {f.roles.map((r) => (
                          <div key={r.key} className="px-3 py-2">
                            <div className="mb-1 text-xs font-medium">{r.label}</div>
                            <div className="flex flex-wrap gap-x-4 gap-y-1">
                              {GROUP_KEYS.map((g) => (
                                <label key={g} className="flex items-center gap-1.5 text-xs">
                                  <input
                                    type="checkbox"
                                    name={`rule|${d.key}|${r.key}|${g}`}
                                    defaultChecked={settings.positionRules[d.key]?.[r.key]?.includes(g)}
                                    className="accent-garde-700"
                                  />
                                  {GROUPS[g]}
                                </label>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Sonderregeln</legend>
              <div className="space-y-2 text-sm">
                {(
                  [
                    ["tiefschritt", "Tiefschritte", "Fußkorpstanz 2. Reihe außen nur mit Tänzern, die Tiefschritte können"],
                    ["erfahrenExerzieren", "Tanzerfahren · Exerzieren", "Vordere Reihe jedes Blocks nur mit Tanzerfahrenen"],
                    ["erfahrenGarde", "Tanzerfahren · Gardetanz", "Fußkorps an den Seiten jeweils vorne und hinten nur mit Tanzerfahrenen"],
                  ] as const
                ).map(([k, title, hint]) => (
                  <label key={k} className="flex items-start gap-2">
                    <input type="checkbox" name={`special_${k}`} defaultChecked={settings.special[k]} className="mt-0.5 accent-garde-700" />
                    <span>
                      <span className="font-medium">{title}</span>
                      <span className="block text-xs text-muted">{hint}</span>
                    </span>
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
            <CardHeader title="E-Mail-Versand" sub={mail.ready ? `Aktiv · Absender ${mail.senderEmail}` : "Noch nicht eingerichtet – Einladungen dann per WhatsApp oder eigenem E-Mail-Programm"} />
            <form action={saveMailSettings} className="space-y-3 p-5 text-sm">
              <p className="text-xs text-muted">
                Für den automatischen Versand von Einladungen nutzt die App den Dienst Brevo (kostenlos bis 300 E-Mails am Tag). Dort ein Konto anlegen, die Absender-Adresse bestätigen und unter „SMTP &amp; API“ einen API-Schlüssel erstellen.
              </p>
              <Field label="Absender-Adresse" hint="Muss bei Brevo als Absender bestätigt sein.">
                <input type="email" name="senderEmail" defaultValue={settings.mail.senderEmail ?? ""} className={inputClass} placeholder="z. B. tanzen@prinzengarde.de" />
              </Field>
              <Field label="Absender-Name">
                <input name="senderName" defaultValue={settings.mail.senderName ?? "Prinzen-Garde Köln"} className={inputClass} />
              </Field>
              <Field label="Brevo-API-Schlüssel" hint={settings.mail.brevoApiKey ? "Ein Schlüssel ist hinterlegt. Leer lassen, um ihn zu behalten." : "Beginnt mit „xkeysib-“."}>
                <input type="password" name="brevoApiKey" autoComplete="off" className={inputClass} placeholder={settings.mail.brevoApiKey ? "•••••••• (hinterlegt)" : ""} />
              </Field>
              {settings.mail.brevoApiKey && (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" name="removeKey" className="accent-garde-700" /> Schlüssel entfernen
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                <ConfirmButton variant="secondary" size="sm">Speichern</ConfirmButton>
                <ConfirmButton size="sm" name="test" value="1">Speichern &amp; Test-E-Mail an mich</ConfirmButton>
              </div>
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
