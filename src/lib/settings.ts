import { db, schema } from "@/db";
import { mergeRules, type PositionRules } from "@/lib/formations";
import { DEFAULT_SPECIAL, type Special } from "@/lib/allocation/engine";

export type MailSettings = {
  /** API-Schlüssel von Brevo (E-Mail-Versanddienst). Wird nie im Klartext angezeigt. */
  brevoApiKey?: string;
  senderEmail?: string;
  senderName?: string;
};

export type Settings = {
  /** Höchstzahl Tänze pro Person und Aufzugstag; null = keine Begrenzung (Standard).
   *  Neuer Schlüssel, damit der frühere Standardwert („maxDancesPerParade“ = 2) nicht mehr greift. */
  maxDancesPerDay: number | null;
  /** Welche Tanzgruppen welche Positionen tanzen dürfen. */
  positionRules: PositionRules;
  mail: MailSettings;
  /** Sonderregeln (Tiefschritte, Tanzerfahren), einzeln abschaltbar. */
  special: Special;
  /** Geheimer Teil des Gruppen-Anmeldelinks (/beitreten/…); neu erzeugen macht den alten ungültig. */
  joinToken: string | null;
};

export async function getSettings(): Promise<Settings> {
  const rows = await db.select().from(schema.appSettings);
  const s = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
  return {
    maxDancesPerDay: typeof s.maxDancesPerDay === "number" && s.maxDancesPerDay > 0 ? s.maxDancesPerDay : null,
    positionRules: mergeRules(s.positionRules),
    mail: (s.mail as MailSettings) ?? {},
    special: { ...DEFAULT_SPECIAL, ...((s.special as Partial<Special>) ?? {}) },
    joinToken: typeof s.joinToken === "string" ? s.joinToken : null,
  };
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  await db
    .insert(schema.appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value } });
}
