import { redirect } from "next/navigation";
import { timingSafeEqual } from "node:crypto";
import { db } from "@/db";
import { newUser } from "@/lib/users";
import { ensureBaseData } from "@/lib/maintenance";
import { fetchLegacy, importLegacy } from "@/lib/import";
import { tooManyAttempts } from "@/lib/ratelimit";
import { createSession, hashPassword } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { normalizePhone } from "@/lib/phone";
import { Button, Crest, Field, inputClass, Notice } from "@/components/ui";

// Muss bei jedem Aufruf frisch prüfen, ob es schon einen Admin gibt.
export const dynamic = "force-dynamic";

/** Gibt es schon ein aktives Admin-Konto? Dann ist die Einrichtung gesperrt. */
async function hasAdmin() {
  return (await db.find("users", { role: "admin" })).some((u) => !!u.passwordHash);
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
  const existing = await db.first("users", { phone });
  const passwordHash = await hashPassword(pw);
  const u = existing
    ? { ...existing, role: "admin" as const, passwordHash }
    : await db.insert("users", newUser({ phone, role: "admin", passwordHash }));
  if (existing) await db.update("users", existing.id, { role: "admin", passwordHash });
  await ensureBaseData();
  await audit(u.id, "erstes_admin_konto", "user", phone);
  await createSession(u.id);
  redirect("/einstellungen");
}

/** Umzug: alle Daten aus der bisherigen App übernehmen (nur solange es hier noch keinen Admin gibt). */
async function migrate(f: FormData) {
  "use server";
  if (await hasAdmin()) redirect("/login");
  if (await tooManyAttempts("umzug", 10)) redirect("/einrichtung?fehler=" + encodeURIComponent("Zu viele Versuche. Bitte später erneut."));
  const login = String(f.get("phone") ?? "");
  let target = "";
  try {
    const exp = await fetchLegacy(String(f.get("url") ?? ""), login, String(f.get("password") ?? ""));
    if (await hasAdmin()) redirect("/login");
    const r = await importLegacy(exp);
    const phone = normalizePhone(login);
    const me = phone ? await db.first("users", { phone }) : null;
    if (me) {
      await audit(me.id, "datenuebernahme", "settings", null, r);
      await createSession(me.id);
    }
    target = `/einteilung?msg=${encodeURIComponent(`Umzug abgeschlossen: ${r.dancers} Tänzer, ${r.users} Konten, ${r.days} Aufzugstage, ${r.assignments} Einteilungen und ${r.devices} Push-Geräte übernommen.`)}&tone=success`;
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e; // redirect() weiterreichen
    target = `/einrichtung?fehler=${encodeURIComponent((e as Error).message)}`;
  }
  redirect(target);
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
          <p className="text-sm text-gold-300">Daten übernehmen oder neu beginnen</p>
        </div>
        <div className="mb-4 overflow-hidden rounded-xl bg-white shadow-xl">
          <div className="gold-rule" />
          <form action={migrate} className="space-y-4 p-6">
            <h2 className="font-display text-lg font-bold text-garde-800">Umzug aus der bisherigen App</h2>
            <p className="text-sm text-muted">
              Übernimmt alle Tänzer, Konten (mit Passwörtern), Aufzugstage, Einteilungen und Push-Anmeldungen. Bitte mit deinem Admin-Zugang der bisherigen App bestätigen.
            </p>
            {sp.fehler && !["code", "eingabe"].includes(sp.fehler) && <Notice tone="error">{sp.fehler}</Notice>}
            <Field label="Adresse der bisherigen App">
              <input name="url" type="url" required defaultValue="https://prinzen-garde-tanzmanagement-qeu8.onrender.com" className={inputClass} />
            </Field>
            <Field label="Deine Handynummer (Admin)">
              <input name="phone" type="tel" inputMode="tel" required placeholder="0170 1234567" autoComplete="username" className={inputClass} />
            </Field>
            <Field label="Dein Passwort der bisherigen App">
              <input name="password" type="password" required autoComplete="current-password" className={inputClass} />
            </Field>
            <Button className="w-full">Daten übernehmen</Button>
            <p className="text-xs text-muted">Das kann bis zu einer Minute dauern, falls die bisherige App erst aufwachen muss.</p>
          </form>
        </div>
        <div className="overflow-hidden rounded-xl bg-white shadow-xl">
          <div className="gold-rule" />
          {!configured ? (
            <div className="p-6 text-sm text-muted">
              Neu beginnen ohne Datenübernahme ist nur mit einem Einrichtungscode möglich (Umgebungsvariable <code>SETUP_CODE</code>, mind. 12 Zeichen).
            </div>
          ) : (
            <form action={setup} className="space-y-4 p-6">
              <h2 className="font-display text-lg font-bold text-garde-800">Neu beginnen</h2>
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
