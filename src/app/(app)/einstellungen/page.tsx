import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Card, PageHeader } from "@/components/ui";

type Item = { href: string; title: string; text: string; icon: string; primary?: boolean };

const ALL: Item[] = [
  { href: "/einstellungen/profil", title: "Meine Daten", text: "Was du tanzt, Benachrichtigungen, Passwort", icon: "👤" },
  { href: "/einstellungen/statistik", title: "Tanzstatistik", text: "Wer wie oft welchen Tanz getanzt hat", icon: "📊" },
];

const ADMIN: Item[] = [
  { href: "/einstellungen/anwesenheit", title: "Anwesenheit eintragen", text: "Liste einfügen → Einteilung wird erstellt und an alle verschickt", icon: "✅", primary: true },
  { href: "/einstellungen/taenzer", title: "Tänzer verwalten", text: "Tänzer anlegen und festlegen, was sie tanzen dürfen", icon: "💃" },
  { href: "/einstellungen/tage", title: "Aufzugstage", text: "Tage anlegen und festlegen, wie viele pro Tanz tanzen", icon: "📅" },
  { href: "/einstellungen/regeln", title: "Regeln & Admins", text: "Auslosungsregeln, Admin-Konten, Änderungsprotokoll", icon: "⚙️" },
];

function Tile({ i }: { i: Item }) {
  return (
    <Link href={i.href}>
      <Card className={`flex h-full items-start gap-4 p-5 transition-shadow hover:shadow-md ${i.primary ? "border-gold-400 bg-gold-300/20" : ""}`}>
        <span className="text-2xl" aria-hidden>{i.icon}</span>
        <div>
          <div className="font-display text-lg font-semibold text-garde-800">{i.title}</div>
          <div className="text-sm text-muted">{i.text}</div>
        </div>
      </Card>
    </Link>
  );
}

export default async function SettingsIndex() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Einstellungen" />
      {user.role === "admin" && (
        <>
          <h2 className="mb-2 text-xs font-semibold tracking-wide text-gold-600 uppercase">Verwaltung</h2>
          <div className="mb-8 grid gap-4 sm:grid-cols-2">{ADMIN.map((i) => <Tile key={i.href} i={i} />)}</div>
        </>
      )}
      <h2 className="mb-2 text-xs font-semibold tracking-wide text-gold-600 uppercase">Persönlich</h2>
      <div className="grid gap-4 sm:grid-cols-2">{ALL.map((i) => <Tile key={i.href} i={i} />)}</div>
    </>
  );
}
