import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  date,
  jsonb,
  primaryKey,
  unique,
  serial,
  index,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Benutzer & Anmeldung                                                */
/* ------------------------------------------------------------------ */

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Nur noch für alte Konten (Anmeldung per E-Mail); neue Konten melden sich mit der Handynummer an. */
  email: text("email").unique(),
  /** Handynummer im Format +49…; zusammen mit dem Passwort die Anmeldedaten. */
  phone: text("phone").unique(),
  /** Anzeigename für Konten ohne Tänzer (Admin, Vorstand/Korpsstab). */
  name: text("name"),
  passwordHash: text("password_hash"),
  /** admin = volle Rechte · vorstand = Vorstand/Korpsstab, nur lesen · dancer = Tänzer */
  role: text("role", { enum: ["admin", "vorstand", "dancer"] }).notNull(),
  /** Verknüpfung zum Tänzer-Datensatz (bei Rolle "dancer"). */
  dancerId: uuid("dancer_id").references(() => dancers.id, { onDelete: "set null" }),
  /** Einladungstoken (gehasht) – solange gesetzt, ist das Konto noch nicht aktiviert. */
  inviteTokenHash: text("invite_token_hash"),
  inviteExpiresAt: timestamp("invite_expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** Datenschutz: wann und welcher Fassung der Hinweise zugestimmt wurde (0 = noch nicht). */
  privacyVersion: integer("privacy_version").notNull().default(0),
  privacyAcceptedAt: timestamp("privacy_accepted_at", { withTimezone: true }),
});

export const authSessions = pgTable("auth_sessions", {
  /** SHA-256 des Session-Tokens; der Klartext liegt nur im Cookie. */
  id: text("id").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/* ------------------------------------------------------------------ */
/* Stammdaten                                                          */
/* ------------------------------------------------------------------ */

/** Karnevalssession, z. B. "Session 2026/27". */
export const seasons = pgTable("seasons", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  isActive: boolean("is_active").notNull().default(false),
});

/** Tanzkategorien – als Tabelle, damit später weitere ergänzt werden können. */
export const dances = pgTable("dances", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  defaultSize: integer("default_size").notNull().default(3),
});

export const dancers = pgTable("dancers", {
  id: uuid("id").primaryKey().defaultRandom(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  /** Zugehörigkeit / Funktion, z. B. "Korps", "Fußkorps", "Regimentstochter". */
  role: text("role"),
  /** Korps: fk_goldhelm, fk_dreispitz, reiterkorps, reservekorps, suite (siehe lib/formations). */
  korps: text("korps"),
  /** Abweichende Tanzgruppe ("tanzt als"), z. B. Reservekorps tanzt als Fußkorps; "none" = tanzt nicht. */
  dancesAs: text("dances_as"),
  /** Kann Tiefschritte (Pflicht für bestimmte Positionen im Fußkorpstanz). */
  tiefschritt: boolean("tiefschritt").notNull().default(false),
  /** Tanzerfahren: darf Führungspositionen tanzen (Exerzieren vordere Reihe, Gardetanz Seitenenden). */
  erfahren: boolean("erfahren").notNull().default(false),
  /** Besondere Einschränkungen (Freitext, z. B. "nur vormittags"). */
  restrictions: text("restrictions"),
  /** Abweichende Höchstzahl Tänze pro Aufzug (null = Standard aus Einstellungen). */
  maxDancesPerParade: integer("max_dances_per_parade"),
  photoUrl: text("photo_url"),
  active: boolean("active").notNull().default(true),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Tanzberechtigungen: Tänzer darf nur für hier eingetragene Tänze ausgelost werden. */
export const dancerDances = pgTable(
  "dancer_dances",
  {
    dancerId: uuid("dancer_id")
      .notNull()
      .references(() => dancers.id, { onDelete: "cascade" }),
    danceId: integer("dance_id")
      .notNull()
      .references(() => dances.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.dancerId, t.danceId] })],
);

/** Tanz-Kombinationen, die eine Person im selben Aufzug nicht gemeinsam übernehmen darf. */
export const danceConflicts = pgTable(
  "dance_conflicts",
  {
    danceA: integer("dance_a")
      .notNull()
      .references(() => dances.id, { onDelete: "cascade" }),
    danceB: integer("dance_b")
      .notNull()
      .references(() => dances.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.danceA, t.danceB] })],
);

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

/* ------------------------------------------------------------------ */
/* Aufzugstage & Aufzüge (zweistufige Struktur)                        */
/* ------------------------------------------------------------------ */

