import Link from "next/link";
import { CategoryIcon } from "@/components/kpoda/category-icon";
import { periodChipLabel, SPENDING_PERIODS, type SpendingPeriod, type SpendingStats } from "@/core/use-cases";
import { cn } from "@/lib/utils";

/**
 * Filtres de « Mes dépenses » : de simples liens (fonctionnent sans JavaScript, se partagent,
 * le bouton « retour » du téléphone revient au filtre d'avant). Une seule rangée par filtre,
 * qui défile à l'horizontale sur un petit écran.
 */
export function spendingHref(filters: { service?: string | null; period?: SpendingPeriod }): string {
  const params = new URLSearchParams();
  if (filters.service) params.set("service", filters.service);
  if (filters.period) params.set("periode", filters.period);
  const query = params.toString();
  return query ? `/depenses?${query}` : "/depenses";
}

const chip =
  "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-base font-semibold ring-1 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const chipOn = "bg-primary text-primary-foreground ring-primary";
const chipOff = "bg-card text-foreground ring-border hover:bg-muted";

export function SpendingFilters({ stats, now }: { stats: SpendingStats; now: Date }) {
  return (
    <div className="flex flex-col gap-3">
      <nav aria-label="Choisir le service" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <Link href={spendingHref({ period: stats.period })} aria-current={stats.followId === null ? "page" : undefined} className={cn(chip, stats.followId === null ? chipOn : chipOff)}>
          Tous mes services
        </Link>
        {stats.services.map((s) => {
          const active = stats.followId === s.followId;
          return (
            <Link
              key={s.followId}
              href={spendingHref({ service: s.followId, period: stats.period })}
              aria-current={active ? "page" : undefined}
              className={cn(chip, "pl-1.5", active ? chipOn : chipOff)}
            >
              <CategoryIcon category={s.category} providerCode={s.providerCode} size="sm" />
              {s.name}
            </Link>
          );
        })}
      </nav>
      <nav aria-label="Choisir la période" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {SPENDING_PERIODS.map((p) => {
          const active = stats.period === p;
          return (
            <Link
              key={p}
              href={spendingHref({ service: stats.followId, period: p })}
              aria-current={active ? "page" : undefined}
              className={cn(chip, active ? chipOn : chipOff)}
            >
              {periodChipLabel(p, now)}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
