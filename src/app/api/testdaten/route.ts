import { timingSafeEqual } from "node:crypto";
import { db } from "@/db";
import { sha256 } from "@/lib/password";
import { tooManyAttempts } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

/**
 * NUR für den Live-Test vor dem Umzug: Demodaten anlegen bzw. alles löschen.
 * Funktioniert ausschließlich, solange TESTMODUS_SHA256 gesetzt ist (Prüfsumme des Testcodes,
 * der Code selbst steht nirgends im Projekt). Ohne diese Variable antwortet die Schnittstelle mit 404.
 */
export async function POST(req: Request) {
  const expected = process.env.TESTMODUS_SHA256 ?? "";
  if (expected.length !== 64) return new Response("Not Found", { status: 404 });
  if (await tooManyAttempts("testdaten", 10)) return new Response("Zu viele Versuche", { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { code?: string; aktion?: string };
  const a = Buffer.from(sha256(String(body.code ?? "")));
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return new Response("Verboten", { status: 403 });
  if (body.aktion === "loeschen") {
    await db.wipe();
    return Response.json({ ok: true, aktion: "alle Daten gelöscht" });
  }
  if (body.aktion === "demo") {
    const { seedDemo } = await import("@/lib/demo");
    await seedDemo();
    return Response.json({ ok: true, aktion: "Demodaten angelegt" });
  }
  return new Response("Unbekannte Aktion", { status: 400 });
}
