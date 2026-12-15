import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, type Role } from "@/db";

const COOKIE = "tm_session";
const SESSION_DAYS = 30;

import { sha256, newToken } from "@/lib/password";
export { sha256, newToken, hashPassword, verifyPassword } from "@/lib/password";

export type { Role } from "@/db";
export type CurrentUser = {
  id: string;
  email: string | null;
  phone: string | null;
  name: string | null;
  role: Role;
  dancerId: string | null;
  privacyVersion: number;
};

export const ROLE_LABEL: Record<Role, string> = { admin: "Admin", vorstand: "Vorstand/Korpsstab", dancer: "Tänzer" };

export async function createSession(userId: string) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.set("authSessions", { id: sha256(token), userId, expiresAt });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) await db.delete("authSessions", sha256(token));
  store.delete(COOKIE);
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const session = await db.get("authSessions", sha256(token));
  if (!session || session.expiresAt <= new Date()) return null;
  const u = await db.get("users", session.userId);
  if (!u) return null;
  return { id: u.id, email: u.email, phone: u.phone, name: u.name, role: u.role, dancerId: u.dancerId, privacyVersion: u.privacyVersion ?? 0 };
}

export async function requireUser() {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return u;
}

/** Jede Admin-Seite und jede Admin-Aktion ruft dies auf – serverseitig erzwungen. */
export async function requireAdmin() {
  const u = await requireUser();
  if (u.role !== "admin") redirect("/einteilung");
  return u;
}

/** Admin oder Vorstand/Korpsstab: darf alles sehen (Vorstand nur lesen). */
export async function requireStaff() {
  const u = await requireUser();
  if (u.role !== "admin" && u.role !== "vorstand") redirect("/einteilung");
  return u;
}

/** Konto zurücksetzen: Passwort löschen und alle Sitzungen beenden – danach meldet sich die Person neu über den Gruppenlink an. */
export async function resetAccount(userId: string) {
  await db.update("users", userId, { passwordHash: null });
  await db.deleteWhere("authSessions", { userId });
}
