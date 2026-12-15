"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, eq, gte, inArray, lte, notInArray, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireAdmin, requireUser, hashPassword, verifyPassword, newToken, sha256 } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { ensureDayParade, getDances, loadDay, markChanged, publishDay, runAllocation } from "@/lib/days";
import { getSettings, setSetting } from "@/lib/settings";
import { GROUPS, GROUP_KEYS, KORPS, FORMATIONS, activeVariant, effectiveGroup, positionOf, type Group, type PositionRules } from "@/lib/formations";
import { needsErfahren } from "@/lib/allocation/engine";
import { inviteText, sendMail } from "@/lib/mail";
import { matchNames, splitNames, type NameMatch } from "@/lib/names";

type Tone = "success" | "error" | "warn";

/** Zurück zur Seite mit einer Meldung. */
function back(path: string, msg?: string, tone: Tone = "success"): never {
  revalidatePath("/", "layout");
  if (!msg) redirect(path);
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}msg=${encodeURIComponent(msg)}&tone=${tone}`);
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Nur interne Rücksprungziele zulassen. */
const safeReturn = (f: FormData, fallback: string) => {
  const r = str(f, "returnTo");
  return r.startsWith("/") && !r.startsWith("//") ? r : fallback;
};

/* ================================================================== */
/* Einteilung: manuelle Änderungen (werden sofort veröffentlicht)      */
/* ================================================================== */

/** Prüft, ob eine Person eine Position laut Regeln tanzen darf. */
async function checkPosition(dayId: string, danceId: number, positionKey: string, dancerId: string) {
  const loaded = await loadDay(dayId);
  if (!loaded) return { error: "Aufzugstag nicht gefunden." } as const;
  const parade = loaded.parades[0];
  const dance = (await getDances()).find((d) => d.id === danceId);
  const pos = dance && positionOf(dance.key, positionKey);
  if (!dance || !pos) return { error: "Position nicht gefunden." } as const;
  const [d] = await db.select().from(schema.dancers).where(eq(schema.dancers.id, dancerId));
  if (!d) return { error: "Person nicht gefunden." } as const;
  const [elig] = await db
    .select()
    .from(schema.dancerDances)
    .where(and(eq(schema.dancerDances.dancerId, dancerId), eq(schema.dancerDances.danceId, danceId)));
  if (!elig) return { error: "Diese Person ist für diesen Tanz nicht berechtigt." } as const;
  if (!parade.present.includes(dancerId)) return { error: "Diese Person ist an diesem Tag nicht anwesend." } as const;
  const group = effectiveGroup(d.korps, d.dancesAs);
  const { positionRules } = await getSettings();
  if (!group || !(positionRules[dance.key]?.[pos.role] ?? []).includes(group))
    return { error: `${pos.label} darf laut Regeln nicht von ${group ? GROUPS[group] : "dieser Person"} getanzt werden.` } as const;
  const { special } = await getSettings();
  if (special.tiefschritt && pos.tiefschritt && !d.tiefschritt) return { error: "Diese Position erfordert Tiefschritte." } as const;
  // Führungsposition? Hängt von der Besetzung ab, die nach der Änderung vorliegt.
  const filled = new Set(parade.assignments.filter((a) => a.danceId === danceId && a.position && a.dancerId !== dancerId).map((a) => a.position!));
  filled.add(positionKey);
  const v = activeVariant(FORMATIONS[dance.key], filled);
  if (needsErfahren(dance.key, v, positionKey, special) && !d.erfahren)
    return { error: `${pos.label} ist eine Führungsposition – nur für Tanzerfahrene.` } as const;
  return { parade, pos } as const;
}

async function publishAfterEdit(dayId: string, userId: string) {
  const r = await publishDay(dayId, userId, true);
  return r.ok && r.notified ? ` ${r.notified} Tänzer benachrichtigt.` : "";
}

/** Person auf eine Position setzen. War sie schon in diesem Tanz, wechselt sie die Position. */
export async function setPosition(dayId: string, danceId: number, positionKey: string, f: FormData) {
  const user = await requireAdmin();
  const path = safeReturn(f, "/einteilung");
  const dancerId = str(f, "dancerId");
  if (!dancerId) back(path, "Bitte eine Person auswählen.", "error");
  const c = await checkPosition(dayId, danceId, positionKey, dancerId);
  if ("error" in c) back(path, c.error, "error");
  await db.transaction(async (tx) => {
    // Position freimachen und die Person aus einer anderen Position dieses Tanzes nehmen.
    await tx
      .delete(schema.assignments)
      .where(
        and(
          eq(schema.assignments.paradeId, c.parade.id),
          eq(schema.assignments.danceId, danceId),
          or(eq(schema.assignments.position, positionKey), eq(schema.assignments.dancerId, dancerId)),
        ),
      );
    // Manuelle Einträge sind gesperrt: eine erneute Einteilung überschreibt sie nicht.
    await tx.insert(schema.assignments).values({ paradeId: c.parade.id, danceId, dancerId, position: positionKey, locked: true, source: "manual" });
    await markChanged(dayId, tx);
  });
  await audit(user.id, "position_gesetzt", "assignment", c.parade.id, { danceId, position: positionKey, dancerId });
  back(path, `${c.pos.label} besetzt.` + (await publishAfterEdit(dayId, user.id)));
}

export async function clearPosition(dayId: string, danceId: number, positionKey: string, f: FormData) {
  const user = await requireAdmin();
  const path = safeReturn(f, "/einteilung");
  const loaded = await loadDay(dayId);
  if (!loaded) back(path, "Aufzugstag nicht gefunden.", "error");
  const parade = loaded.parades[0];
  await db
    .delete(schema.assignments)
    .where(and(eq(schema.assignments.paradeId, parade.id), eq(schema.assignments.danceId, danceId), eq(schema.assignments.position, positionKey)));
  await markChanged(dayId);
  await audit(user.id, "position_geleert", "assignment", parade.id, { danceId, position: positionKey });
  back(path, "Position geleert." + (await publishAfterEdit(dayId, user.id)));
}

/* ================================================================== */
/* Anwesenheit → automatische Einteilung → Veröffentlichung → Push     */
/* ================================================================== */

export async function matchAttendanceText(text: string): Promise<NameMatch[]> {
  await requireAdmin();
  const dancers = await db
    .select({ id: schema.dancers.id, firstName: schema.dancers.firstName, lastName: schema.dancers.lastName })
    .from(schema.dancers)
    .where(eq(schema.dancers.active, true));
  return matchNames(splitNames(text), dancers);
}

export async function confirmAttendanceAndAssign(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const ids = [...new Set(f.getAll("present").map(String))];
  const path = `/einstellungen/anwesenheit?tag=${dayId}`;
  const loaded = await loadDay(dayId);
  if (!loaded) back("/einstellungen/anwesenheit", "Aufzugstag nicht gefunden.", "error");
  if (!ids.length) back(path, "Bitte mindestens eine anwesende Person auswählen.", "error");

  await db.transaction(async (tx) => {
    await tx.delete(schema.dayAttendance).where(eq(schema.dayAttendance.dayId, dayId));
    await tx.insert(schema.dayAttendance).values(ids.map((dancerId) => ({ dayId, dancerId })));
    await tx.update(schema.paradeDays).set({ attendanceConfirmedAt: new Date() }).where(eq(schema.paradeDays.id, dayId));
    // Wer nicht (mehr) da ist, fliegt aus der Einteilung – auch aus manuellen Einträgen.
    await tx
      .delete(schema.assignments)
      .where(and(inArray(schema.assignments.paradeId, loaded.parades.map((p) => p.id)), notInArray(schema.assignments.dancerId, ids)));
  });
  await audit(user.id, "anwesenheit_bestätigt", "parade_day", dayId, { anzahl: ids.length });

  const run = await runAllocation(dayId, user.id);
  const pub = await publishDay(dayId, user.id, true);

  const dances = await getDances();
  const missing = new Map<string, string>();
  for (const s of run.shortages)
    missing.set(dances.find((d) => d.id === s.danceId)!.name, s.positions.slice(0, 4).join(", ") + (s.positions.length > 4 ? " …" : ""));
  let msg = `Einteilung erstellt und veröffentlicht. ${pub.ok ? pub.notified : 0} Tänzer benachrichtigt`;
  if (pub.ok && pub.pushed < pub.notified)
    msg += pub.pushed ? ` (${pub.pushed} per Push, ${pub.notified - pub.pushed} haben Push noch nicht aktiviert).` : " (Push hat noch niemand aktiviert).";
  else msg += ".";
  if (missing.size)
    msg += ` Achtung, fällt mangels passender Tänzer aus: ${[...missing].map(([n, m]) => `${n} (nicht besetzbar: ${m})`).join("; ")}.`;
  back(`/einteilung?tag=${dayId}`, msg, missing.size ? "warn" : "success");
}

/* ================================================================== */
/* Aufzugstage                                                         */
/* ================================================================== */

async function seasonFor(date: string) {
  const [s] = await db
    .select()
    .from(schema.seasons)
    .where(and(lte(schema.seasons.startsOn, date), gte(schema.seasons.endsOn, date)))
    .limit(1);
  if (s) return s;
  const d = new Date(`${date}T12:00:00`);
  const y = d.getMonth() >= 10 ? d.getFullYear() : d.getFullYear() - 1;
  const [created] = await db
    .insert(schema.seasons)
    .values({ name: `Session ${y}/${String(y + 1).slice(2)}`, startsOn: `${y}-11-01`, endsOn: `${y + 1}-10-31` })
    .returning();
  return created;
}

export async function createDay(f: FormData) {
  const user = await requireAdmin();
  const date = str(f, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) back("/einstellungen/tage", "Bitte ein gültiges Datum wählen.", "error");
  const season = await seasonFor(date);
  const [day] = await db.insert(schema.paradeDays).values({ seasonId: season.id, date, title: str(f, "title") || null }).returning();
  await ensureDayParade(day.id);
  await audit(user.id, "angelegt", "parade_day", day.id, { date });
  back("/einstellungen/tage", `Aufzugstag ${date.split("-").reverse().join(".")} angelegt.`);
}

export async function updateDay(dayId: string, f: FormData) {
  const user = await requireAdmin();
  const date = str(f, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) back(`/einstellungen/tage/${dayId}`, "Bitte ein gültiges Datum wählen.", "error");
  await db.update(schema.paradeDays).set({ date, title: str(f, "title") || null }).where(eq(schema.paradeDays.id, dayId));
  await audit(user.id, "bearbeitet", "parade_day", dayId, { date });
  back(`/einstellungen/tage/${dayId}`, "Gespeichert.");
}

export async function deleteDay(dayId: string) {
  const user = await requireAdmin();
  await db.delete(schema.paradeDays).where(eq(schema.paradeDays.id, dayId));
  await audit(user.id, "gelöscht", "parade_day", dayId);
  back("/einstellungen/tage", "Aufzugstag gelöscht.");
}

/* ================================================================== */
/* Tänzer                                                              */
/* ================================================================== */

function dancerValues(f: FormData) {
  const firstName = str(f, "firstName");
  const lastName = str(f, "lastName");
  if (!firstName || !lastName) return null;
  const max = str(f, "maxDancesPerParade");
  const korps = str(f, "korps");
  const dancesAs = str(f, "dancesAs");
  return {
    firstName,
    lastName,
    korps: korps in KORPS ? korps : null,
    dancesAs: dancesAs === "none" || dancesAs in GROUPS ? dancesAs : null,
    tiefschritt: f.get("tiefschritt") !== null,
    erfahren: f.get("erfahren") !== null,
    restrictions: str(f, "restrictions") || null,
    maxDancesPerParade: max ? Math.max(1, Number(max)) : null,
    active: f.get("active") !== null,
  };
}

export async function createDancer(f: FormData) {
  const user = await requireAdmin();
  const v = dancerValues(f);
  if (!v) back("/einstellungen/taenzer/neu", "Vor- und Nachname sind Pflicht.", "error");
  const [d] = await db.insert(schema.dancers).values({ ...v, active: true }).returning();
  const danceIds = f.getAll("dances").map(Number);
  if (danceIds.length) await db.insert(schema.dancerDances).values(danceIds.map((danceId) => ({ dancerId: d.id, danceId })));
  await audit(user.id, "angelegt", "dancer", d.id);
  back(`/einstellungen/taenzer/${d.id}`, "Tänzer angelegt. Jetzt optional ein Konto anlegen, damit die Person die App nutzen kann.");
}

export async function updateDancer(dancerId: string, f: FormData) {
  const user = await requireAdmin();
  const v = dancerValues(f);
  if (!v) back(`/einstellungen/taenzer/${dancerId}`, "Vor- und Nachname sind Pflicht.", "error");
  const danceIds = f.getAll("dances").map(Number);
  await db.transaction(async (tx) => {
    await tx.update(schema.dancers).set(v).where(eq(schema.dancers.id, dancerId));
    await tx.delete(schema.dancerDances).where(eq(schema.dancerDances.dancerId, dancerId));
    if (danceIds.length) await tx.insert(schema.dancerDances).values(danceIds.map((danceId) => ({ dancerId, danceId })));
  });
  await audit(user.id, "bearbeitet", "dancer", dancerId, { tänze: danceIds });
  back(`/einstellungen/taenzer/${dancerId}`, "Gespeichert.");
}

export async function deleteDancer(dancerId: string) {
  const user = await requireAdmin();
  await db.delete(schema.dancers).where(eq(schema.dancers.id, dancerId));
  await audit(user.id, "gelöscht", "dancer", dancerId);
  back("/einstellungen/taenzer", "Tänzer gelöscht.");
}

export async function inviteUser(f: FormData) {
  const admin = await requireAdmin();
  const email = str(f, "email").toLowerCase();
  const dancerId = str(f, "dancerId") || null;
  const role = f.get("role") === "admin" ? "admin" : "dancer";
  const path = dancerId ? `/einstellungen/taenzer/${dancerId}` : "/einstellungen/regeln";
  if (!z.string().email().safeParse(email).success) back(path, "Bitte eine gültige E-Mail-Adresse angeben.", "error");
  const token = newToken();
  const values = { inviteTokenHash: sha256(token), inviteExpiresAt: new Date(Date.now() + 14 * 86400_000) };
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (existing) {
    if (dancerId && existing.dancerId && existing.dancerId !== dancerId) back(path, "Diese E-Mail gehört bereits zu einem anderen Tänzer.", "error");
    await db.update(schema.users).set({ ...values, dancerId: dancerId ?? existing.dancerId }).where(eq(schema.users.id, existing.id));
  } else {
    await db.insert(schema.users).values({ email, role, dancerId, ...values });
  }
  const h = await headers();
  const link = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}/einladung/${token}`;
  const { subject, text } = inviteText(link, existing?.role === "admin" ? "admin" : role);
  const mail = await sendMail(email, subject, text);
  await audit(admin.id, "eingeladen", "user", email, { role, mail: mail.ok });
  const q = `einladung=${token}&an=${encodeURIComponent(email)}`;
  if (mail.ok) back(`${path}?${q}`, `Einladung per E-Mail an ${email} verschickt (14 Tage gültig).`);
  back(
    `${path}?${q}`,
    `Einladung erstellt, aber nicht automatisch verschickt: ${mail.reason} Du kannst sie unten per E-Mail-Programm oder WhatsApp weitergeben.`,
    "warn",
  );
}

