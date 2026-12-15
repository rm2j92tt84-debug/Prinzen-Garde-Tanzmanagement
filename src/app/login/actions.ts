"use server";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { createSession, destroySession, verifyPassword } from "@/lib/auth";
import { normalizePhone } from "@/lib/phone";
import { tooManyAttempts } from "@/lib/ratelimit";

/** Anmeldung mit Handynummer (oder bei alten Konten E-Mail) und Passwort. */
export async function login(formData: FormData) {
  const id = String(formData.get("login") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (await tooManyAttempts("login", 20)) redirect("/login?fehler=zuviele");
  const phone = id.includes("@") ? null : normalizePhone(id);
  const user = phone ? await db.first("users", { phone }) : id ? await db.first("users", { email: id.toLowerCase() }) : null;
  // Gleiche Antwort für unbekannte Nummer und falsches Passwort.
  if (!user?.passwordHash || !(await verifyPassword(password, user.passwordHash))) redirect("/login?fehler=1");
  await createSession(user.id);
  redirect("/einteilung");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
