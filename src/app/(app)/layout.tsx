import Link from "next/link";
import { and, count, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { Crest } from "@/components/ui";
import { NavLinks, type NavItem } from "@/components/nav";
import { logout } from "../login/actions";

const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Dashboard", exact: true },
  { href: "/admin/tage", label: "Aufzugstage" },
  { href: "/admin/neu", label: "Neue Einteilung" },
  { href: "/admin/taenzer", label: "Tänzerverwaltung" },
  { href: "/admin/statistik", label: "Statistiken" },
  { href: "/admin/einstellungen", label: "Einstellungen" },
];

const DANCER_NAV: NavItem[] = [
  { href: "/start", label: "Startseite", exact: true },
  { href: "/einteilungen", label: "Meine Einteilungen" },
  { href: "/kommende", label: "Kommende Aufzugstage" },
  { href: "/historie", label: "Einteilungshistorie" },
  { href: "/profil", label: "Profil" },
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  let name = user.email;
  let unread = 0;
  if (user.dancerId) {
    const [d] = await db.select().from(schema.dancers).where(eq(schema.dancers.id, user.dancerId));
    if (d) name = `${d.firstName} ${d.lastName}`;
    [{ n: unread }] = await db
      .select({ n: count() })
      .from(schema.notifications)
      .where(and(eq(schema.notifications.dancerId, user.dancerId), isNull(schema.notifications.readAt)));
  }
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 bg-garde-800 shadow-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-3">
            <Crest />
            <div className="leading-tight">
              <div className="font-display text-base font-bold text-white sm:text-lg">Prinzengarde Köln</div>
              <div className="text-xs tracking-wide text-gold-300 uppercase">Tanzmanagement{user.role === "admin" ? " · Admin" : ""}</div>
            </div>
          </Link>
          <div className="flex items-center gap-3">
            {user.role === "dancer" && (
              <Link href="/start#nachrichten" className="relative rounded-full p-1.5 text-gold-300 hover:bg-garde-700" aria-label="Benachrichtigungen">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
                {unread > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 rounded-full bg-gold-500 px-1.5 text-[10px] font-bold text-garde-900">{unread}</span>
                )}
              </Link>
            )}
            <span className="hidden text-sm text-beige-200 sm:inline">{name}</span>
            <form action={logout}>
              <button className="rounded-lg border border-garde-600 px-3 py-1.5 text-sm text-beige-100 hover:bg-garde-700">Abmelden</button>
            </form>
          </div>
        </div>
        <div className="mx-auto max-w-6xl">
          <NavLinks items={user.role === "admin" ? ADMIN_NAV : DANCER_NAV} />
        </div>
        <div className="gold-rule" />
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}
