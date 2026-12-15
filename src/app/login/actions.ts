"use server";
import { redirect } from "next/navigation";
import { db } from "@/db";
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
  const user = phone ? await db.first("users", { phone }) : id ? await db.first("users", { email: id.toLowerCase() }) : null;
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
