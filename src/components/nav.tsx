"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "./ui";

export type NavItem = { href: string; label: string; exact?: boolean };

export function NavLinks({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav className="grid grid-cols-2 px-3 sm:flex sm:gap-2 sm:px-6">
      {items.map((i) => {
        const active = i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/");
        return (
          <Link
            key={i.href}
            href={i.href}
            className={cn(
              "whitespace-nowrap border-b-[3px] px-4 py-3 text-center text-base font-bold tracking-wide uppercase transition-colors",
              active ? "border-white text-white" : "border-transparent text-white/75 hover:text-white",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
