import "server-only";
import { getSettings } from "@/lib/settings";

/**
 * E-Mail-Versand über Brevo (HTTP-API, Server in der EU).
 * Der Schlüssel kommt aus den Einstellungen der App oder der Umgebungsvariable BREVO_API_KEY.
 */
export async function mailConfig() {
  const { mail } = await getSettings();
  const apiKey = mail.brevoApiKey || process.env.BREVO_API_KEY || "";
  const senderEmail = mail.senderEmail || process.env.MAIL_FROM || "";
  return { apiKey, senderEmail, senderName: mail.senderName || "Prinzen-Garde Köln", ready: !!(apiKey && senderEmail) };
}

export type MailResult = { ok: true } | { ok: false; reason: string };

export async function sendMail(to: string, subject: string, text: string): Promise<MailResult> {
  const cfg = await mailConfig();
  if (!cfg.ready) return { ok: false, reason: "E-Mail-Versand ist noch nicht eingerichtet." };
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": cfg.apiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { email: cfg.senderEmail, name: cfg.senderName },
        to: [{ email: to }],
        subject,
        textContent: text,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return { ok: true };
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    return { ok: false, reason: `Versanddienst meldet: ${body.message ?? res.status}` };
  } catch (e) {
    return { ok: false, reason: `Versanddienst nicht erreichbar (${(e as Error).message}).` };
  }
}

export function inviteText(link: string, role: "admin" | "dancer") {
  const subject = role === "admin" ? "Einladung als Admin – Tanzmanagement Prinzen-Garde Köln" : "Deine Einladung zum Tanzmanagement der Prinzen-Garde Köln";
  const text = [
    "Hallo,",
    "",
    role === "admin"
      ? "du wurdest als Admin für das Tanzmanagement der Prinzen-Garde Köln eingeladen."
      : "du wurdest zum Tanzmanagement der Prinzen-Garde Köln eingeladen. Dort siehst du, wann und wo du tanzt, und bekommst Push-Nachrichten bei neuen Einteilungen.",
    "",
    "Über diesen Link legst du dein Passwort fest (14 Tage gültig):",
    link,
    "",
    "Tipp fürs Handy: Seite öffnen und „Zum Home-Bildschirm“ hinzufügen, dann funktionieren auch die Push-Nachrichten.",
    "",
    "Viele Grüße",
    "Prinzen-Garde Köln",
  ].join("\n");
  return { subject, text };
}