/* ================================================================== */
/* Regeln                                                              */
/* ================================================================== */

export async function saveSettings(f: FormData) {
  const user = await requireAdmin();
  const max = Math.max(1, Math.min(5, Number(f.get("maxDancesPerParade")) || 2));
  await setSetting("maxDancesPerParade", max);
  const rules: PositionRules = {};
  for (const fm of Object.values(FORMATIONS)) {
    rules[fm.danceKey] = {};
    for (const r of fm.roles)
      rules[fm.danceKey][r.key] = GROUP_KEYS.filter((g) => f.get(`rule|${fm.danceKey}|${r.key}|${g}`) !== null) as Group[];
  }
  await setSetting("positionRules", rules);
  await setSetting("special", {
    tiefschritt: f.get("special_tiefschritt") !== null,
    erfahrenExerzieren: f.get("special_erfahrenExerzieren") !== null,
    erfahrenGarde: f.get("special_erfahrenGarde") !== null,
  });
  await db.delete(schema.danceConflicts);
  const pairs = f.getAll("conflict").map(String);
  if (pairs.length)
    await db.insert(schema.danceConflicts).values(
      pairs.map((p) => {
        const [a, b] = p.split("-").map(Number);
        return { danceA: a, danceB: b };
      }),
    );
  await audit(user.id, "einstellungen", "settings", null, { max, pairs, rules });
  back("/einstellungen/regeln", "Regeln gespeichert. Sie gelten ab der nächsten Einteilung.");
}

