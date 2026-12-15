import "server-only";
import { headers } from "next/headers";

const hits = new Map<string, number[]>();

/** Einfache Bremse gegen Durchprobieren (Anmeldung, Nummernabgleich): max. `limit` Versuche je IP in `windowMs`. */
export async function tooManyAttempts(scope: string, limit = 15, windowMs = 10 * 60_000) {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "?";
  const key = `${scope}|${ip}`;
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > windowMs) hits.delete(k);
  return list.length > limit;
}
