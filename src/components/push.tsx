"use client";
import { useCallback, useEffect, useState } from "react";
import { getPushPublicKey, removePushSubscription, savePushSubscription, sendTestPush } from "@/app/(app)/actions";
import { Button } from "./ui";

/** Öffentlicher Push-Schlüssel des Servers (wird beim ersten Prüfen geladen). */
let KEY = "";

function keyBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

type State = "loading" | "unsupported" | "ios-install" | "inapp" | "denied" | "off" | "on";

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
/** Eingebaute Browser von WhatsApp, Instagram, Facebook o. Ä. (Android-WebView) können kein Push. */
function isInAppBrowser() {
  const ua = navigator.userAgent;
  return /WhatsApp|FBAN|FBAV|Instagram|Line\/|; wv\)/i.test(ua);
}
function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

function usePush() {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (isInAppBrowser()) return setState("inapp");
    if (!KEY) KEY = (await getPushPublicKey()) ?? "";
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !KEY) {
      // Auf dem iPhone gibt es Push nur in der installierten App (Home-Bildschirm).
      setState(typeof navigator !== "undefined" && isIos() && !isStandalone() ? "ios-install" : "unsupported");
      return;
    }
    if (Notification.permission === "denied") return setState("denied");
    const reg = await navigator.serviceWorker.register("/sw.js");
    const sub = await reg.pushManager.getSubscription();
    setState(sub ? "on" : "off");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Browser-Zustand nur clientseitig abfragbar
    refresh().catch(() => setState("unsupported"));
  }, [refresh]);

  const enable = async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY) }));
      await savePushSubscription(sub.toJSON());
      setState("on");
    } catch (e) {
      console.error(e);
      alert("Benachrichtigungen konnten nicht aktiviert werden.");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await removePushSubscription(sub.endpoint);
      await sub.unsubscribe();
    }
    setState("off");
    setBusy(false);
  };

  return { state, busy, enable, disable };
}

/** Schritt-für-Schritt-Anleitung: Push gibt es auf dem iPhone nur in der installierten App (ab iOS 16.4). */
function IosGuide() {
  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium">Auf dem iPhone funktionieren Benachrichtigungen nicht direkt in Safari – nur in der App auf dem Home-Bildschirm:</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>In Safari unten auf <b>Teilen</b> tippen (Quadrat mit Pfeil nach oben).</li>
        <li><b>„Zum Home-Bildschirm“</b> wählen und <b>Hinzufügen</b> tippen.</li>
        <li>Safari schließen und die App über das neue <b>PG-Symbol</b> auf dem Home-Bildschirm öffnen.</li>
        <li>Anmelden, unter <b>Einstellungen → Meine Daten</b> auf <b>„Benachrichtigungen aktivieren“</b> tippen und <b>Erlauben</b> wählen.</li>
      </ol>
      <p className="text-xs text-muted">Voraussetzung: iOS 16.4 oder neuer. Benachrichtigungen kommen dann auch, wenn die App geschlossen ist.</p>
    </div>
  );
}

function InAppGuide() {
  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium">Du hast die App aus WhatsApp (oder einer anderen App) heraus geöffnet – dort funktionieren keine Benachrichtigungen.</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Oben rechts auf <b>⋮</b> tippen und <b>„Im Browser öffnen“</b> wählen (Chrome oder Samsung Internet).</li>
        <li>Dort anmelden und unter <b>Einstellungen → Meine Daten</b> die Benachrichtigungen aktivieren.</li>
      </ol>
      <p className="text-xs text-muted">Samsung-Tipp: Unter Einstellungen → Akku → Hintergrundnutzungslimits den Browser nicht als „Inaktive App“ einstufen, sonst kommen Nachrichten verspätet.</p>
    </div>
  );
}

/** Einstellung in „Meine Daten“. */
export function PushToggle() {
  const { state, busy, enable, disable } = usePush();
  const [test, setTest] = useState<string | null>(null);
  if (state === "loading") return <p className="text-sm text-muted">Prüfe …</p>;
  if (state === "ios-install") return <IosGuide />;
  if (state === "inapp") return <InAppGuide />;
  if (state === "unsupported") return <p className="text-sm text-muted">Dieser Browser unterstützt keine Push-Benachrichtigungen.</p>;
  if (state === "denied")
    return <p className="text-sm text-garde-700">Benachrichtigungen sind in den Browser-Einstellungen blockiert. Bitte dort für diese Seite erlauben.</p>;
  return (
    <div className="space-y-2">
      <p className="text-sm">{state === "on" ? "✓ Benachrichtigungen sind auf diesem Gerät aktiv." : "Benachrichtigungen sind auf diesem Gerät aus."}</p>
      {state === "on" && /Android/i.test(navigator.userAgent) && (
        <p className="text-xs text-muted">Samsung/Android: Damit Nachrichten pünktlich kommen, den Browser in den Akku-Einstellungen nicht einschränken („Nicht optimiert“ bzw. nicht als inaktive App).</p>
      )}
      <div className="flex flex-wrap gap-2">
        {state === "on" ? (
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                setTest("Sende …");
                const r = await sendTestPush();
                setTest(r.message);
              }}
            >
              Testnachricht senden
            </Button>
            <Button size="sm" variant="ghost" onClick={disable} disabled={busy}>Deaktivieren</Button>
          </>
        ) : (
          <Button size="sm" onClick={enable} disabled={busy}>Benachrichtigungen aktivieren</Button>
        )}
      </div>
      {test && <p className="text-xs text-muted">{test}</p>}
    </div>
  );
}

/** Kurzer Hinweis oben in der Einteilung, solange Push auf diesem Gerät nicht aktiv ist. */
export function PushHint() {
  const { state, busy, enable } = usePush();
  const [hidden, setHidden] = useState(false);
  if (hidden || !["off", "ios-install", "inapp"].includes(state)) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gold-300 bg-gold-300/20 px-4 py-3 text-sm">
      {state === "ios-install" ? <IosGuide /> : state === "inapp" ? <InAppGuide /> : <span>Aktiviere Benachrichtigungen, um neue Einteilungen sofort zu erhalten.</span>}
      <span className="flex gap-2">
        {state === "off" && <Button size="sm" onClick={enable} disabled={busy}>Aktivieren</Button>}
        <Button size="sm" variant="ghost" onClick={() => setHidden(true)}>Später</Button>
      </span>
    </div>
  );
}
