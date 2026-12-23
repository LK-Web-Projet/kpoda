import { ArrowDownRight, ArrowUpRight, CalendarCheck, Minus, Receipt, Timer } from "lucide-react";
import type { ReactNode } from "react";
import { Amount } from "@/components/kpoda/amount";
import { formatFcfa } from "@/core/format";
import type { SpendingStats } from "@/core/use-cases";

/**
 * Chiffres clés des dépenses : total et reste à payer, moyenne et tendance, plus haute / plus basse,
 * ponctualité. Les montants et les mots restent dans les couleurs du texte ; la tendance est dite
 * par une flèche ET des mots (jamais par la couleur seule, et sans rouge/vert : dépenser plus
 * n'est pas une « erreur »).
 */
function Tile({ label, children, footer }: { label: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-card bg-card p-4 ring-1 ring-border">
      <p className="text-sm font-semibold text-muted-foreground">{label}</p>
      <div>{children}</div>
      {footer ? <div className="text-sm text-muted-foreground">{footer}</div> : null}
    </div>
  );
}

function TrendLine({ trend, previousLabel }: { trend: number | null; previousLabel: string }) {
  if (trend === null) return <>Pas encore de période d&apos;avant pour comparer.</>;
  const percent = Math.round(Math.abs(trend) * 100);
  if (percent === 0) {
    return (
      <span className="inline-flex items-center gap-1">
        <Minus aria-hidden className="size-4" /> Stable par rapport {previousLabel}
      </span>
    );
  }
  const up = trend > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1 font-semibold text-foreground">
      <Icon aria-hidden className="size-4" />
      {up ? "En hausse" : "En baisse"} de {percent} % par rapport {previousLabel}
    </span>
  );
}

export function SpendingTiles({ stats }: { stats: SpendingStats }) {
  const previousLabel = stats.period === "year" ? "à la même période l'an dernier" : `aux ${stats.months.length} mois d'avant`;
  const { onTime, late, overdue, averageDaysToPay } = stats.punctuality;
  const settled = onTime + late;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Tile
        label={`Dépenses · ${stats.periodLabel.toLowerCase()}`}
        footer={
          // Une phrase qui passe à la ligne normalement (en « inline-flex », elle se coupait en colonnes à 360 px).
          <span className="flex items-start gap-1.5">
            <Receipt aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              {stats.bills} {stats.bills > 1 ? "factures" : "facture"}
              {stats.toPay > 0 ? <>, dont <strong className="font-semibold whitespace-nowrap text-foreground">{formatFcfa(stats.toPay)}</strong> encore à payer</> : null}
            </span>
          </span>
        }
      >
        <Amount value={stats.total} size="lg" />
      </Tile>

      <Tile label="En moyenne par mois" footer={<TrendLine trend={stats.trend} previousLabel={previousLabel} />}>
        {stats.averagePerMonth !== null ? <Amount value={stats.averagePerMonth} size="lg" /> : <span className="text-lg text-muted-foreground">—</span>}
        {stats.averagePerMonth !== null && stats.monthsWithData < stats.months.length ? (
          <p className="text-sm text-muted-foreground">
            Sur {stats.monthsWithData} mois avec des factures
          </p>
        ) : null}
      </Tile>

      {stats.highest ? (
        <Tile label="Facture la plus élevée" footer={stats.lowest ? <>La plus basse : {formatFcfa(stats.lowest.amount)} ({stats.lowest.serviceName}, {stats.lowest.month})</> : undefined}>
          <Amount value={stats.highest.amount} size="lg" />
          <p className="text-sm text-muted-foreground">
            {stats.highest.serviceName} · {stats.highest.month}
          </p>
        </Tile>
      ) : null}

      <Tile
        label="Paiements à temps"
        footer={
          averageDaysToPay !== null ? (
            <span className="inline-flex items-center gap-1">
              <Timer aria-hidden className="size-4" />
              Payées en moyenne {averageDaysToPay <= 0 ? "le jour même" : `${averageDaysToPay} ${averageDaysToPay > 1 ? "jours" : "jour"}`} après leur arrivée
            </span>
          ) : undefined
        }
      >
        {settled > 0 ? (
          <p className="inline-flex items-center gap-2 font-heading text-2xl font-bold tabular-nums">
            <CalendarCheck aria-hidden className="size-6 text-muted-foreground" />
            {onTime} sur {settled}
          </p>
        ) : (
          <p className="text-base text-muted-foreground">Aucune facture réglée sur la période.</p>
        )}
        {late > 0 || overdue > 0 ? (
          <p className="text-sm text-muted-foreground">
            {late > 0 ? `${late} ${late > 1 ? "payées" : "payée"} après la date limite` : null}
            {late > 0 && overdue > 0 ? " · " : null}
            {overdue > 0 ? `${overdue} encore en retard` : null}
          </p>
        ) : null}
      </Tile>
    </div>
  );
}
