import "server-only";
import { redirect } from "next/navigation";
import { requireUser } from "./auth";

/** Tänzerbereich: nur mit verknüpftem Tänzer-Datensatz. Admins ohne Tänzerprofil → Admin-Bereich. */
export async function requireDancer() {
  const u = await requireUser();
  if (!u.dancerId) redirect("/admin");
  return { ...u, dancerId: u.dancerId };
}
