"use client";
import { useState } from "react";

/** Gruppen-Anmeldelink weitergeben: WhatsApp oder kopieren. */
export function JoinLinkShare({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Tanzmanagement der Prinzen-Garde Köln 🎭\nHier mit deiner Handynummer anmelden und Passwort festlegen:\n${link}\n\nTipp fürs iPhone: Danach in Safari „Teilen“ → „Zum Home-Bildschirm“, damit Benachrichtigungen funktionieren.`;
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(text)}`;
  const btn = "inline-flex items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-sm font-semibold transition-colors";
  return (
    <div className="rounded-xl border border-beige-300 bg-beige-100 p-3">
      <code id="join-link" className="block rounded bg-white px-2 py-1 text-xs break-all select-all">{link}</code>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={`${btn} border-[#1f9d55] bg-[#25d366] text-white hover:bg-[#1f9d55]`}>
          In WhatsApp teilen
        </a>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            } catch {
              // Zwischenablage gesperrt: Link markieren, damit man ihn selbst kopieren kann.
              const code = document.getElementById("join-link");
              if (code) window.getSelection()?.selectAllChildren(code);
            }
          }}
          className={`${btn} border-beige-300 bg-white text-garde-700 hover:bg-beige-50`}
        >
          {copied ? "✓ Text kopiert" : "Text mit Link kopieren"}
        </button>
      </div>
    </div>
  );
}
