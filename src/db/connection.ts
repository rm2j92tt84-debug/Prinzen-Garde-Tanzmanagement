import type { PoolConfig } from "pg";

/**
 * Verbindungs-Einstellungen: lokal und im internen Netz des Hosters (z. B. Render,
 * Hostname ohne Punkt) ohne SSL, sonst (z. B. Supabase) mit SSL.
 * Supabase signiert seine Zertifikate mit einer eigenen CA, die Node nicht kennt;
 * die Verbindung ist verschlüsselt, das Zertifikat wird aber nicht gegen eine CA geprüft.
 */
export function poolConfig(max = 5): PoolConfig {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL ist nicht gesetzt.");
  const url = new URL(raw);
  const local =
    ["localhost", "127.0.0.1"].includes(url.hostname) ||
    !url.hostname.includes(".") ||
    url.searchParams.get("sslmode") === "disable";
  // sslmode aus der URL würde die SSL-Einstellung unten überschreiben.
  url.searchParams.delete("sslmode");
  return {
    connectionString: url.toString(),
    max,
    ssl: local ? false : { rejectUnauthorized: false },
  };
}
