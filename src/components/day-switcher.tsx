"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Day = { id: string; label: string };

/** Tag-Wechsler: Pfeile für vorherigen/nächsten Tag, Auswahlliste für alle Tage. */
export function DaySwitcher({ days, current, basePath = "/einteilung", extra = "" }: { days: Day[]; current: string; basePath?: string; extra?: string }) {
  const router = useRouter();
  const i = days.findIndex((d) => d.id === current);
  const href = (id: string) => `${basePath}?tag=${id}${extra}`;
  const arrow = "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-beige-300 bg-white text-xl text-garde-700 hover:bg-beige-100";
  return (
    <div className="flex items-center gap-2">
      {i > 0 ? <Link href={href(days[i - 1].id)} className={arrow} aria-label="Vorheriger Tag">‹</Link> : <span className={`${arrow} opacity-30`}>‹</span>}
      <select
        value={current}
        onChange={(e) => router.push(href(e.target.value))}
        className="h-11 min-w-0 flex-1 rounded-lg border border-beige-300 bg-white px-3 font-display text-base font-semibold sm:text-lg text-garde-800 focus:border-gold-500 focus:outline-none"
        aria-label="Aufzugstag wählen"
      >
        {days.map((d) => (
          <option key={d.id} value={d.id}>{d.label}</option>
        ))}
      </select>
      {i < days.length - 1 ? <Link href={href(days[i + 1].id)} className={arrow} aria-label="Nächster Tag">›</Link> : <span className={`${arrow} opacity-30`}>›</span>}
    </div>
  );
}
