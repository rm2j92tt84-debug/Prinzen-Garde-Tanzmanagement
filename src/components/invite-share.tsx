"use client";
import { useState } from "react";

/** Einladungslink weitergeben: eigenes E-Mail-Programm, WhatsApp oder kopieren. */
export function InviteShare({ link, email }: { link: string; email?: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Hallo, du bist zum Tanzmanagement der Prinzen-Garde Köln eingeladen. Über diesen Link legst du dein Passwort fest (14 Tage gültig): ${link}`;
  const mailto = `mailto:${email ?? ""}?subject=${encodeURIComponent("Einladung Tanzmanagement Prinzen-Garde Köln")}&body=${encodeURIComponent(text)}`;
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(text)}`;
  const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors";
  return (
    <div className="mb-4 rounded-xl border border-gold-400 bg-beige-100 p-4">
      <div className="text-sm font-medium">Einladungslink{email ? ` für ${email}` : ""} – nur jetzt sichtbar:</div>
      <code id="invite-link" className="mt-1 block rounded bg-white px-2 py-1 text-xs break-all select-all">{link}</code>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={mailto} className={`${btn} border-garde-700 bg-garde-700 text-white hover:bg-garde-800`}>✉ Per E-Mail senden</a>
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={`${btn} border-[#1f9d55] bg-[#25d366] text-white hover:bg-[#1f9d55]`}>
          WhatsApp
        </a>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              // Zwischenablage gesperrt: Link markieren, damit man ihn selbst kopieren kann.
              const code = document.getElementById("invite-link");
              if (code) window.getSelection()?.selectAllChildren(code);
            }
          }}
          className={`${btn} border-beige-300 bg-white text-garde-800 hover:bg-beige-50`}
        >
          {copied ? "✓ Kopiert" : "Link kopieren"}
        </button>
      </div>
    </div>
  );
}
