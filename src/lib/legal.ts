/** Fassung der Datenschutzhinweise. Erhöhen, wenn sich die Hinweise wesentlich ändern – dann wird erneut zugestimmt. */
export const PRIVACY_VERSION = 2;
export const PRIVACY_DATE = "15.12.2026";

/** Angaben des Vereins für Impressum und Datenschutzhinweise (pflegt ein Admin unter „Regeln & Admins“). */
export type Legal = {
  verein: string;
  strasse: string;
  ort: string;
  vertreten: string;
  register: string;
  email: string;
  telefon: string;
  /** Datenschutzbeauftragter bzw. Ansprechpartner für Datenschutz (optional). */
  datenschutz: string;
};

export const LEGAL_FIELDS: { key: keyof Legal; label: string; hint?: string; required?: boolean }[] = [
  { key: "verein", label: "Name des Vereins", required: true },
  { key: "strasse", label: "Straße und Hausnummer", required: true },
  { key: "ort", label: "PLZ und Ort", required: true },
  { key: "vertreten", label: "Vertreten durch (Vorstand nach § 26 BGB)", hint: "z. B. Präsident Max Mustermann", required: true },
  { key: "register", label: "Vereinsregister", hint: "z. B. Amtsgericht Köln, VR 1234" },
  { key: "email", label: "Kontakt-E-Mail für Datenschutzanfragen", required: true },
  { key: "telefon", label: "Telefon (optional)" },
  { key: "datenschutz", label: "Datenschutzbeauftragter (falls benannt)", hint: "Name und Kontakt – sonst leer lassen" },
];

export const DEFAULT_LEGAL: Legal = { verein: "Prinzen-Garde Köln 1906 e.V.", strasse: "", ort: "", vertreten: "", register: "", email: "", telefon: "", datenschutz: "" };

export const legalComplete = (l: Legal) => LEGAL_FIELDS.every((f) => !f.required || l[f.key].trim());
