# Prinzengarde Köln – Tanzmanagement

Web-App zur fairen, automatischen Einteilung der Tänzer für Aufzugstage und Aufzüge.

## Aufbau

Zwei Bereiche – für Admins und Tänzer gleich:

- **Einteilung:** Tag oben wechseln, darunter die 5 Tänze als Reiter. Pro Tanz alle Aufzüge des Tages mit Namen.
  Admins können hier Namen tauschen, hinzufügen und entfernen – Änderungen werden sofort veröffentlicht,
  betroffene Tänzer erhalten eine Push-Nachricht.
- **Einstellungen:** Meine Daten (was ich tanze, Push, Passwort), Tanzstatistik; für Admins zusätzlich
  Anwesenheit eintragen, Tänzer verwalten, Aufzugstage, Regeln & Admins.

**Ablauf:** Anwesenheit eintragen → Bestätigen → Einteilung wird automatisch für alle Aufzüge des Tages
erstellt, veröffentlicht und per Push an alle Anwesenden verschickt.

**Noch offen:** Foto der Anwesenheitsliste (Bilderkennung), E-Mail-Fallback, Hosting.

## Lokal starten

```bash
cp .env.example .env        # DATABASE_URL anpassen, VAPID-Schlüssel erzeugen: npx web-push generate-vapid-keys
npm install
npm run db:setup          # Tabellen + Grunddaten anlegen
npm run db:seed             # DEMODATEN – löscht alle vorhandenen Daten!
npm run dev
```

Für den Livegang siehe ANLEITUNG-LIVEGANG.md.

Demo-Logins (Passwort `demo1234`): `admin@demo.local`, `max.becker@demo.local`

## Tests

```bash
npm test
```

## Technik

Next.js 16 (App Router, Server Actions) · TypeScript · Tailwind CSS 4 · PostgreSQL mit Drizzle ORM
(läuft auch auf Supabase-Postgres) · eigene Session-Anmeldung (bcrypt, httpOnly-Cookie).
Alle Rechte werden serverseitig geprüft (`requireAdmin` / `requireDancer`).
