import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { Button, Crest, Field, inputClass, Notice } from "@/components/ui";
import { login } from "./actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ fehler?: string; ok?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const sp = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-garde-800 to-garde-900 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center text-white">
          <Crest className="h-16 w-16" />
          <h1 className="mt-3 font-display text-2xl font-bold">Prinzen-Garde Köln</h1>
          <p className="text-gold-300">Tanzmanagement</p>
        </div>
        <div className="overflow-hidden rounded-xl bg-white shadow-xl">
          <div className="gold-rule" />
          <form action={login} className="space-y-4 p-6">
            {sp.fehler && <Notice tone="error">E-Mail oder Passwort ist falsch.</Notice>}
            {sp.ok && <Notice tone="success">Dein Konto ist aktiviert. Bitte melde dich an.</Notice>}
            <Field label="E-Mail">
              <input name="email" type="email" required autoComplete="email" className={inputClass} />
            </Field>
            <Field label="Passwort">
              <input name="password" type="password" required autoComplete="current-password" className={inputClass} />
            </Field>
            <Button className="w-full" size="lg">Anmelden</Button>
          </form>
        </div>
        {process.env.SHOW_DEMO_HINT === "1" && (
          <p className="mt-4 text-center text-xs text-beige-300">Demo: admin@demo.local · max.becker@demo.local – Passwort demo1234</p>
        )}
      </div>
    </main>
  );
}
