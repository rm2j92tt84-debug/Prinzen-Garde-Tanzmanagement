import "server-only";
import { headers } from "next/headers";

/**
 * Öffentliche Adresse der App für Links (Einladungen, Mails).
 * Reihenfolge: APP_URL → RENDER_EXTERNAL_URL (setzt Render automatisch) → weitergeleiteter Host → Host.
 * Hinter dem Render-Proxy ist der Host-Header intern (localhost), daher nie blind nehmen.
 */
export async function appOrigin() {
  const fixed = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
  if (fixed) return fixed.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto")?.split(",")[0] ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
