import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { createSession, hashPassword } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { normalizePhone, formatPhone } from "@/lib/phone";
import { tooManyAttempts } from "@/lib/ratelimit";
import { audit } from "@/lib/audit";
import { AuthShell } from "@/components/auth-shell";
import { Button, Field, inputClass, Notice } from "@/components/ui";

export const dynamic = "force-dynamic";

async function validToken(token: string) {
  const { joinToken } = await getSettings();
  return !!joinToken && joinToken === token;
}

/** Noch nicht aktiviertes Konto zu dieser Nummer, mit Vorname für die Begrüßung. */
async function pendingAccount(phone: string) {
  const [row] = await db
    .select({ id: schema.users.id, name: schema.users.name, firstName: schema.dancers.firstName })
    .from(schema.users)
    .leftJoin(schema.dancers, eq(schema.dancers.id, schema.users.dancerId))
    .where(and(eq(schema.users.phone, phone), isNull(schema.users.passwordHash)))
    .limit(1);
  return row;
}

const MSG: Record<string, { tone: "error" | "warn"; text: string }> = {
  ungueltig: { tone: "error", text: "Bitte eine gültige Handynummer eingeben, z. B. 0170 1234567." },
  unbekannt: { tone: "error", text: "Zu dieser Handynummer ist kein Konto hinterlegt. Bitte melde dich bei einem Admin, damit deine Nummer eingetragen wird." },
  aktiv: { tone: "warn", text: "Für diese Nummer gibt es bereits ein aktives Konto. Bitte melde dich an. Passwort vergessen? Ein Admin kann dein Konto zurücksetzen." },
  passwort: { tone: "error", text: "Die Passwörter stimmen nicht überein oder sind kürzer als 8 Zeichen." },
  zuviele: { tone: "error", text: "Zu viele Versuche. Bitte warte ein paar Minuten." },
};

export default async function JoinPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ nr?: string; fehler?: string }>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const base = `/beitreten/${token}`;

  if (!(await validToken(token)))
    return (
      <AuthShell title="Prinzen-Garde Köln" subtitle="Tanzmanagement">
        <div className="p-6 text-sm">Dieser Anmeldelink ist nicht mehr gültig. Bitte frag in der Gruppe nach dem aktuellen Link.</div>
      </AuthShell>
    );

  async function checkPhone(f: FormData) {
    "use server";
    if (!(await validToken(token))) redirect(base);
    if (await tooManyAttempts("beitreten", 60)) redirect(`${base}?fehler=zuviele`);
    const phone = normalizePhone(String(f.get("phone") ?? ""));
    if (!phone) redirect(`${base}?fehler=ungueltig`);
    if (await pendingAccount(phone)) redirect(`${base}?nr=${encodeURIComponent(phone)}`);
    const [active] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.phone, phone));
    redirect(`${base}?fehler=${active ? "aktiv" : "unbekannt"}`);
  }

  async function setPassword(f: FormData) {
    "use server";
    if (!(await validToken(token))) redirect(base);
    const phone = normalizePhone(String(f.get("phone") ?? ""));
    const acc = phone && (await pendingAccount(phone));
    if (!acc) redirect(`${base}?fehler=unbekannt`);
    const pw = String(f.get("password") ?? "");
    if (pw.length < 8 || pw !== f.get("password2")) redirect(`${base}?nr=${encodeURIComponent(phone!)}&fehler=passwort`);
    await db.update(schema.users).set({ passwordHash: await hashPassword(pw), inviteTokenHash: null, inviteExpiresAt: null }).where(eq(schema.users.id, acc.id));
    await audit(acc.id, "konto_aktiviert", "user", acc.id);
    await createSession(acc.id);
    redirect("/einteilung");
  }

  const phone = sp.nr ? normalizePhone(sp.nr) : null;
  const acc = phone ? await pendingAccount(phone) : undefined;
  const err = sp.fehler ? MSG[sp.fehler] : undefined;

  return (
    <AuthShell title="Prinzen-Garde Köln" subtitle="Tanzmanagement · Anmeldung">
      {acc && phone ? (
        <form action={setPassword} className="space-y-4 p-6">
          <input type="hidden" name="phone" value={phone} />
          <p className="text-sm">
            Hallo <strong>{acc.firstName ?? acc.name ?? ""}</strong>! Deine Nummer {formatPhone(phone)} ist hinterlegt. Lege jetzt dein Passwort fest – danach meldest du dich immer mit
            Handynummer und Passwort an.
          </p>
          {err && <Notice tone={err.tone}>{err.text}</Notice>}
          <Field label="Passwort (mind. 8 Zeichen)">
            <input name="password" type="password" minLength={8} required autoComplete="new-password" className={inputClass} />
          </Field>
          <Field label="Passwort wiederholen">
            <input name="password2" type="password" minLength={8} required autoComplete="new-password" className={inputClass} />
          </Field>
          <Button className="w-full" size="lg">Konto aktivieren</Button>
        </form>
      ) : (
        <form action={checkPhone} className="space-y-4 p-6">
          <p className="text-sm">Gib deine Handynummer ein. Ist sie bei uns hinterlegt, wird dein Konto direkt verbunden und du musst nur noch ein Passwort festlegen.</p>
          {err && <Notice tone={err.tone}>{err.text}</Notice>}
          <Field label="Handynummer">
            <input name="phone" type="tel" inputMode="tel" required autoComplete="tel" placeholder="0170 1234567" className={inputClass} />
          </Field>
          <Button className="w-full" size="lg">Weiter</Button>
          <p className="text-center text-xs text-muted">
            Schon ein Konto? <Link href="/login" className="text-garde-700 underline">Anmelden</Link>
          </p>
          <p className="text-center text-xs text-muted">
            <Link href="/datenschutz" className="underline">Datenschutz</Link> · <Link href="/impressum" className="underline">Impressum</Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}
