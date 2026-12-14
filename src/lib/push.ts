import "server-only";
import * as webpush from "web-push";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";

let configured = false;
function configure() {
  if (configured) return true;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@example.org", pub, priv);
  configured = true;
  return true;
}

export type PushMessage = { notificationId: string; dancerId: string; title: string; body: string; url: string };

/**
 * Stellt Benachrichtigungen per Web-Push auf alle registrierten Geräte der Tänzer zu.
 * Abgelaufene Abos (404/410) werden entfernt. Liefert die Zahl der erreichten Tänzer.
 */
export async function sendPush(messages: PushMessage[]) {
  if (!messages.length || !configure()) return { reached: 0, failed: 0 };
  const users = await db
    .select({ userId: schema.users.id, dancerId: schema.users.dancerId })
    .from(schema.users)
    .where(inArray(schema.users.dancerId, [...new Set(messages.map((m) => m.dancerId))]));
  const subs = users.length
    ? await db.select().from(schema.pushSubscriptions).where(inArray(schema.pushSubscriptions.userId, users.map((u) => u.userId)))
    : [];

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
          if (code === 404 || code === 410) await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, s.id));
          else console.error("Push fehlgeschlagen", code, (e as Error).message);
        }
      }
      if (ok) {
        reached++;
        await db.update(schema.notifications).set({ pushedAt: new Date() }).where(eq(schema.notifications.id, m.notificationId));
      } else failed++;
    }),
  );
  return { reached, failed };
}
