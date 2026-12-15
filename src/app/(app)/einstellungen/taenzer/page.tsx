import Link from "next/link";
import { db, byName } from "@/db";
import { requireStaff } from "@/lib/auth";
import { getDances } from "@/lib/days";
import { Flash } from "@/components/flash";
import { GROUPS, KORPS } from "@/lib/formations";
import { Badge, Card, DemoBadge, LinkButton, PageHeader } from "@/components/ui";

const abbr: Record<string, string> = { korps: "Korps", garde: "Garde", fusskorps: "FK-Tanz", exerzieren: "Exerz.", regimentstochter: "RT" };

export default async function DancersPage({ searchParams }: { searchParams: Promise<{ msg?: string; tone?: string }> }) {
  const me = await requireStaff();
  const isAdmin = me.role === "admin";
  const [dancers, elig, users, dances, subs] = await Promise.all([
    db.find("dancers", {}).then((r) => r.sort(byName)),
    db.find("dancerDances", {}),
    db.find("users", {}).then((r) => r.map((u) => ({ id: u.id, dancerId: u.dancerId, phone: u.phone, active: !!u.passwordHash }))),
    getDances(),
    db.find("pushSubscriptions", {}).then((r) => r.map((s) => ({ userId: s.userId }))),
  ]);
  return (
    <>
      <PageHeader
        back={{ href: "/einstellungen", label: "Einstellungen" }}
        title={isAdmin ? "Tänzer verwalten" : "Tänzerübersicht"}
        subtitle={`${dancers.length} Tänzer · ${users.filter((u) => u.dancerId && u.active).length} mit aktivem Konto`}
        actions={isAdmin ? <LinkButton href="/einstellungen/taenzer/neu" variant="gold">+ Tänzer anlegen</LinkButton> : undefined}
      />
      <Flash sp={await searchParams} />
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="bg-beige-100 text-left">
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2">Korps</th>
                <th className="px-4 py-2">Tanzberechtigungen</th>
                <th className="px-4 py-2">Konto</th>
              </tr>
            </thead>
            <tbody>
              {dancers.map((d) => {
                const mine = elig.filter((e) => e.dancerId === d.id).map((e) => e.danceId);
                const account = users.find((u) => u.dancerId === d.id);
                return (
                  <tr key={d.id} className="border-t border-beige-200 hover:bg-beige-50">
                    <td className="px-4 py-2">
                      {isAdmin ? (
                        <Link href={`/einstellungen/taenzer/${d.id}`} className="font-medium text-garde-700 hover:underline">
                          {d.lastName}, {d.firstName}
                        </Link>
                      ) : (
                        <span className="font-medium">{d.lastName}, {d.firstName}</span>
                      )}
                      <div className="mt-0.5 flex gap-1">
                        {!d.active && <Badge>inaktiv</Badge>}
                        {d.isDemo && <DemoBadge />}
                        {d.restrictions && <Badge tone="amber" className="max-w-48 truncate">{d.restrictions}</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-2 text-muted">
                      {d.korps && d.korps in KORPS ? KORPS[d.korps as keyof typeof KORPS] : <span className="text-garde-700">fehlt</span>}
                      {d.dancesAs && <div className="text-xs">tanzt als {d.dancesAs === "none" ? "–" : GROUPS[d.dancesAs as keyof typeof GROUPS]}</div>}
                      {d.tiefschritt && <div className="text-xs">⤓ Tiefschritte</div>}
                      {d.erfahren && <div className="text-xs">★ Tanzerfahren</div>}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap gap-1">
                        {dances.filter((x) => mine.includes(x.id)).map((x) => (
                          <Badge key={x.id} tone="red">{abbr[x.key] ?? x.name}</Badge>
                        ))}
                        {mine.length === 0 && <span className="text-xs text-garde-700">keine</span>}
                      </div>
                    </td>
                    <td className="px-4 py-2">
                      {account?.active ? <Badge tone="green">aktiv</Badge> : account?.phone ? <Badge tone="amber">wartet auf Anmeldung</Badge> : <Badge>keine Nummer</Badge>}
                      {account && subs.some((x) => x.userId === account.id) && <span className="ml-1" title="Push-Benachrichtigungen aktiv">🔔</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
