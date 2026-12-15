import { db } from "@/db";

/** Protokolleintrag (wer hat wann was geändert). */
export async function audit(userId: string | null, action: string, entity: string, entityId: string | null, details?: unknown) {
  await db.insert("auditLog", { at: new Date(), userId, action, entity, entityId, details: details ?? null });
}
