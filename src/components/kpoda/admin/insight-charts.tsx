/**
 * Graphiques de la rubrique « Données » : une seule teinte, la valeur toujours écrite, et un tableau
 * équivalent pour les lecteurs d'écran quand le dessin ne se lit pas (charte-graphique.md, graphiques).
 */
import { formatAmount } from "@/core/format";
import { type Cohort, percent, type ProviderTrend, type Retention } from "@/core/ops";
import { cn } from "@/lib/utils";

const SHORT_DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const shortDay = (day: string) => SHORT_DAY.format(new Date(day));
export const percentText = (value: number | null) => (value === null ? "—" : `${value} %`);

export type Step = { readonly label: string; readonly count: number; readonly detail?: string };

/** Barres horizontales : chaque ligne est une part de `total` (la première, en général). */
export function StepBars({ steps, total }: { steps: readonly Step[]; total: number }) {
  return (
    <ul className="flex flex-col gap-4">
      {steps.map((step) => {
        const share = percent(step.count, total);
        return (
          <li key={step.label} className="flex flex-col gap-1.5">
            <span className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">{step.label}</span>
              <span className="whitespace-nowrap tabular-nums">
                <span className="font-heading text-lg font-extrabold">{formatAmount(step.count)}</span>
                <span className="text-sm text-muted-foreground"> · {percentText(share)}</span>
              </span>
            </span>
            <span aria-hidden className="h-2.5 w-full overflow-hidden rounded-r-[4px] bg-muted">
              <span className="block h-full rounded-r-[4px] bg-primary" style={{ width: `${step.count > 0 ? Math.max(1, share ?? 0) : 0}%` }} />
            </span>
            {step.detail ? <span className="text-sm text-muted-foreground">{step.detail}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}

const cohortLabel = (cohort: Cohort, unit: Retention["unit"]) => (unit === "month" ? MONTH.format(new Date(cohort.start)) : `Semaine du ${shortDay(cohort.start)}`);

/** Un groupe de personnes par ligne : plus la case est foncée, plus elles sont nombreuses à être revenues. */
export function RetentionTable({ retention }: { retention: Retention }) {
  const word = retention.unit === "month" ? "mois" : "sem.";
  const span = retention.cohorts[0]?.cells.length ?? 0;
  return (
    // tabIndex : défilable au clavier quand l'écran est étroit.
    <div tabIndex={0} role="region" aria-label="Retour des personnes, groupe par groupe" className="overflow-x-auto rounded-control outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <table className="w-full min-w-[34rem] border-separate border-spacing-[2px] text-[0.9375rem]">
        <thead>
          <tr className="text-sm text-muted-foreground">
            <th scope="col" className="py-1 pr-2 text-left font-semibold">Arrivées</th>
            <th scope="col" className="px-2 text-right font-semibold">Personnes</th>
            {Array.from({ length: span - 1 }, (_, i) => (
              <th key={i} scope="col" className="px-2 text-center font-semibold whitespace-nowrap">
                + {i + 1} {word}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {retention.cohorts.map((cohort) => (
            <tr key={cohort.start}>
              <th scope="row" className="py-2 pr-2 text-left font-semibold whitespace-nowrap first-letter:uppercase">
                {cohortLabel(cohort, retention.unit)}
              </th>
              <td className="px-2 text-right tabular-nums">{cohort.size}</td>
              {cohort.cells.slice(1).map((cell, i) =>
                cell ? (
                  <td
                    key={i}
                    title={`${cell.people} sur ${cohort.size}${cell.running ? " (période en cours)" : ""}`}
                    className="rounded-[4px] px-2 text-center tabular-nums"
                    style={{ backgroundColor: `color-mix(in oklab, var(--primary) ${Math.round(cell.percent * 0.4)}%, var(--muted))` }}
                  >
                    {cell.percent} %{cell.running ? <span aria-label=" période en cours">*</span> : null}
                  </td>
                ) : (
                  <td key={i} aria-label="à venir" />
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const dayTone = (value: number) => (value >= 95 ? "bg-ok" : value >= 80 ? "bg-soon" : "bg-late");

/** Réussite jour par jour : une barre courte (et orange ou rouge) est un mauvais jour. */
export function ProviderStrip({ trend }: { trend: ProviderTrend }) {
  const troubled = trend.days.filter((d) => d.percent !== null && d.percent < 95);
  return (
    <>
      <div aria-hidden className="flex h-12 items-end gap-[2px]">
        {trend.days.map((day) => (
          <span key={day.day} className="group relative flex h-full flex-1 items-end rounded-t-[2px] bg-muted/60">
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-control bg-popover px-2 py-1 text-sm whitespace-nowrap text-popover-foreground shadow-card ring-1 ring-border group-hover:block">
              {shortDay(day.day)} : {day.percent === null ? "aucune vérification" : `${day.percent} % sur ${day.checks}`}
            </span>
            {day.percent === null ? null : <span className={cn("block w-full rounded-t-[2px]", dayTone(day.percent))} style={{ height: `${Math.max(12, day.percent)}%` }} />}
          </span>
        ))}
      </div>
      <p className="sr-only">
        {troubled.length === 0
          ? "Aucun jour en difficulté."
          : `Jours en difficulté : ${troubled.map((d) => `${shortDay(d.day)}, ${d.percent} % de réussite`).join(" ; ")}.`}
      </p>
    </>
  );
}
