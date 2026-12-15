import Link from "next/link";
import type { ReactNode } from "react";
import { Crest } from "./ui";

/** Rahmen für öffentliche Rechtstexte (Datenschutz, Impressum). */
export function LegalShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="bg-garde-700 shadow-md">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <Crest />
          <div className="leading-tight">
            <div className="font-display text-base font-bold text-white">Prinzen-Garde Köln</div>
            <div className="text-xs font-semibold tracking-wide text-white/85 uppercase">Tanzmanagement</div>
          </div>
        </div>
        <div className="gold-rule" />
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Link href="/" className="text-sm text-garde-700 hover:underline">← Zur App</Link>
        <h1 className="mt-2 mb-4 font-display text-2xl font-extrabold text-garde-700 uppercase">{title}</h1>
        <div className="rounded-xl border border-beige-200 bg-white p-5 shadow-sm">{children}</div>
      </main>
    </div>
  );
}

export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={`text-center text-xs ${className}`}>
      <Link href="/datenschutz" className="hover:underline">Datenschutz</Link> · <Link href="/impressum" className="hover:underline">Impressum</Link>
    </p>
  );
}
