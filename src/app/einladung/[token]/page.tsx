import { redirect } from "next/navigation";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/db";
import { hashPassword, sha256 } from "@/lib/password";
import { Button, Crest, Field, inputClass, Notice } from "@/components/ui";

async function findInvite(token: string) {
  const [u] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.inviteTokenHash, sha256(token)), gt(schema.users.inviteExpiresAt, new Date())))
    .limit(1);
  return u;
}

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ fehler?: string }>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const user = await findInvite(token);

  async function activate(formData: FormData) {
    "use server";
    const u = await findInvite(token);
    if (!u) redirect(`/einladung/${token}`);
    const pw = String(formData.get("password") ?? "");
    if (pw.length < 8 || pw !== formData.get("password2")) redirect(`/einladung/${token}?fehler=1`);
    await db
      .update(schema.users)
      .set({ passwordHash: await hashPassword(pw), inviteTokenHash: null, inviteExpiresAt: null })
      .where(eq(schema.users.id, u.id));
    redirect("/login?ok=1");
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-garde-800 to-garde-900 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-white">
          <Crest className="h-14 w-14" />
          <h1 className="mt-3 font-display text-xl font-bold">Konto aktivieren</h1>
        </div>
        <div className="overflow-hidden rounded-xl bg-white shadow-xl">
          <div className="gold-rule" />
          {user ? (
            <form action={activate} className="space-y-4 p-6">
              <p className="text-sm text-muted">Für {user.email}</p>
              {sp.fehler && <Notice tone="error">Passwörter stimmen nicht überein oder sind kürzer als 8 Zeichen.</Notice>}
              <Field label="Neues Passwort">
                <input name="password" type="password" minLength={8} required className={inputClass} />
              </Field>
              <Field label="Passwort wiederholen">
                <input name="password2" type="password" minLength={8} required className={inputClass} />
              </Field>
              <Button className="w-full">Konto aktivieren</Button>
            </form>
          ) : (
            <div className="p-6 text-sm">Dieser Einladungslink ist ungültig oder abgelaufen. Bitte wende dich an einen Admin.</div>
          )}
        </div>
      </div>
    </main>
  );
}
