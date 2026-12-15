import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/db";

const COOKIE = "tm_session";
const SESSION_DAYS = 30;

import { sha256, newToken } from "@/lib/password";
export { sha256, newToken, hashPassword, verifyPassword } from "@/lib/password";

export type Role = "admin" | "vorstand" | "dancer";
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
  await db.insert(schema.authSessions).values({ id: sha256(token), userId, expiresAt });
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
  if (token) await db.delete(schema.authSessions).where(eq(schema.authSessions.id, sha256(token)));
  store.delete(COOKIE);
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({
      id: schema.users.id,
      email: schema.users.email,
      phone: schema.users.phone,
      name: schema.users.name,
      role: schema.users.role,
      dancerId: schema.users.dancerId,
      privacyVersion: schema.users.privacyVersion,
    })
    .from(schema.authSessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.authSessions.userId))
    .where(and(eq(schema.authSessions.id, sha256(token)), gt(schema.authSessions.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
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
  await db.update(schema.users).set({ passwordHash: null }).where(eq(schema.users.id, userId));
  await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
}
