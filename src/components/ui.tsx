import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cn(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function PageHeader({
  title,
  subtitle,
  back,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: { href: string; label: string };
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6">
      {back && (
        <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-sm text-garde-700 hover:underline">
          ← {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-garde-800 sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Card({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div className={cn("rounded-xl border border-beige-200 bg-white shadow-sm", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, right, sub }: { title: ReactNode; right?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-beige-200 px-4 py-3 sm:px-5">
      <div>
        <h2 className="font-display text-lg font-semibold text-garde-800">{title}</h2>
        {sub && <p className="text-sm text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

type Variant = "primary" | "secondary" | "ghost" | "danger" | "gold";
const variants: Record<Variant, string> = {
  primary: "bg-garde-700 text-white hover:bg-garde-800 shadow-sm",
  gold: "bg-gold-500 text-garde-900 hover:bg-gold-400 shadow-sm",
  secondary: "bg-white text-garde-800 border border-beige-300 hover:bg-beige-100",
  ghost: "text-garde-700 hover:bg-garde-50",
  danger: "bg-white text-garde-700 border border-garde-100 hover:bg-garde-50",
};
const sizes = { sm: "px-2.5 py-1 text-sm", md: "px-4 py-2 text-sm", lg: "px-5 py-3 text-base" };

export function buttonClass(variant: Variant = "primary", size: keyof typeof sizes = "md") {
  return cn(
    "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none",
    variants[variant],
    sizes[size],
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...rest
}: ComponentProps<"button"> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <button className={cn(buttonClass(variant, size), className)} {...rest} />;
}

export function LinkButton({
  variant = "primary",
  size = "md",
  className,
  ...rest
}: ComponentProps<typeof Link> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <Link className={cn(buttonClass(variant, size), className)} {...rest} />;
}

const badgeTones = {
  neutral: "bg-beige-100 text-ink border-beige-200",
  red: "bg-garde-50 text-garde-700 border-garde-100",
  gold: "bg-gold-300/40 text-gold-600 border-gold-300",
  green: "bg-emerald-50 text-emerald-700 border-emerald-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
};

export function Badge({ tone = "neutral", children, className }: { tone?: keyof typeof badgeTones; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium", badgeTones[tone], className)}>
      {children}
    </span>
  );
}

export function DayStatusBadge({ status }: { status: "draft" | "published" | "changed" }) {
  if (status === "published") return <Badge tone="green">Veröffentlicht</Badge>;
  if (status === "changed") return <Badge tone="amber">Geändert – nicht veröffentlicht</Badge>;
  return <Badge>Entwurf</Badge>;
}

export function DemoBadge() {
  return <Badge tone="gold">Demodaten</Badge>;
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "success"; children: ReactNode }) {
  const t = {
    info: "border-beige-300 bg-beige-100 text-ink",
    warn: "border-amber-300 bg-amber-50 text-amber-900",
    error: "border-garde-100 bg-garde-50 text-garde-800",
    success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  }[tone];
  return <div className={cn("mb-4 rounded-lg border px-4 py-3 text-sm", t)}>{children}</div>;
}

export const inputClass =
  "w-full rounded-lg border border-beige-300 bg-white px-3 py-2 text-sm shadow-inner shadow-beige-100 focus:border-gold-500 focus:outline-none";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="px-4 py-10 text-center text-sm text-muted">{children}</div>;
}

/** Wappen-ähnliches Signet (eigene, schlichte Gestaltung – kein offizielles Logo). */
export function Crest({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 46" className={className} aria-hidden>
      <path d="M20 2 37 8v14c0 11-7.5 18.5-17 22C10.5 40.5 3 33 3 22V8z" fill="#96141a" stroke="#c5a24a" strokeWidth="2.5" />
      <path d="M20 12l2.6 5.4 5.9.8-4.3 4.1 1 5.9L20 25.4l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" fill="#ead9a7" />
    </svg>
  );
}
