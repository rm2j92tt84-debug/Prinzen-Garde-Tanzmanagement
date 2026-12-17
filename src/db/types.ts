/** Datenmodell der App (Firestore-Sammlungen). Jedes Dokument trägt seine ID zusätzlich im Feld `id`. */

export type Role = "admin" | "vorstand" | "dancer";

export type User = {
  id: string;
  /** Nur noch für alte Konten (Anmeldung per E-Mail); neue Konten melden sich mit der Handynummer an. */
  email: string | null;
  /** Handynummer im Format +49…; zusammen mit dem Passwort die Anmeldedaten. */
  phone: string | null;
  /** Anzeigename für Konten ohne Tänzer (Admin, Vorstand/Korpsstab). */
  name: string | null;
  passwordHash: string | null;
  role: Role;
  dancerId: string | null;
  inviteTokenHash: string | null;
  inviteExpiresAt: Date | null;
  createdAt: Date;
  privacyVersion: number;
  privacyAcceptedAt: Date | null;
};

export type AuthSession = { id: string; userId: string; expiresAt: Date };

export type Season = { id: string; name: string; startsOn: string; endsOn: string; isActive: boolean };

export type Dance = { id: number; key: string; name: string; sortOrder: number; defaultSize: number };

export type Dancer = {
  id: string;
  firstName: string;
  lastName: string;
  role: string | null;
  korps: string | null;
  dancesAs: string | null;
  tiefschritt: boolean;
  erfahren: boolean;
  restrictions: string | null;
  maxDancesPerParade: number | null;
  photoUrl: string | null;
  active: boolean;
  isDemo: boolean;
  createdAt: Date;
};

export type DancerDance = { id: string; dancerId: string; danceId: number };
export type DanceConflict = { id: string; danceA: number; danceB: number };
export type AppSetting = { id: string; value: unknown };

export type DayStatus = "draft" | "published" | "changed";
export type ParadeDay = {
  id: string;
  seasonId: string;
  date: string;
  title: string | null;
  status: DayStatus;
  attendanceConfirmedAt: Date | null;
  publishedAt: Date | null;
  isDemo: boolean;
  /** Von Hand gewählte Höchstbesetzung je Tanz-ID (z. B. {"3": 12}); fehlt = automatisch. */
  sizes?: Record<string, number> | null;
};

/** Je Aufzugstag genau ein (unsichtbarer) Aufzug – seine ID ist die ID des Tages. */
export type Parade = { id: string; dayId: string; startTime: string; name: string; location: string | null };
export type DayAttendance = { id: string; dayId: string; dancerId: string };
export type ParadeAbsence = { id: string; paradeId: string; dancerId: string };
export type ParadeSlot = { id: string; paradeId: string; danceId: number; size: number };

export type Assignment = {
  id: string;
  /** = ID des Aufzugstags */
  paradeId: string;
  danceId: number;
  dancerId: string;
  position: string | null;
  locked: boolean;
  source: "auto" | "manual";
};

export type Publication = { id: string; dayId: string; version: number; snapshot: unknown; createdBy: string | null; createdAt: Date };

export type Notification = {
  id: string;
  dancerId: string;
  dayId: string | null;
  title: string;
  body: string;
  readAt: Date | null;
  pushedAt: Date | null;
  createdAt: Date;
};

export type AuditEntry = {
  id: string;
  at: Date;
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  details: unknown;
};

export type PushSubscription = { id: string; userId: string; endpoint: string; p256dh: string; auth: string; createdAt: Date };

export type AbsenceReport = {
  id: string;
  dayId: string;
  dancerId: string;
  note: string | null;
  createdAt: Date;
  handledAt: Date | null;
};

export type Collections = {
  users: User;
  authSessions: AuthSession;
  seasons: Season;
  dances: Dance;
  dancers: Dancer;
  dancerDances: DancerDance;
  danceConflicts: DanceConflict;
  appSettings: AppSetting;
  paradeDays: ParadeDay;
  parades: Parade;
  dayAttendance: DayAttendance;
  paradeAbsences: ParadeAbsence;
  paradeSlots: ParadeSlot;
  assignments: Assignment;
  publications: Publication;
  notifications: Notification;
  auditLog: AuditEntry;
  pushSubscriptions: PushSubscription;
  absenceReports: AbsenceReport;
};

export type Col = keyof Collections;
export const COLLECTIONS: Col[] = [
  "users",
  "authSessions",
  "seasons",
  "dances",
  "dancers",
  "dancerDances",
  "danceConflicts",
  "appSettings",
  "paradeDays",
  "parades",
  "dayAttendance",
  "paradeAbsences",
  "paradeSlots",
  "assignments",
  "publications",
  "notifications",
  "auditLog",
  "pushSubscriptions",
  "absenceReports",
];