export async function saveMailSettings(f: FormData) {
  const user = await requireAdmin();
  const { mail } = await getSettings();
  const key = str(f, "brevoApiKey");
  const senderEmail = str(f, "senderEmail").toLowerCase();
  if (senderEmail && !z.string().email().safeParse(senderEmail).success)
    back("/einstellungen/regeln", "Bitte eine gültige Absender-Adresse angeben.", "error");
  await setSetting("mail", {
    brevoApiKey: f.get("removeKey") !== null ? "" : key || mail.brevoApiKey || "",
    senderEmail,
    senderName: str(f, "senderName") || "Prinzen-Garde Köln",
  });
  await audit(user.id, "email_einstellungen", "settings", null, { absender: senderEmail, schluessel_neu: !!key });
  if (f.get("test") !== null) {
    const r = await sendMail(user.email, "Testnachricht Tanzmanagement", "Der E-Mail-Versand funktioniert.");
    back("/einstellungen/regeln", r.ok ? `Gespeichert. Test-E-Mail an ${user.email} verschickt.` : `Gespeichert, aber der Test schlug fehl: ${r.reason}`, r.ok ? "success" : "error");
  }
  back("/einstellungen/regeln", "E-Mail-Einstellungen gespeichert.");
}

/** Tänzer können selbst angeben, ob sie Tiefschritte können. */
export async function saveMyTiefschritt(f: FormData) {
  const u = await requireUser();
  if (!u.dancerId) back("/einstellungen/profil", "Dieses Konto ist keinem Tänzer zugeordnet.", "error");
  const value = f.get("tiefschritt") !== null;
  await db.update(schema.dancers).set({ tiefschritt: value }).where(eq(schema.dancers.id, u.dancerId));
  await audit(u.id, "tiefschritt", "dancer", u.dancerId, { value });
  back("/einstellungen/profil", value ? "Gespeichert: Du kannst Tiefschritte." : "Gespeichert: Keine Tiefschritte.");
}

