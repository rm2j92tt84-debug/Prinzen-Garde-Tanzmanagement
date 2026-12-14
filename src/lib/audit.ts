import { db, schema, type Tx } from "@/db";

export async function audit(
  userId: string | null,
  action: string,
  entity: string,
  entityId: string | null,
  details?: unknown,
  tx?: Tx,
) {
  await (tx ?? db).insert(schema.auditLog).values({
    userId,
    action,
    entity,
    entityId,
    details: (details ?? null) as object | null,
  });
}
