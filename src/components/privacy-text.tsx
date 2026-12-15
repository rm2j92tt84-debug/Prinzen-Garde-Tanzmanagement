import type { ReactNode } from "react";
import { PRIVACY_DATE, type Legal } from "@/lib/legal";

const missing = <span className="rounded bg-amber-100 px-1 text-amber-800">[wird vom Verein ergänzt]</span>;
const v = (s: string) => (s.trim() ? s : missing);

function H({ children }: { children: ReactNode }) {
  return <h2 className="mt-6 mb-2 font-display text-base font-bold text-garde-700 first:mt-0">{children}</h2>;
}

/** Kurzfassung für das Zustimmungs-Sheet. */
export function PrivacySummary() {
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-sm">
      <li>Die App dient ausschließlich der <b>Tanzeinteilung bei den Aufzügen</b> der Prinzen-Garde.</li>
      <li>
        Gespeichert werden: Name, Korps, Handynummer, Tanzberechtigungen und -fähigkeiten, Anwesenheit, Einteilungen sowie – wenn du sie aktivierst –
        die technische Adresse für Push-Nachrichten.
      </li>
      <li>Andere Mitglieder sehen nur deinen Namen in Aufstellungen und Statistik. Deine Handynummer sehen nur Admins.</li>
      <li>Server und Datenbank stehen in Frankfurt (EU). Keine Werbung, kein Tracking, keine Weitergabe an Dritte.</li>
      <li>Du kannst deine Daten jederzeit herunterladen, berichtigen lassen, dein Konto löschen und deine Einwilligung widerrufen.</li>
    </ul>
  );
}

