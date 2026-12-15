import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { maintenance } from "@/lib/maintenance";
import { requireUser } from "@/lib/auth";
import { PRIVACY_VERSION } from "@/lib/legal";
import { LegalLinks } from "@/components/legal-shell";
import { Crest } from "@/components/ui";
import { NavLinks } from "@/components/nav";
import { logout } from "../login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // Ohne Zustimmung zu den aktuellen Datenschutzhinweisen geht es nicht weiter.
  if (user.privacyVersion < PRIVACY_VERSION) redirect("/zustimmung");
  // Grunddaten & Löschfristen – läuft nach der Antwort, höchstens alle 12 Stunden
  after(maintenance);
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 bg-garde-700 shadow-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 pt-3 sm:px-6">
          <Link href="/einteilung" className="flex items-center gap-3">
            <Crest />
            <div className="leading-tight">
              <div className="font-display text-base font-bold text-white sm:text-lg">Prinzen-Garde Köln</div>
              <div className="text-xs font-semibold tracking-wide text-white/85 uppercase">Tanzmanagement</div>
            </div>
          </Link>
          <form action={logout}>
            <button className="rounded-full border border-white/60 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/15">Abmelden</button>
          </form>
        </div>
        <div className="mx-auto mt-2 max-w-5xl">
          <NavLinks
            items={[
              { href: "/einteilung", label: "Einteilung" },
              { href: "/einstellungen", label: "Einstellungen" },
            ]}
          />
        </div>
        <div className="gold-rule" />
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      <footer className="pb-8 text-muted">
        <LegalLinks />
      </footer>
    </div>
  );
}
