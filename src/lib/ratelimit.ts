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

/** Nur Fehlversuche zählen (z. B. falsches Passwort) – erfolgreiche Anmeldungen bremsen niemanden aus. */
async function ipOf() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "?";
}
const fails = new Map<string, number[]>();
const recent = (k: string, windowMs: number) => (fails.get(k) ?? []).filter((t) => Date.now() - t < windowMs);

/** Gesperrt, wenn für diese Kennung (z. B. Handynummer) bzw. dieses Netz zu viele Fehlversuche vorliegen. */
export async function failuresBlocked(scope: string, id: string, perId = 8, perIp = 60, windowMs = 15 * 60_000) {
  const ip = await ipOf();
  return recent(`${scope}|id|${id}`, windowMs).length >= perId || recent(`${scope}|ip|${ip}`, windowMs).length >= perIp;
}

export async function registerFailure(scope: string, id: string, windowMs = 15 * 60_000) {
  const ip = await ipOf();
  for (const k of [`${scope}|id|${id}`, `${scope}|ip|${ip}`]) fails.set(k, [...recent(k, windowMs), Date.now()]);
  if (fails.size > 5000) for (const [k, v] of fails) if (!v.length || Date.now() - v[v.length - 1] > windowMs) fails.delete(k);
}
