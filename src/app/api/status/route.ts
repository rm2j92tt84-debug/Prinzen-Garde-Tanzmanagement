import { db } from "@/db";

export const dynamic = "force-dynamic";

/** Betriebsprüfung: erreicht der Server die Datenbank? Gibt nur Fehlercodes aus, keine Daten. */
export async function GET() {
  const started = Date.now();
  try {
    await db.raw().collection("appSettings").limit(1).get();
    return Response.json({ ok: true, datenbank: "erreichbar", ms: Date.now() - started }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const err = e as { code?: number | string; message?: string };
    const reason = String(err.message ?? "").split("\n")[0].replace(/projects\/[^/\s]+/g, "projects/…").slice(0, 200);
    return Response.json({ ok: false, code: err.code ?? null, grund: reason }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
