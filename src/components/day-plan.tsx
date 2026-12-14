import Link from "next/link";
import { formatDate } from "@/lib/days";
import { Badge, Card, cn } from "./ui";

type Parade = { id: string; index: number; name: string; startTime: string; location: string | null; mine: number[] };

/** Persönliche Einteilung eines Aufzugstages – auf einen Blick: wann, wo, welcher Tanz. */
export function DayPlan({
  dayId,
  date,
  title,
  parades,
  names,
  highlight,
  changed,
}: {
  dayId: string;
  date: string;
  title: string | null;
  parades: Parade[];
  names: Map<number, string>;
  highlight?: boolean;
  changed?: boolean;
}) {
  const count = parades.reduce((s, p) => s + p.mine.length, 0);
  return (
    <Card className={cn("overflow-hidden", highlight && "ring-2 ring-gold-400")}>
      <Link href={`/tag/${dayId}`} className="flex items-center justify-between gap-3 bg-garde-700 px-4 py-3 text-white hover:bg-garde-800 sm:px-5">
        <div>
          <div className="font-display text-lg font-semibold">{formatDate(date)}</div>
          {title && <div className="text-sm text-garde-100">{title}</div>}
        </div>
        <div className="text-right">
          <div className="font-display text-2xl font-bold text-gold-300">{count}</div>
          <div className="text-xs text-garde-100">{count === 1 ? "Tanz" : "Tänze"}</div>
        </div>
      </Link>
      <div className="gold-rule" />
      {changed && <div className="bg-amber-50 px-5 py-1.5 text-xs text-amber-800">Diese Einteilung wurde nach der ersten Veröffentlichung geändert.</div>}
      <ul className="divide-y divide-beige-200">
        {parades.map((p) => (
          <li key={p.id} className="flex gap-4 px-4 py-3 sm:px-5">
            <div className="w-14 shrink-0 text-center">
              <div className="font-mono text-base font-semibold text-garde-800">{p.startTime}</div>
              <div className="text-[11px] text-muted">Aufzug {p.index}</div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-medium">{p.name}</div>
              {p.location && <div className="text-sm text-muted">📍 {p.location}</div>}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {p.mine.length ? (
                  p.mine.map((d) => <Badge key={d} tone="red" className="text-sm">{names.get(d)}</Badge>)
                ) : (
                  <span className="text-sm text-muted">Keine Einteilung</span>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
