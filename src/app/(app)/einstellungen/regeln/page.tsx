import { appOrigin } from "@/lib/origin";
import { db } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { getDances } from "@/lib/days";
import { getSettings } from "@/lib/settings";
import { Flash } from "@/components/flash";
import { ConfirmButton } from "@/components/confirm-button";
import { Badge, Card, CardHeader, Field, inputClass, PageHeader, cn } from "@/components/ui";
import { createStaffAccount, reimportLegacy, removeStaffAccount, renewJoinLink, resetUserAccount, saveLegal, saveSettings } from "@/app/(app)/actions";
import { LEGAL_FIELDS, legalComplete } from "@/lib/legal";
import { FORMATIONS, GROUPS, GROUP_KEYS } from "@/lib/formations";
import { JoinLinkShare } from "@/components/invite-share";
import { formatPhone } from "@/lib/phone";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const [settings, dances, conflicts, staff, log] = await Promise.all([
    getSettings(),
    getDances(),
    db.find("danceConflicts", {}),
    staffAccounts(),
    recentLog(),
  ]);
  const pairs = dances.flatMap((a, i) => dances.slice(i + 1).map((b) => [a, b] as const));
  const origin = await appOrigin();

  return (
    <>
      <PageHeader back={{ href: "/einstellungen", label: "Einstellungen" }} title="Regeln & Admins" />
      <Flash sp={sp} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Regeln für die Auslosung" />
          <form action={saveSettings} className="space-y-5 p-5">
            <Field label="Höchstzahl Tänze pro Person und Aufzugstag (optional)" hint="Leer = keine Begrenzung (Standard).">
              <input type="number" min={1} max={5} name="maxDancesPerParade" defaultValue={settings.maxDancesPerDay ?? ""} placeholder="keine" className={cn(inputClass, "w-24")} />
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
          <Card id="verein" className={legalComplete(settings.legal) ? "" : "border-amber-400"}>
            <CardHeader
              title="Vereinsangaben (Impressum & Datenschutz)"
              sub={legalComplete(settings.legal) ? "Vollständig" : "Bitte ausfüllen – erscheint im Impressum und in den Datenschutzhinweisen"}
            />
            <form action={saveLegal} className="grid gap-3 p-5 text-sm sm:grid-cols-2">
              {LEGAL_FIELDS.map((f) => (
                <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`} hint={f.hint}>
                  <input name={f.key} defaultValue={settings.legal[f.key]} maxLength={300} className={inputClass} />
                </Field>
              ))}
              <div className="flex items-end gap-3 sm:col-span-2">
                <ConfirmButton variant="secondary" size="sm">Speichern</ConfirmButton>
                <a href="/datenschutz" target="_blank" className="text-xs text-garde-700 underline">Datenschutzhinweise ansehen</a>
                <a href="/impressum" target="_blank" className="text-xs text-garde-700 underline">Impressum ansehen</a>
              </div>
            </form>
          </Card>
          <Card id="gruppenlink">
            <CardHeader title="Anmeldelink für die Gruppe" sub="Einmal in die WhatsApp-Gruppe schicken – alle melden sich damit selbst an" />
            <div className="space-y-3 p-5 text-sm">
              <p className="text-xs text-muted">
                Wer den Link öffnet, gibt seine Handynummer ein. Ist sie bei einem Tänzer oder Konto hinterlegt, wird das Konto verbunden und die Person legt nur noch ihr Passwort fest.
                Danach: Anmeldung mit Handynummer + Passwort.
              </p>
              {settings.joinToken ? <JoinLinkShare link={`${origin}/beitreten/${settings.joinToken}`} /> : <p>Noch kein Link erzeugt.</p>}
              <form action={renewJoinLink}>
                <ConfirmButton variant="secondary" size="sm" confirm={settings.joinToken ? "Neuen Link erzeugen? Der bisherige Link funktioniert dann nicht mehr (bereits angemeldete Personen bleiben angemeldet)." : undefined}>
                  {settings.joinToken ? "Neuen Link erzeugen" : "Link erzeugen"}
                </ConfirmButton>
              </form>
            </div>
          </Card>
          <Card>
            <CardHeader title="Admins & Vorstand/Korpsstab" sub="Admins dürfen alles · Vorstand/Korpsstab sieht alles, kann aber nichts ändern" />
            <ul className="divide-y divide-beige-200 text-sm">
              {staff.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
                  <span>
                    <span className="font-medium">{a.firstName ? `${a.firstName} ${a.lastName}` : a.name ?? "–"}</span>
                    <span className="block text-xs text-muted">{formatPhone(a.phone) || a.email}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={a.role === "admin" ? "red" : "gold"}>{a.role === "admin" ? "Admin" : "Vorstand/Korpsstab"}</Badge>
                    {a.active ? <Badge tone="green">aktiv</Badge> : <Badge tone="amber">wartet auf Anmeldung</Badge>}
                    {a.id !== me.id && (
                      <>
                        {a.active && (
                          <form action={resetUserAccount.bind(null, a.id)}>
                            <input type="hidden" name="returnTo" value="/einstellungen/regeln" />
                            <ConfirmButton variant="ghost" size="sm" confirm="Passwort zurücksetzen und auf allen Geräten abmelden?">Zurücksetzen</ConfirmButton>
                          </form>
                        )}
                        <form action={removeStaffAccount.bind(null, a.id)}>
                          <ConfirmButton variant="ghost" size="sm" confirm="Rechte entziehen?">Entfernen</ConfirmButton>
                        </form>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <form action={createStaffAccount} className="grid gap-2 border-t border-beige-200 p-4 sm:grid-cols-2">
              <input name="name" placeholder="Name" className={inputClass} />
              <input name="phone" type="tel" inputMode="tel" required placeholder="Handynummer" className={inputClass} />
              <select name="role" defaultValue="vorstand" className={inputClass}>
                <option value="vorstand">Vorstand/Korpsstab (nur ansehen)</option>
                <option value="admin">Admin (alle Rechte)</option>
              </select>
              <ConfirmButton variant="secondary">Hinzufügen</ConfirmButton>
              <p className="text-xs text-muted sm:col-span-2">Ist die Nummer schon bei einem Tänzer hinterlegt, bekommt dieses Konto die Rechte zusätzlich.</p>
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
                    {l.name ?? (formatPhone(l.phone) || l.email || "System")} · {l.at.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <Card id="umzug">
            <CardHeader title="Umzug: Daten erneut übernehmen" sub="Ersetzt ALLE Daten hier durch den aktuellen Stand der bisherigen App" />
            <form action={reimportLegacy} className="space-y-3 p-5">
              <p className="text-xs text-muted">
                Nur für den endgültigen Wechsel gedacht, falls in der bisherigen App zwischenzeitlich noch gearbeitet wurde. Änderungen, die hier seit der
                letzten Übernahme gemacht wurden, gehen dabei verloren.
              </p>
              <input name="url" type="url" required defaultValue="https://prinzen-garde-tanzmanagement-qeu8.onrender.com" className={inputClass} aria-label="Adresse der bisherigen App" />
              <input name="phone" type="tel" required placeholder="Admin-Handynummer (bisherige App)" className={inputClass} />
              <input name="password" type="password" required placeholder="Passwort (bisherige App)" className={inputClass} />
              <input name="confirm" required placeholder="Zur Bestätigung ÜBERNEHMEN eintippen" className={inputClass} />
              <ConfirmButton variant="secondary" confirm="Wirklich alle Daten hier durch die der bisherigen App ersetzen?">Daten übernehmen</ConfirmButton>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}

/** Admin- und Vorstandskonten mit verknüpftem Tänzernamen. */
async function staffAccounts() {
  const users = await db.find("users", { role: { in: ["admin", "vorstand"] } });
  const dancers = new Map((await db.getMany("dancers", users.flatMap((u) => (u.dancerId ? [u.dancerId] : [])))).map((d) => [d.id, d]));
  return users.map((u) => {
    const d = u.dancerId ? dancers.get(u.dancerId) : undefined;
    return { id: u.id, role: u.role, name: u.name, phone: u.phone, email: u.email, active: !!u.passwordHash, firstName: d?.firstName ?? null, lastName: d?.lastName ?? null };
  });
}

/** Die letzten 25 Protokolleinträge mit Konto. */
async function recentLog() {
  const log = await db.latest("auditLog", "at", 25);
  const users = new Map((await db.getMany("users", log.flatMap((l) => (l.userId ? [l.userId] : [])))).map((u) => [u.id, u]));
  return log.map((l) => {
    const u = l.userId ? users.get(l.userId) : undefined;
    return { at: l.at, action: l.action, entity: l.entity, email: u?.email ?? null, phone: u?.phone ?? null, name: u?.name ?? null };
  });
}
