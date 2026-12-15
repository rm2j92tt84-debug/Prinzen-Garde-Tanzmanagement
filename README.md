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

## Lokal starten (mit Firestore-Emulator)

```bash
npm install
npm install -g firebase-tools   # braucht Java
npm run emulator                # Firestore-Emulator auf 127.0.0.1:8085 (eigenes Terminal)
# .env: FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 und GCLOUD_PROJECT=demo-tanz
npm run db:seed                 # DEMODATEN – nur im Emulator, löscht dort alles
npm run dev
```

Demo-Logins (Passwort `demo1234`): Admin `0170 0000000`, Vorstand `0170 9999999`, Tänzer `0170 0000001` …
Gruppenlink: `/beitreten/demo-gruppenlink`

## Betrieb auf Firebase

- **App Hosting** baut den Branch `firebase` automatisch (Einstellungen in `apphosting.yaml`: 0–2 Instanzen).
- **Cloud Firestore** (Frankfurt) – nur der Server greift zu (Admin-SDK); `firestore.rules` sperrt jeden Direktzugriff.
- Push-Schlüssel liegen geschützt in der Datenbank (`appSettings/vapid`), Wartung und Löschfristen laufen alle 12 Stunden.
- Umzug aus der bisherigen App: leere Installation → `/einrichtung` → „Daten übernehmen“
  (später erneut unter Regeln & Admins → „Umzug: Daten erneut übernehmen“).

## Tests

```bash
npm test
```

## Technik

Next.js 16 (App Router, Server Actions) · TypeScript · Tailwind CSS 4 · Google Cloud Firestore (firebase-admin)
· eigene Session-Anmeldung (bcrypt, httpOnly-Cookie). Alle Rechte werden serverseitig geprüft (`requireAdmin` / `requireStaff`).
