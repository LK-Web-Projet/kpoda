import { ChevronRight, ReceiptText } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { DueDisplayStatus } from "@/core/due-display";
import { cn } from "@/lib/utils";
import { Amount } from "./amount";
import { CategoryIcon, type ServiceCategory } from "./category-icon";
import { StatusBadge } from "./status-badge";

/**
 * Carte d'un service suivi (accueil, liste des services).
 * Toute la carte mène au détail ; les actions rapides (Payer, J'ai payé) restent cliquables
 * à part (lien « étiré » + actions au-dessus).
 */
export function ServiceCard({
  href,
  category,
  providerCode,
  title,
  subtitle,
  amount,
  status,
  statusLabel,
  hint,
  countLabel,
  emptyText = "Rien à payer",
  actions,
  className,
}: {
  href: string;
  category: ServiceCategory;
  providerCode?: string;
  /** Ex. « SBEE » */
  title: string;
  /** Libellé choisi par la personne, ex. « Maison de Fidjrossè » */
  subtitle?: string;
  /** Montant dû, ou null si rien à payer. */
  amount: number | null;
  status: DueDisplayStatus;
  statusLabel?: string;
  /** Ex. « avant le 07/12 », « dans 3 jours » */
  hint?: string;
  /** Nombre d'échéances ouvertes, en clair : « 2 factures à payer ». Absent : rien à payer. */
  countLabel?: string;
  /** Texte à la place du montant quand il est null (« Rien à payer », « Montant à définir »). */
  emptyText?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <article
      className={cn(
        "relative flex flex-col gap-3 rounded-card bg-card p-4 text-card-foreground shadow-card ring-1 ring-border transition-colors has-[a.stretched:hover]:ring-input",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <CategoryIcon category={category} providerCode={providerCode} />
        <div className="min-w-0 flex-1">
          <h3 className="font-heading text-lg font-bold leading-tight">
            <Link
              href={href}
              className="stretched rounded-sm outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
            >
              {title}
            </Link>
          </h3>
          {subtitle ? <p className="truncate text-sm text-muted-foreground">{subtitle}</p> : null}
        </div>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-col gap-1">
          {amount !== null ? <Amount value={amount} size="md" /> : <span className="text-base text-muted-foreground">{emptyText}</span>}
          {countLabel ? (
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-foreground">
              <ReceiptText aria-hidden className="size-4 text-muted-foreground" />
              {countLabel}
            </span>
          ) : null}
        </div>
        <StatusBadge status={status} label={statusLabel} />
      </div>

      {hint ? <p className="-mt-1 text-sm font-medium text-muted-foreground">{hint}</p> : null}

      {actions ? <div className="relative z-10 flex flex-wrap gap-2">{actions}</div> : null}
    </article>
  );
}
