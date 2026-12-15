import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/db";
import { AuthShell } from "@/components/auth-shell";
import { Button, Field, inputClass, Notice } from "@/components/ui";
import { login } from "./actions";
import { LegalLinks } from "@/components/legal-shell";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ fehler?: string; ok?: string; abgelehnt?: string; widerrufen?: string; geloescht?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  // Neue, leere Installation (z. B. direkt nach dem Umzug auf Firebase): zur Einrichtung
  if (!(await db.find("users", { role: "admin" })).some((u) => u.passwordHash)) redirect("/einrichtung");
  const sp = await searchParams;
  return (
    <AuthShell title="Prinzen-Garde Köln" subtitle="Tanzmanagement">
      <form action={login} className="space-y-4 p-6">
        {sp.fehler === "zuviele" && <Notice tone="error">Zu viele Versuche. Bitte warte ein paar Minuten.</Notice>}
        {sp.fehler === "1" && <Notice tone="error">Handynummer oder Passwort ist falsch.</Notice>}
        {sp.ok && <Notice tone="success">Dein Konto ist aktiviert. Bitte melde dich an.</Notice>}
        {sp.abgelehnt && <Notice tone="warn">Ohne Zustimmung zu den Datenschutzhinweisen kann die App nicht genutzt werden.</Notice>}
        {sp.widerrufen && <Notice tone="success">Deine Einwilligung wurde widerrufen und du wurdest abgemeldet.</Notice>}
        {sp.geloescht && <Notice tone="success">Dein Konto wurde gelöscht.</Notice>}
        <Field label="Handynummer">
          <input name="login" type="text" inputMode="tel" required autoComplete="username" placeholder="0170 1234567" className={inputClass} />
        </Field>
        <Field label="Passwort">
          <input name="password" type="password" required autoComplete="current-password" className={inputClass} />
        </Field>
        <Button className="w-full" size="lg">Anmelden</Button>
        <p className="text-center text-xs text-muted">Noch kein Passwort? Nutze den Anmeldelink aus der Gruppe. Passwort vergessen? Ein Admin kann dein Konto zurücksetzen.</p>
      </form>
      {process.env.SHOW_DEMO_HINT === "1" && <p className="px-6 pb-4 text-center text-xs text-muted">Demo: Admin 0170 0000000 · Tänzer 0170 0000001 – Passwort demo1234</p>}
      <LegalLinks className="pb-4 text-muted" />
    </AuthShell>
  );
}