/** Vollständige Datenschutzhinweise nach Art. 13 DSGVO. */
export function PrivacyText({ legal }: { legal: Legal }) {
  return (
    <div className="text-sm leading-relaxed [&_li]:mb-1 [&_p]:mb-2 [&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-5">
      <H>1. Verantwortlicher</H>
      <p>
        {v(legal.verein)}
        <br />
        {v(legal.strasse)}, {v(legal.ort)}
        <br />
        Vertreten durch: {v(legal.vertreten)}
        <br />
        E-Mail: {v(legal.email)}
        {legal.telefon && (
          <>
            <br />
            Telefon: {legal.telefon}
          </>
        )}
      </p>
      {legal.datenschutz && <p>Datenschutzbeauftragter / Ansprechpartner Datenschutz: {legal.datenschutz}</p>}

      <H>2. Zweck der App</H>
      <p>
        Das Tanzmanagement organisiert, wer an welchem Aufzugstag welchen Tanz auf welcher Position tanzt, informiert die Tänzer darüber und sorgt über eine
        Statistik für eine faire Verteilung. Eine andere Nutzung der Daten findet nicht statt.
      </p>

      <H>3. Welche Daten verarbeitet werden</H>
      <ul>
        <li><b>Stammdaten:</b> Vor- und Nachname, Korps-Zugehörigkeit, Tanzberechtigungen, Fähigkeiten (Tiefschritte, Tanzerfahren), Aktiv-Status, ggf. eine kurze organisatorische Notiz zur Verfügbarkeit.</li>
        <li><b>Zugangsdaten:</b> Handynummer (Anmeldename) und Passwort – das Passwort nur als nicht umkehrbarer Hash (bcrypt).</li>
        <li><b>Einsatzdaten:</b> Anwesenheit je Aufzugstag, eigene Abmeldungen (mit optionaler kurzer Notiz), Einteilungen mit Position, veröffentlichte Fassungen und die daraus erzeugten Benachrichtigungen.</li>
        <li><b>Push-Nachrichten (freiwillig):</b> die vom Browser erzeugte technische Zustelladresse deines Geräts.</li>
        <li><b>Protokoll:</b> welches Admin-Konto wann welche Änderung vorgenommen hat (Nachvollziehbarkeit und Sicherheit).</li>
        <li><b>Technisch:</b> ein Sitzungs-Cookie für die Anmeldung; beim Hoster kurzzeitig Server-Protokolle (u. a. IP-Adresse) zur Abwehr von Angriffen.</li>
      </ul>
      <p>Gesundheitsdaten oder andere besondere Kategorien (Art. 9 DSGVO) werden bewusst nicht erfasst.</p>

      <H>4. Rechtsgrundlagen</H>
      <ul>
        <li>Art. 6 Abs. 1 lit. b DSGVO – Durchführung der Vereinsmitgliedschaft und der Aufzüge nach der Satzung.</li>
        <li>Art. 6 Abs. 1 lit. f DSGVO – berechtigtes Interesse an einer fairen, nachvollziehbaren Organisation und an der Sicherheit der App (Protokoll, Server-Protokolle).</li>
        <li>Art. 6 Abs. 1 lit. a DSGVO – deine Einwilligung zur Nutzung der App beim ersten Anmelden und zu Push-Nachrichten. Du kannst sie jederzeit mit Wirkung für die Zukunft widerrufen (Art. 7 Abs. 3 DSGVO).</li>
        <li>§ 25 Abs. 2 TDDDG – das Sitzungs-Cookie ist für die Anmeldung unbedingt erforderlich. Weitere Cookies, Tracking oder Analyse-Werkzeuge gibt es nicht.</li>
      </ul>

      <H>5. Wer die Daten sieht</H>
      <ul>
        <li><b>Admins</b> des Vereins: alle Daten, zur Verwaltung der Einteilung.</li>
        <li><b>Vorstand/Korpsstab:</b> Einteilungen, Tänzerübersicht und Statistik – ohne Handynummern, ohne Änderungsrechte.</li>
        <li><b>Tänzer:</b> Namen in den veröffentlichten Aufstellungen und in der Tanzstatistik.</li>
        <li>
          <b>Auftragsverarbeiter:</b> Google Ireland Limited (Google Firebase: App Hosting und Cloud Firestore). Die Datenbank steht in
          <b> Frankfurt am Main</b>, der App-Server in den <b>Niederlanden</b> (beides EU). Grundlage sind die Datenverarbeitungsbedingungen von
          Google/Firebase als Vertrag zur Auftragsverarbeitung nach Art. 28 DSGVO; für einen möglichen Zugriff durch die Muttergesellschaft in den USA
          gelten das EU-US Data Privacy Framework (Art. 45 DSGVO) und die EU-Standardvertragsklauseln (Art. 46 DSGVO). Google erhält keine Daten zu
          Werbe- oder Analysezwecken; Google Analytics wird nicht eingesetzt.
        </li>
        <li>
          <b>Push-Dienste</b> der Gerätehersteller (Apple, Google, Mozilla) stellen Benachrichtigungen zu. Der Inhalt ist Ende-zu-Ende verschlüsselt
          (Web-Push-Standard RFC 8291) und für diese Dienste nicht lesbar.
        </li>
      </ul>
      <p>Eine Weitergabe an sonstige Dritte, zu Werbezwecken oder in Länder außerhalb der EU über das Genannte hinaus findet nicht statt. Schriften und Grafiken werden von der App selbst ausgeliefert – es werden keine Inhalte von fremden Servern nachgeladen.</p>

      <H>6. Speicherdauer</H>
      <ul>
        <li>Konto und Stammdaten: solange du aktiv mitwirkst bzw. bis zur Löschung durch dich oder einen Admin.</li>
        <li>Anwesenheit, Abmeldungen und Einteilungen: werden zwei Jahre nach dem jeweiligen Aufzugstag automatisch gelöscht.</li>
        <li>Benachrichtigungen: nach zwölf Monaten automatisch gelöscht; Änderungsprotokoll nach 24 Monaten.</li>
        <li>Abgelaufene Anmeldesitzungen werden automatisch entfernt; Push-Adressen, sobald du Push deaktivierst oder das Gerät sie ungültig macht.</li>
      </ul>

      <H>7. Deine Rechte</H>
      <p>
        Du hast das Recht auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20)
        und Widerspruch (Art. 21 DSGVO) sowie auf Widerruf deiner Einwilligung. Unter <b>Einstellungen → Datenschutz</b> kannst du deine Daten herunterladen, deine
        Einwilligung widerrufen und dein Konto löschen. Für alles andere wende dich an {legal.email.trim() ? legal.email : "den Verein"}.
      </p>
      <p>
        Du kannst dich außerdem bei einer Datenschutz-Aufsichtsbehörde beschweren, z. B. bei der Landesbeauftragten für Datenschutz und Informationsfreiheit
        Nordrhein-Westfalen, Kavalleriestraße 2–4, 40213 Düsseldorf.
      </p>

      <H>8. Sicherheit</H>
      <p>
        Verbindungen sind verschlüsselt (HTTPS). Passwörter werden nur gehasht gespeichert, Anmeldeversuche begrenzt, und jede Rolle sieht nur, was sie braucht.
        Die App ist für Suchmaschinen gesperrt.
      </p>
      <p className="text-xs text-muted">Stand: {PRIVACY_DATE}</p>
    </div>
  );
}

/** Impressum nach § 5 DDG. */
export function ImprintText({ legal }: { legal: Legal }) {
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      <p>
        <b>{v(legal.verein)}</b>
        <br />
        {v(legal.strasse)}
        <br />
        {v(legal.ort)}
      </p>
      <p>Vertreten durch: {v(legal.vertreten)}</p>
      {legal.register && <p>Registereintrag: {legal.register}</p>}
      <p>
        E-Mail: {v(legal.email)}
        {legal.telefon && (
          <>
            <br />
            Telefon: {legal.telefon}
          </>
        )}
      </p>
      <p className="text-xs text-muted">Interne Anwendung für Mitglieder der Prinzen-Garde Köln zur Organisation der Tanzeinteilung.</p>
    </div>
  );
}
