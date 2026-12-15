"use server";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { createSession, destroySession, verifyPassword } from "@/lib/auth";
import { normalizePhone } from "@/lib/phone";
import { failuresBlocked, registerFailure } from "@/lib/ratelimit";

/** Anmeldung mit Handynummer (oder bei alten Konten E-Mail) und Passwort. */
export async function login(formData: FormData) {
  const id = String(formData.get("login") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const phone = id.includes("@") ? null : normalizePhone(id);
  const who = phone ?? id.toLowerCase();
  if (await failuresBlocked("login", who)) redirect("/login?fehler=zuviele");
  const where = phone ? eq(schema.users.phone, phone) : eq(schema.users.email, id.toLowerCase());
  const [user] = await db.select().from(schema.users).where(where).limit(1);
  // Gleiche Antwort für unbekannte Nummer und falsches Passwort.
  if (!user?.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
    await registerFailure("login", who);
    redirect("/login?fehler=1");
  }
  await createSession(user.id);
  redirect("/einteilung");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
