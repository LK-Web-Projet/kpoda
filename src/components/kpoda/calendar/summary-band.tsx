import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { formatAmount } from "@/core/format/money";
import type { CalendarMonth } from "@/core/use-cases";
import { cn } from "@/lib/utils";

const MONTHS_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."] as const;
const fcfa = (n: number) => `${formatAmount(n)} FCFA`;
const short = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS_SHORT[Number(day.slice(5, 7)) - 1]}`;
const plusDays = (day: string, n: number) => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Bandeau du mois, en tête du calendrier : ce qu'il reste à payer, ce qui est déjà payé,
 * et la semaine la plus chargée. Seulement vos services (charte : « Le montant d'abord »).
 */
export function CalendarSummaryBand({ calendar }: { calendar: CalendarMonth }) {
  const { summary, lateBefore } = calendar;
  const monthName = calendar.label.split(" ")[0];
  const sure = summary.toPay + summary.paid;
  const paidPct = sure > 0 ? Math.round((summary.paid / sure) * 100) : 0;
  const max = Math.max(1, ...summary.weeks.map((w) => w.total));
  const busiest = summary.busiest === null ? null : summary.weeks[summary.busiest];

  return (
    <section aria-label={`Résumé de ${calendar.label}`} className="grid gap-5 rounded-card bg-hero p-5 text-hero-foreground shadow-card sm:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold opacity-90">Reste à payer en {monthName}, à vous</h2>
        <p className="flex items-baseline gap-2 font-heading tabular-nums">
          <span className="text-3xl font-extrabold sm:text-4xl">{formatAmount(summary.toPay)}</span>
          <span className="text-lg font-bold opacity-80">FCFA</span>
        </p>
        <p className="text-base opacity-90">
          {summary.openCount === 0
            ? "Rien à payer ce mois-ci"
            : `${summary.openCount} ${summary.openCount > 1 ? "échéances" : "échéance"}${summary.lateCount > 0 ? ` · ${summary.lateCount} en retard` : ""}`}
        </p>
        {summary.estimated > 0 ? <p className="text-sm opacity-85">Et environ {fcfa(summary.estimated)} de factures estimées (≈).</p> : null}
      </div>

      <div className="flex flex-col justify-center gap-2">
        <div
          role="progressbar"
          aria-label="Déjà payé ce mois-ci"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={paidPct}
          className="h-3.5 overflow-hidden rounded-full bg-hero-foreground/20"
        >
          <div className="h-full rounded-full bg-emerald-300" style={{ width: `${paidPct}%` }} />
        </div>
        <p className="flex flex-wrap justify-between gap-x-3 text-sm opacity-90">
          <span>Payé : {fcfa(summary.paid)}</span>
          <span>Sur {fcfa(sure)}</span>
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold opacity-90">Semaine la plus chargée</h3>
        <div aria-hidden className="flex h-12 items-end gap-1.5">
          {summary.weeks.map((w, i) => (
            <span
              key={w.start}
              className={cn("min-w-0 flex-1 rounded-t-[5px] rounded-b-[2px]", i === summary.busiest ? "bg-amber-300" : "bg-hero-foreground/35")}
              style={{ height: `${Math.max(8, Math.round((w.total / max) * 100))}%` }}
            />
          ))}
        </div>
        <p className="text-sm font-semibold">
          {busiest ? `Du ${short(busiest.start)} au ${short(plusDays(busiest.start, 6))} : ${fcfa(busiest.total)}` : "Rien de prévu"}
        </p>
      </div>

      {lateBefore.count > 0 ? (
        <p className="flex items-start gap-2 rounded-control bg-late-bg px-3.5 py-2.5 text-base font-medium text-late sm:col-span-full">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>
            Et {lateBefore.count === 1 ? "1 échéance" : `${lateBefore.count} échéances`} en retard des mois précédents : {fcfa(lateBefore.amount)}.{" "}
            <Link href="/accueil" className="font-semibold underline underline-offset-4">
              Les voir
            </Link>
          </span>
        </p>
      ) : null}
    </section>
  );
}
