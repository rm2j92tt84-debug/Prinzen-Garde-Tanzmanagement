"use server";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { createSession, destroySession, verifyPassword } from "@/lib/auth";

export async function login(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  // Gleiche Antwort für unbekannte E-Mail und falsches Passwort.
  if (!user?.passwordHash || !(await verifyPassword(password, user.passwordHash))) redirect("/login?fehler=1");
  await createSession(user.id);
  redirect(user.role === "admin" ? "/admin" : "/start");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
