import { redirect } from "next/navigation";
import { timingSafeEqual } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { createSession, hashPassword } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { normalizePhone } from "@/lib/phone";
import { Button, Crest, Field, inputClass, Notice } from "@/components/ui";

// Muss bei jedem Aufruf frisch prüfen, ob es schon einen Admin gibt.
export const dynamic = "force-dynamic";

/** Gibt es schon ein aktives Admin-Konto? Dann ist die Einrichtung gesperrt. */
async function hasAdmin() {
  const [a] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.role, "admin"), isNotNull(schema.users.passwordHash)))
    .limit(1);
  return !!a;
}

function codeMatches(input: string) {
  const expected = process.env.SETUP_CODE ?? "";
  if (expected.length < 12) return false; // ohne ausreichend langen Code keine Einrichtung
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function setup(f: FormData) {
  "use server";
  if (await hasAdmin()) redirect("/login");
  const phone = normalizePhone(String(f.get("phone") ?? ""));
  const pw = String(f.get("password") ?? "");
  if (!codeMatches(String(f.get("code") ?? ""))) redirect("/einrichtung?fehler=code");
  if (!phone || pw.length < 8 || pw !== f.get("password2")) redirect("/einrichtung?fehler=eingabe");
  const [u] = await db
    .insert(schema.users)
    .values({ phone, role: "admin", passwordHash: await hashPassword(pw) })
    .onConflictDoUpdate({ target: schema.users.phone, set: { role: "admin", passwordHash: await hashPassword(pw) } })
    .returning();
  await audit(u.id, "erstes_admin_konto", "user", phone);
  await createSession(u.id);
  redirect("/einstellungen");
}

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ fehler?: string }> }) {
  if (await hasAdmin()) redirect("/login");
  const sp = await searchParams;
  const configured = (process.env.SETUP_CODE ?? "").length >= 12;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-garde-800 to-garde-900 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center text-white">
          <Crest className="h-14 w-14" />
          <h1 className="mt-3 font-display text-xl font-bold">Ersteinrichtung</h1>
          <p className="text-sm text-gold-300">Erstes Admin-Konto anlegen</p>
        </div>
        <div className="overflow-hidden rounded-xl bg-white shadow-xl">
          <div className="gold-rule" />
          {!configured ? (
            <div className="p-6 text-sm">
              Auf dem Server ist kein Einrichtungscode hinterlegt. Bitte beim Hoster die Umgebungsvariable <code>SETUP_CODE</code> (mind. 12 Zeichen) setzen und neu veröffentlichen.
            </div>
          ) : (
            <form action={setup} className="space-y-4 p-6">
              {sp.fehler === "code" && <Notice tone="error">Der Einrichtungscode ist falsch.</Notice>}
              {sp.fehler === "eingabe" && <Notice tone="error">Bitte gültige Handynummer angeben; Passwörter müssen übereinstimmen und mind. 8 Zeichen haben.</Notice>}
              <Field label="Einrichtungscode" hint="Steht in der Datei mit den Zugangsdaten (SETUP_CODE).">
                <input name="code" required autoComplete="off" className={inputClass} />
              </Field>
              <Field label="Deine Handynummer">
                <input name="phone" type="tel" inputMode="tel" required placeholder="0170 1234567" className={inputClass} />
              </Field>
              <Field label="Passwort (mind. 8 Zeichen)">
                <input name="password" type="password" minLength={8} required className={inputClass} />
              </Field>
              <Field label="Passwort wiederholen">
                <input name="password2" type="password" minLength={8} required className={inputClass} />
              </Field>
              <Button className="w-full">Admin-Konto anlegen</Button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
