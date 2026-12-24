import { Banknote, Car, HeartPulse, Landmark, type LucideIcon, Pin, Shield, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import type { CustomCategoryKind } from "@/core/use-cases/custom-categories";
import { cn } from "@/lib/utils";

/** Icône d'une catégorie écrite par la personne, devinée d'après ses mots (📌 sinon). */
const ICONS: Record<CustomCategoryKind, LucideIcon> = {
  vehicle: Car,
  insurance: ShieldCheck,
  credit: Banknote,
  health: HeartPulse,
  tax: Landmark,
  group: Users,
  security: Shield,
  other: Pin,
};

export function CustomCategoryIcon({ kind, className }: { kind: CustomCategoryKind; className?: string }) {
  const Icon = ICONS[kind];
  return (
    <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-control bg-cat-housing-bg text-cat-housing", className)}>
      <Icon aria-hidden className="size-6" />
    </span>
  );
}

/** Tuile « Vos catégories » de la page « Ajouter un service » : même forme que les tuiles des fournisseurs. */
export function CustomCategoryTile({ href, label, kind, count, className }: { href: string; label: string; kind: CustomCategoryKind; count: number; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "relative flex min-h-28 flex-col items-start justify-between gap-3 rounded-card bg-card p-4 text-left text-card-foreground shadow-card ring-1 ring-border outline-none transition hover:ring-input focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      <CustomCategoryIcon kind={kind} />
      <span className="flex flex-col">
        <span className="font-heading text-lg leading-tight font-bold [overflow-wrap:anywhere]">{label}</span>
        <span className="text-sm text-muted-foreground">{count === 1 ? "1 service suivi" : `${count} services suivis`}</span>
      </span>
    </Link>
  );
}
