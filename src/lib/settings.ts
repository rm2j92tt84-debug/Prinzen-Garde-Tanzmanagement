import { db, schema } from "@/db";

export type Settings = {
  /** Standard-Höchstzahl Tänze pro Person und Aufzug. */
  maxDancesPerParade: number;
};

const DEFAULTS: Settings = { maxDancesPerParade: 2 };

export async function getSettings(): Promise<Settings> {
  const rows = await db.select().from(schema.appSettings);
  const s: Record<string, unknown> = { ...DEFAULTS };
  for (const r of rows) s[r.key] = r.value;
  return s as Settings;
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  await db
    .insert(schema.appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value } });
}
