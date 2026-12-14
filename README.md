# Prinzengarde Köln – Tanzmanagement

Web-App zur fairen, automatischen Einteilung der Tänzer für Aufzugstage und Aufzüge.

## Stand (Phase 1–3)

- Anmeldung mit Rollen (Admin / Tänzer), Einladungslinks, mehrere Admins
- Tänzer-Datenbank mit Tanzberechtigungen, Funktion, Einschränkungen, Höchstzahl Tänze pro Aufzug
- Aufzugstage → Aufzüge (zweistufig), Besetzungsgröße je Tanz und Aufzug
- Anwesenheit je Tag (Liste einfügen + Namensabgleich mit Kontrollansicht) und Abmeldung je Aufzug
- Automatische Einteilung für den ganzen Tag (`src/lib/allocation/engine.ts`), neu auslosen je Tag / Aufzug / Tanz
- Manuell tauschen, hinzufügen, entfernen, sperren – gesperrte Einträge überlebt jede Auslosung
- Veröffentlichung mit Versionen; Benachrichtigung nur der tatsächlich betroffenen Tänzer (in der App)
- Tänzerbereich: Startseite, Meine Einteilungen, Kommende Tage, Historie, Profil, Tagesansicht
- Statistiken je Session, Einsätze je Tag, Änderungsprotokoll

**Noch offen:** Excel- und Foto-Import (OCR), Tabellen-Link, Web-Push/PWA + E-Mail-Fallback, Hosting.

## Lokal starten

```bash
cp .env.example .env        # DATABASE_URL anpassen
npm install
npm run db:migrate
npm run db:seed             # DEMODATEN – löscht alle vorhandenen Daten!
npm run dev
```

Demo-Logins (Passwort `demo1234`): `admin@demo.local`, `max.becker@demo.local`

## Tests

```bash
npm test
```

## Technik

Next.js 16 (App Router, Server Actions) · TypeScript · Tailwind CSS 4 · PostgreSQL mit Drizzle ORM
(läuft auch auf Supabase-Postgres) · eigene Session-Anmeldung (bcrypt, httpOnly-Cookie).
Alle Rechte werden serverseitig geprüft (`requireAdmin` / `requireDancer`).
