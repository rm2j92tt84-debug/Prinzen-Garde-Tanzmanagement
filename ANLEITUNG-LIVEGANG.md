# Anleitung: App online stellen

Dauer: ca. 20 Minuten. Du brauchst Konten bei **GitHub**, **Supabase** (hast du schon) und **Vercel**.
Alle drei sind für diese Größe kostenlos.

Die Werte für Schritt 3 stehen in der Datei `ZUGANGSDATEN-VERCEL.txt`. Sie liegt nicht auf GitHub,
du bekommst sie direkt von Claude.

---

## 1. Code auf GitHub

1. GitHub mit Claude verbinden: <https://claude.ai/connect-github>
2. Auf github.com ein **leeres, privates** Repository anlegen, z. B. `prinzengarde-tanzmanagement`
   (ohne README, ohne .gitignore).
3. Claude den Namen nennen (`dein-name/prinzengarde-tanzmanagement`). Claude lädt den Code hoch.

## 2. Datenbank-Adresse aus Supabase holen

1. Auf supabase.com dein Projekt **„Prinzen Garde Management“** öffnen.
2. Oben auf **„Connect“** klicken.
3. Unter **„Transaction pooler“** die Adresse kopieren (Format „URI“). Sie sieht etwa so aus:
   `postgresql://postgres.jfgcvnyjhqltbdalztue:[YOUR-PASSWORD]@aws-0-eu-central-1.pooler.supabase.com:6543/postgres`
4. `[YOUR-PASSWORD]` durch dein Datenbank-Passwort ersetzen (das beim Anlegen des Projekts vergebene).
   Passwort vergessen? → *Project Settings → Database → Reset database password*.

Wichtig: Diese Adresse enthält dein Passwort. Bitte nur in Vercel eintragen, nicht in Chats oder Mails.

Die Adresse `https://jfgcvnyjhqltbdalztue.supabase.co/rest/v1/` wird **nicht** gebraucht.

## 3. Auf Vercel veröffentlichen

1. Auf vercel.com mit dem GitHub-Konto anmelden → **„Add New… → Project“**.
2. Das Repository `prinzengarde-tanzmanagement` auswählen → **Import**.
3. Vor dem ersten Deploy unter **„Environment Variables“** diese fünf Werte eintragen
   (Werte aus `ZUGANGSDATEN-VERCEL.txt`, die Datenbank-Adresse aus Schritt 2):

   | Name | Wert |
   |---|---|
   | `DATABASE_URL` | Adresse aus Schritt 2 |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | aus der Datei |
   | `VAPID_PRIVATE_KEY` | aus der Datei |
   | `VAPID_SUBJECT` | `mailto:` + deine E-Mail, z. B. `mailto:vorstand@example.org` |
   | `SETUP_CODE` | aus der Datei |

4. **Deploy** klicken. Beim Bauen richtet die App die Datenbank selbst ein (Tabellen und die fünf Tänze).
   Nach 1–2 Minuten bekommst du eine Adresse wie `https://prinzengarde-tanzmanagement.vercel.app`.

Server-Standort ist Frankfurt (in `vercel.json` festgelegt). Supabase sollte ebenfalls in
Frankfurt (eu-central-1) liegen. Das siehst du an der Adresse aus Schritt 2.

## 4. Dein Admin-Konto anlegen

1. `https://DEINE-ADRESSE.vercel.app/einrichtung` öffnen.
2. Den `SETUP_CODE` aus der Datei eingeben, dazu deine E-Mail und ein Passwort.
3. Fertig. Die Einrichtungsseite sperrt sich danach automatisch.

## 5. Tänzer anlegen und einladen

1. **Einstellungen → Tänzer verwalten → + Tänzer anlegen**: Name und die Tänze ankreuzen, die die Person tanzen darf.
2. Beim Tänzer unter „Benutzerkonto“ die E-Mail eintragen → **Einladungslink** wird angezeigt.
3. Den Link per WhatsApp o. ä. an die Person schicken. Sie vergibt darüber ihr eigenes Passwort.
4. Weitere Admins: **Einstellungen → Regeln & Admins → Admin-Konten**.

## 6. Benachrichtigungen auf dem Handy

- **Android:** App im Browser öffnen → Einstellungen → Meine Daten → „Benachrichtigungen aktivieren“.
- **iPhone:** In **Safari** öffnen → Teilen-Symbol → **„Zum Home-Bildschirm“** → App vom Home-Bildschirm
  starten → Einstellungen → Meine Daten → „Benachrichtigungen aktivieren“.
  (Ohne diesen Schritt erlaubt Apple keine Push-Nachrichten.)

Mit „Testnachricht senden“ lässt sich prüfen, ob es klappt.

## Ablauf an einem Aufzugstag

1. **Einstellungen → Aufzugstage**: Datum anlegen, ggf. Anzahl Tänzer pro Tanz anpassen.
2. **Einstellungen → Anwesenheit eintragen**: Namensliste einfügen → prüfen → **„Bestätigen & Einteilung erstellen“**.
3. Die Einteilung erscheint unter **Einteilung**, und alle Anwesenden bekommen eine Push-Nachricht.
4. Änderungen: In der Einteilung auf einen Namen tippen. Die Betroffenen werden automatisch benachrichtigt.

## Updates

Jede Änderung am Code, die auf GitHub landet, veröffentlicht Vercel automatisch.
Datenbank-Änderungen werden dabei mit eingespielt, vorhandene Daten bleiben erhalten.