/** Admin verknüpft das eigene Konto mit einem Tänzer (damit auch Admins ihre Einteilung + Push bekommen). */
export async function linkMyDancer(f: FormData) {
  const u = await requireAdmin();
  const dancerId = str(f, "dancerId");
  if (dancerId) {
    const [other] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.dancerId, dancerId));
    if (other && other.id !== u.id) back("/einstellungen/profil", "Diese Person hat bereits ein eigenes Konto.", "error");
  }
  await db.update(schema.users).set({ dancerId: dancerId || null }).where(eq(schema.users.id, u.id));
  await audit(u.id, "konto_verknuepft", "user", u.id, { dancerId: dancerId || null });
  back("/einstellungen/profil", dancerId ? "Dein Konto ist jetzt mit deinem Tänzer verknüpft." : "Verknüpfung entfernt.");
}

/* ================================================================== */
/* Für alle: Passwort & Push                                           */
/* ================================================================== */

export async function changePassword(f: FormData) {
  const u = await requireUser();
  const [row] = await db.select().from(schema.users).where(eq(schema.users.id, u.id));
  if (!row.passwordHash || !(await verifyPassword(str(f, "current"), row.passwordHash)))
    back("/einstellungen/profil", "Aktuelles Passwort ist falsch.", "error");
  const next = String(f.get("next") ?? "");
  if (next.length < 8) back("/einstellungen/profil", "Das neue Passwort braucht mindestens 8 Zeichen.", "error");
  await db.update(schema.users).set({ passwordHash: await hashPassword(next) }).where(eq(schema.users.id, u.id));
  back("/einstellungen/profil", "Passwort geändert.");
}

