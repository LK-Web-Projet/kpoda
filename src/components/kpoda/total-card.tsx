import type { ReactNode } from "react";
import { formatAmount } from "@/core/format/money";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./status-badge";

/**
 * Carte du total à payer, en tête de l'accueil (charte : « Le montant d'abord »).
 * Fond de la couleur principale : indigo en clair, or en sombre.
 */
export function TotalCard({
  total,
  openCount,
  lateCount,
  action,
  className,
}: {
  total: number;
  /** Nombre d'échéances à payer. */
  openCount: number;
  /** Nombre d'échéances en retard (badge rouge si > 0). */
  lateCount: number;
  /** Action principale, ex. bouton « Recevoir sur WhatsApp ». */
  action?: ReactNode;
  className?: string;
}) {
  const nothingToPay = openCount === 0;
  return (
    <section
      aria-labelledby="total-a-payer"
      className={cn("rounded-card bg-primary p-5 text-primary-foreground shadow-card sm:p-6", className)}
    >
      <h2 id="total-a-payer" className="text-base font-semibold opacity-90">
        Total à payer
      </h2>
      <p className="mt-1 flex items-baseline gap-2 font-heading tabular-nums">
        <span className="text-4xl font-extrabold sm:text-[2.5rem]">{formatAmount(total)}</span>
        <span className="text-lg font-bold opacity-80">FCFA</span>
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {nothingToPay ? (
          <StatusBadge status="settled" label="Tout est réglé" />
        ) : (
          <span className="text-base font-medium opacity-90">
            {openCount === 1 ? "1 facture à payer" : `${openCount} factures à payer`}
          </span>
        )}
        {lateCount > 0 ? (
          <StatusBadge status="late" label={lateCount === 1 ? "1 en retard" : `${lateCount} en retard`} />
        ) : null}
      </div>
      {action ? <div className="mt-5">{action}</div> : null}
    </section>
  );
}