export const paradeDays = pgTable("parade_days", {
  id: uuid("id").primaryKey().defaultRandom(),
  seasonId: uuid("season_id")
    .notNull()
    .references(() => seasons.id, { onDelete: "restrict" }),
  date: date("date").notNull(),
  title: text("title"),
  /** draft = Entwurf, published = veröffentlicht, changed = nach Veröffentlichung geändert */
  status: text("status", { enum: ["draft", "published", "changed"] })
    .notNull()
    .default("draft"),
  attendanceConfirmedAt: timestamp("attendance_confirmed_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  isDemo: boolean("is_demo").notNull().default(false),
});

/** Einzelner Aufzug – gehört eindeutig zu genau einem Aufzugstag. */
export const parades = pgTable(
  "parades",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dayId: uuid("day_id")
      .notNull()
      .references(() => paradeDays.id, { onDelete: "cascade" }),
    /** Uhrzeit "HH:MM" */
    startTime: text("start_time").notNull(),
    name: text("name").notNull(),
    location: text("location"),
  },
  (t) => [index("parades_day_idx").on(t.dayId)],
);

/** Anwesenheit für den ganzen Aufzugstag. */
export const dayAttendance = pgTable(
  "day_attendance",
  {
    dayId: uuid("day_id")
      .notNull()
      .references(() => paradeDays.id, { onDelete: "cascade" }),
    dancerId: uuid("dancer_id")
      .notNull()
      .references(() => dancers.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.dayId, t.dancerId] })],
);

/** Abweichung pro Aufzug: Tänzer ist am Tag da, aber bei diesem Aufzug nicht. */
export const paradeAbsences = pgTable(
  "parade_absences",
  {
    paradeId: uuid("parade_id")
      .notNull()
      .references(() => parades.id, { onDelete: "cascade" }),
    dancerId: uuid("dancer_id")
      .notNull()
      .references(() => dancers.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.paradeId, t.dancerId] })],
);

/** Besetzungsgröße je Tanz und Aufzug. */
export const paradeSlots = pgTable(
  "parade_slots",
  {
    paradeId: uuid("parade_id")
      .notNull()
      .references(() => parades.id, { onDelete: "cascade" }),
    danceId: integer("dance_id")
      .notNull()
      .references(() => dances.id, { onDelete: "cascade" }),
    size: integer("size").notNull(),
  },
  (t) => [primaryKey({ columns: [t.paradeId, t.danceId] })],
);

export const assignments = pgTable(
  "assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paradeId: uuid("parade_id")
      .notNull()
      .references(() => parades.id, { onDelete: "cascade" }),
    danceId: integer("dance_id")
      .notNull()
      .references(() => dances.id, { onDelete: "cascade" }),
    dancerId: uuid("dancer_id")
      .notNull()
      .references(() => dancers.id, { onDelete: "cascade" }),
    /** Position in der Startformation (siehe lib/formations). */
    position: text("position"),
    /** Gesperrte Einträge werden von keiner automatischen Auslosung verändert. */
    locked: boolean("locked").notNull().default(false),
    source: text("source", { enum: ["auto", "manual"] }).notNull(),
  },
  (t) => [
    unique("assignment_unique").on(t.paradeId, t.danceId, t.dancerId),
    unique("assignment_position_unique").on(t.paradeId, t.danceId, t.position),
    index("assignments_parade_idx").on(t.paradeId),
  ],
);

/* ------------------------------------------------------------------ */
/* Veröffentlichung, Benachrichtigungen, Protokoll                     */
/* ------------------------------------------------------------------ */

/** Unveränderlicher Snapshot jeder Veröffentlichung – Basis für Historie und Änderungs-Diffs. */
export const publications = pgTable("publications", {
  id: uuid("id").primaryKey().defaultRandom(),
  dayId: uuid("day_id")
    .notNull()
    .references(() => paradeDays.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  snapshot: jsonb("snapshot").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** In-App-Benachrichtigungen; Push/E-Mail werden später aus dieser Tabelle zugestellt. */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dancerId: uuid("dancer_id")
      .notNull()
      .references(() => dancers.id, { onDelete: "cascade" }),
    dayId: uuid("day_id").references(() => paradeDays.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_dancer_idx").on(t.dancerId)],
);

export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id"),
  details: jsonb("details"),
});

/** Web-Push-Abonnements je Gerät (ein Benutzer kann mehrere Geräte haben). */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Abmeldung eines Tänzers für einen Aufzugstag („Ich bin verhindert“) – ein Admin übernimmt sie in die Einteilung. */
export const absenceReports = pgTable(
  "absence_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dayId: uuid("day_id")
      .notNull()
      .references(() => paradeDays.id, { onDelete: "cascade" }),
    dancerId: uuid("dancer_id")
      .notNull()
      .references(() => dancers.id, { onDelete: "cascade" }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    handledAt: timestamp("handled_at", { withTimezone: true }),
  },
  (t) => [unique("absence_unique").on(t.dayId, t.dancerId)],
);
