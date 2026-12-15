import "server-only";
import * as webpush from "web-push";
import { db } from "@/db";

/** Apple (iPhone) lehnt Push mit ungültigem VAPID-Absender ab (403 BadJwtToken). Daher prüfen und notfalls die App-Adresse nehmen. */
export function vapidSubject() {
  const s = process.env.VAPID_SUBJECT?.trim() ?? "";
  if (/^mailto:[^@\s<>]+@[^@\s<>]+\.[a-z]{2,}$/i.test(s) || /^https:\/\/[^\s]+\.[a-z]{2,}/i.test(s)) return s;
  const url = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
  return url?.startsWith("https://") ? url.replace(/\/+$/, "") : "https://prinzen-garde-koeln.de";
}

type Vapid = { publicKey: string; privateKey: string };
let cached: Vapid | null = null;

/**
 * Push-Schlüsselpaar (VAPID). Reihenfolge: Umgebungsvariablen (z. B. Render) → geschützt in der Datenbank
 * (Firebase; nur der Server liest sie) → beim allerersten Start neu erzeugen und speichern.
 * Bei der Datenübernahme wird das bisherige Paar übernommen, damit alle Geräte-Anmeldungen gültig bleiben.
 */
export async function getVapid(): Promise<Vapid> {
  if (cached) return cached;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (pub && priv) return (cached = { publicKey: pub, privateKey: priv });
  const stored = (await db.get("appSettings", "vapid"))?.value as Vapid | undefined;
  if (stored?.publicKey && stored.privateKey) return (cached = stored);
  const fresh = webpush.generateVAPIDKeys();
  await db.set("appSettings", { id: "vapid", value: fresh });
  return (cached = fresh);
}

/** Nach der Datenübernahme: zwischengespeicherte Schlüssel verwerfen. */
export function resetVapidCache() {
  cached = null;
}

async function configure() {
  const v = await getVapid();
  webpush.setVapidDetails(vapidSubject(), v.publicKey, v.privateKey);
  return true;
}

export type PushMessage = { notificationId: string; dancerId: string; title: string; body: string; url: string };

/**
 * Stellt Benachrichtigungen per Web-Push auf alle registrierten Geräte der Tänzer zu.
 * Abgelaufene Abos (404/410) werden entfernt. Liefert die Zahl der erreichten Tänzer.
 */
export async function sendPush(messages: PushMessage[]) {
  if (!messages.length || !(await configure())) return { reached: 0, failed: 0 };
  const users = (await db.find("users", { dancerId: { in: messages.map((m) => m.dancerId) } })).map((u) => ({ userId: u.id, dancerId: u.dancerId }));
  const subs = await db.find("pushSubscriptions", { userId: { in: users.map((u) => u.userId) } });

  let reached = 0;
  let failed = 0;
  await Promise.all(
    messages.map(async (m) => {
      const userIds = users.filter((u) => u.dancerId === m.dancerId).map((u) => u.userId);
      const mine = subs.filter((s) => userIds.includes(s.userId));
      let ok = false;
      for (const s of mine) {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title: m.title, body: m.body, url: m.url }),
            { TTL: 60 * 60 * 24, urgency: "high" },
          );
          ok = true;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await db.delete("pushSubscriptions", s.id);
          else console.error("Push fehlgeschlagen", code, (e as { body?: string }).body ?? (e as Error).message);
        }
      }
      if (ok) {
        reached++;
        await db.update("notifications", m.notificationId, { pushedAt: new Date() });
      } else failed++;
    }),
  );
  return { reached, failed };
}

/** Push an bestimmte Konten (z. B. Admins bei neuer Abmeldung) – ohne Eintrag in den Tänzer-Benachrichtigungen. */
export async function sendPushToUsers(userIds: string[], msg: { title: string; body: string; url: string }) {
  if (!userIds.length || !(await configure())) return 0;
  const subs = await db.find("pushSubscriptions", { userId: { in: userIds } });
  let ok = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 60 * 60 * 24, urgency: "high" });
        ok++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.delete("pushSubscriptions", s.id);
      }
    }),
  );
  return ok;
}

