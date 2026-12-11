"use client";

/**
 * Navigation du back-office : seules les rubriques permises au rôle sont montrées.
 * C'est un confort, pas une protection : chaque page et chaque action revérifient la permission.
 * - écran large : colonne à gauche ;
 * - mobile : rangée défilante sous l'en-tête.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import type { StaffRole } from "@/core/security/permissions";
import { cn } from "@/lib/utils";
import { adminSectionsFor } from "./sections";

export function isAdminSectionActive(pathname: string | null, href: string): boolean {
  if (pathname === null) return false;
  if (href === "/admin") return pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

type NavProps = { role: StaffRole; className?: string };

function AdminNavView({ role, className, pathname }: NavProps & { pathname: string | null }) {
  return (
    <nav aria-label="Rubriques du back-office" className={className}>
      <ul className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
        {adminSectionsFor(role).map(({ href, label, icon: Icon }) => {
          const active = isAdminSectionActive(pathname, href);
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-control px-3 text-[0.9375rem] font-semibold whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon aria-hidden className="size-5" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function AdminNavActive(props: NavProps) {
  return <AdminNavView {...props} pathname={usePathname()} />;
}

export function AdminNav(props: NavProps) {
  return (
    <Suspense fallback={<AdminNavView {...props} pathname={null} />}>
      <AdminNavActive {...props} />
    </Suspense>
  );
}
