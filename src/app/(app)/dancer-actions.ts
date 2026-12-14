"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser, hashPassword, verifyPassword } from "@/lib/auth";

export async function markAllRead() {
  const u = await requireUser();
  if (u.dancerId)
    await db
      .update(schema.notifications)
      .set({ readAt: new Date() })
      .where(and(eq(schema.notifications.dancerId, u.dancerId), isNull(schema.notifications.readAt)));
  revalidatePath("/", "layout");
}

export async function changePassword(f: FormData) {
  const u = await requireUser();
  const [row] = await db.select().from(schema.users).where(eq(schema.users.id, u.id));
  const current = String(f.get("current") ?? "");
  const next = String(f.get("next") ?? "");
  if (!row.passwordHash || !(await verifyPassword(current, row.passwordHash))) redirect("/profil?msg=Aktuelles%20Passwort%20ist%20falsch.&tone=error");
  if (next.length < 8) redirect("/profil?msg=Das%20neue%20Passwort%20braucht%20mindestens%208%20Zeichen.&tone=error");
  await db.update(schema.users).set({ passwordHash: await hashPassword(next) }).where(eq(schema.users.id, u.id));
  redirect("/profil?msg=Passwort%20ge%C3%A4ndert.&tone=success");
}
