import Link from "next/link";
import { cn } from "@/components/ui";
import type { Formation, Group } from "@/lib/formations";

export type StageSeat = {
  key: string;
  dancerId?: string;
  name?: string;
  group?: Group | null;
  manual?: boolean;
  /** Pflichtposition, die frei ist. */
  missing?: boolean;
  /** Optionale Position, die gerade nicht besetzt wird (nur für Admins sichtbar). */
  inactive?: boolean;
  /** Führungsposition (nur Tanzerfahrene). */
  lead?: boolean;
  tiefschritt?: boolean;
};

const groupStyle: Record<Group, string> = {
  fk_goldhelm: "border-gold-500 bg-gold-300/70 text-ink",
  fk_dreispitz: "border-neutral-900 bg-neutral-800 text-white",
  reiterkorps: "border-garde-600 bg-garde-100 text-garde-900",
  suite: "border-beige-300 bg-white text-ink",
};

export const groupDot: Record<Group, string> = {
  fk_goldhelm: "bg-gold-400",
  fk_dreispitz: "bg-neutral-800",
  reiterkorps: "bg-garde-600",
  suite: "bg-white border border-beige-300",
};

/** Bühnenansicht einer Startformation: oben Zuschauer, unten Elferrat, links Reiter-, rechts Kommandantenseite. */
export function Stage({
  formation,
  seats,
  me,
  linkFor,
  selected,
}: {
  formation: Formation;
  seats: StageSeat[];
  me?: string | null;
  /** Nur für Admins: Link zum Bearbeiten einer Position. */
  linkFor?: (key: string) => string;
  selected?: string;
}) {
  const bySeat = new Map(seats.map((s) => [s.key, s]));
  return (
    <div>
      <p className="mb-1 text-center text-[11px] text-muted sm:hidden">← zum Verschieben seitlich wischen →</p>
      <div className="overflow-x-auto">
      <div className="min-w-[820px] overflow-hidden rounded-xl border border-beige-300 bg-beige-50">
        <div className="bg-garde-700 py-1.5 text-center text-[11px] font-bold tracking-[0.2em] text-white uppercase">Vorne · Zuschauer</div>
        <div className="flex">
          <SideLabel>Reiterseite · RS</SideLabel>
          <div
            className="relative aspect-[16/9] flex-1"
            style={{
              backgroundImage: "linear-gradient(var(--color-beige-200) 1px, transparent 1px), linear-gradient(90deg, var(--color-beige-200) 1px, transparent 1px)",
              backgroundSize: "24px 24px",
            }}
          >
            {formation.positions.map((p) => {
              const s = bySeat.get(p.key);
              if (!s) return null;
              if (s.inactive && !linkFor) return null;
              const mine = !!me && s.dancerId === me;
              const inner = (
                <>
                  <div className="flex items-center justify-between gap-1 text-[9px] leading-none font-semibold tracking-wide uppercase opacity-60">
                    <span className="truncate">{p.label}</span>
                    <span className="shrink-0">
                      {s.lead && <span title="Führung – nur Tanzerfahrene">★</span>}
                      {s.tiefschritt && <span title="Tiefschritte">⤓</span>}
                    </span>
                  </div>
                  <div
                    className="mt-1 leading-[1.15] font-bold break-words hyphens-none"
                    style={{ fontSize: nameSize(s.name) }}
                    title={s.name}
                  >
                    {s.name ?? (s.missing ? "frei" : "+")}
                    {s.manual && <span className="ml-0.5 text-gold-600" title="manuell gesetzt">✎</span>}
                  </div>
                </>
              );
              const cls = cn(
                "@container absolute block -translate-x-1/2 -translate-y-1/2 rounded-lg border-2 px-1.5 py-1.5 text-left shadow-sm transition",
                s.name && s.group ? groupStyle[s.group] : s.name ? "border-beige-300 bg-white" : "",
                !s.name && s.missing && "border-dashed border-garde-600 bg-garde-50 text-garde-700",
                !s.name && !s.missing && "border-dashed border-beige-300 bg-white/60 text-muted",
                mine && "z-10 ring-4 ring-garde-700",
                selected === p.key && "z-10 ring-4 ring-gold-500",
                linkFor && "hover:scale-105 hover:shadow-md",
              );
              const style = { left: `${p.x}%`, top: `${p.y}%`, width: `${formation.boxWidth}%` };
              return linkFor ? (
                <Link key={p.key} href={linkFor(p.key)} scroll={false} className={cls} style={style}>
                  {inner}
                </Link>
              ) : (
                <div key={p.key} className={cls} style={style}>
                  {inner}
                </div>
              );
            })}
          </div>
          <SideLabel>Kommandantenseite · KS</SideLabel>
        </div>
        <div className="bg-beige-200 py-1.5 text-center text-[11px] font-bold tracking-[0.2em] text-garde-800 uppercase">Hinten · Elferrat</div>
      </div>
      </div>
    </div>
  );
}

function SideLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex w-6 shrink-0 items-center justify-center bg-beige-100">
      <span className="text-[10px] font-bold tracking-[0.15em] whitespace-nowrap text-garde-800 uppercase [writing-mode:vertical-rl] rotate-180">{children}</span>
    </div>
  );
}

/**
 * Schriftgröße passend zur Platzbreite (Container-Query) und zum längsten Wort –
 * so passt jeder Name ohne Trennung mitten im Wort in seinen Platz.
 */
function nameSize(name?: string) {
  const longest = Math.max(4, ...(name ?? "").split(/\s+/).map((w) => w.length));
  return `clamp(9px, ${(100 / (longest * 0.72)).toFixed(1)}cqi, 15px)`;
}
