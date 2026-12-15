import "server-only";
import { db, type User } from "@/db";

/** Neues Konto mit Standardwerten. */
export function newUser(v: Partial<User> & Pick<User, "role">): Omit<User, "id"> {
  return {
    email: null,
    phone: null,
    name: null,
    passwordHash: null,
    dancerId: null,
    inviteTokenHash: null,
    inviteExpiresAt: null,
    createdAt: new Date(),
    privacyVersion: 0,
    privacyAcceptedAt: null,
    ...v,
  };
}

/** Konto löschen mit Sitzungen und Push-Geräten; Protokolleinträge bleiben ohne Personenbezug. */
export async function deleteUserCascade(userId: string) {
  const b = db.batch();
  const [sessions, subs, logs, pubs] = await Promise.all([
    db.find("authSessions", { userId }),
    db.find("pushSubscriptions", { userId }),
    db.find("auditLog", { userId }),
    db.find("publications", { createdBy: userId }),
  ]);
  sessions.forEach((r) => b.delete("authSessions", r.id));
  subs.forEach((r) => b.delete("pushSubscriptions", r.id));
  logs.forEach((r) => b.update("auditLog", r.id, { userId: null }));
  pubs.forEach((r) => b.update("publications", r.id, { createdBy: null }));
  b.delete("users", userId);
  await b.commit();
}
