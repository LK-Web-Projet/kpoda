import Link from "next/link";
import { Amount } from "@/components/kpoda/amount";
import { CategoryIcon } from "@/components/kpoda/category-icon";
import type { SpendingPeriod, SpendingService } from "@/core/use-cases";
import { spendingHref } from "./spending-filters";

/**
 * Répartition des dépenses par service : barres horizontales d'une seule teinte, triées
 * (la longueur porte la valeur ; l'identité est écrite en toutes lettres, pas en couleur).
 * Chaque ligne mène aux statistiques de ce service.
 */
export function ServiceShares({ services, period }: { services: readonly SpendingService[]; period: SpendingPeriod }) {
  if (services.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {services.map((s) => {
        const percent = Math.round(s.share * 100);
        return (
          <li key={s.followId}>
            <Link
              href={spendingHref({ service: s.followId, period })}
              className="flex flex-col gap-2 rounded-control px-2 py-2.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="flex items-center gap-3">
                <CategoryIcon category={s.category} providerCode={s.providerCode} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold [overflow-wrap:anywhere]">{s.name}</span>
                  <span className="block text-sm text-muted-foreground">
                    {s.providerLabel} · {s.bills} {s.bills > 1 ? "factures" : "facture"}
                  </span>
                </span>
                <span className="flex flex-col items-end">
                  <Amount value={s.total} size="sm" />
                  <span className="text-sm font-semibold tabular-nums text-muted-foreground">{percent} %</span>
                </span>
              </span>
              <span aria-hidden className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(2, percent)}%` }} />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
