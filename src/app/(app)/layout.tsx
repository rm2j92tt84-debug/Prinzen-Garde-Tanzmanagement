import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Crest } from "@/components/ui";
import { NavLinks } from "@/components/nav";
import { logout } from "../login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 bg-garde-800 shadow-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 pt-3 sm:px-6">
          <Link href="/einteilung" className="flex items-center gap-3">
            <Crest />
            <div className="leading-tight">
              <div className="font-display text-base font-bold text-white sm:text-lg">Prinzen-Garde Köln</div>
              <div className="text-xs tracking-wide text-gold-300 uppercase">Tanzmanagement</div>
            </div>
          </Link>
          <form action={logout}>
            <button className="rounded-lg border border-garde-600 px-3 py-1.5 text-sm text-beige-100 hover:bg-garde-700">Abmelden</button>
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
    </div>
  );
}