const subSchema = z.object({ endpoint: z.string().url(), keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }) });

export async function savePushSubscription(sub: unknown) {
  const u = await requireUser();
  const s = subSchema.parse(sub);
  await db
    .insert(schema.pushSubscriptions)
    .values({ userId: u.id, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth })
    .onConflictDoUpdate({ target: schema.pushSubscriptions.endpoint, set: { userId: u.id, p256dh: s.keys.p256dh, auth: s.keys.auth } });
  return { ok: true };
}

export async function removePushSubscription(endpoint: string) {
  const u = await requireUser();
  await db
    .delete(schema.pushSubscriptions)
    .where(and(eq(schema.pushSubscriptions.endpoint, endpoint), eq(schema.pushSubscriptions.userId, u.id)));
  return { ok: true };
}

/** Testnachricht an die eigenen Geräte. */
export async function sendTestPush() {
  const u = await requireUser();
  const webpush = await import("web-push");
  if (!process.env.VAPID_PRIVATE_KEY || !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY)
    return { ok: false, message: "Push ist auf dem Server nicht eingerichtet." };
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@example.org", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  const subs = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, u.id));
  if (!subs.length) return { ok: false, message: "Für dein Konto ist kein Gerät registriert. Bitte Benachrichtigungen deaktivieren und erneut aktivieren." };
  let sent = 0;
  const errors: string[] = [];
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: "Testnachricht", body: "Push-Benachrichtigungen funktionieren auf diesem Gerät.", url: "/einteilung" }),
        { TTL: 60 * 10, urgency: "high" },
      );
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, s.id));
      errors.push(code === 404 || code === 410 ? "abgelaufenes Gerät entfernt" : `Fehler ${code ?? "Netzwerk"}`);
      console.error("Test-Push fehlgeschlagen", code, (e as Error).message);
    }
  }
  const tail = u.dancerId ? "" : " Hinweis: Dein Konto ist keinem Tänzer zugeordnet – Einteilungen bekommst du erst nach der Verknüpfung unter „Meine Daten“.";
  if (sent) return { ok: true, message: `Testnachricht an ${sent} Gerät${sent > 1 ? "e" : ""} gesendet.${errors.length ? ` (${errors.join(", ")})` : ""}${tail}` };
  return { ok: false, message: `Zustellung fehlgeschlagen (${errors.join(", ")}). Bitte Benachrichtigungen deaktivieren und erneut aktivieren.` };
}
