import type { ReactNode } from "react";
import { Crest } from "./ui";

/** Rahmen für Anmelde-, Beitritts- und Einrichtungsseiten. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-garde-700 to-garde-900 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center text-white">
          <Crest className="h-20 w-20" />
          <h1 className="mt-3 font-display text-2xl font-extrabold uppercase">{title}</h1>
          {subtitle && <p className="font-semibold tracking-wide text-white/85 uppercase">{subtitle}</p>}
        </div>
        <div className="overflow-hidden rounded-2xl bg-white shadow-xl">
          <div className="gold-rule" />
          {children}
        </div>
      </div>
    </main>
  );
}
