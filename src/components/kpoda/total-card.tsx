import type { ReactNode } from "react";
import { formatAmount } from "@/core/format/money";
import { sharedCountLabel, sharedMoreLabel, sharedStatusLabel, type SharedDigest } from "@/core/shared-digest";
import { cn } from "@/lib/utils";
import { Mascot } from "./mascot";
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
  shared,
  cheer = false,
  className,
}: {
  total: number;
  /** Nombre d'échéances à payer. */
  openCount: number;
  /** Nombre d'échéances en retard (badge rouge si > 0). */
  lateCount: number;
  /** Action principale, ex. bouton « Recevoir sur WhatsApp ». */
  action?: ReactNode;
  /** « Chez vos proches » : les services qu'on vous partage, hors du total. */
  shared?: SharedDigest;
  /** Personnage content quand tout est réglé (seulement si l'on suit des services : sinon, rien n'est « réglé »). */
  cheer?: boolean;
  className?: string;
}) {
  const nothingToPay = openCount === 0;
  return (
    <section
      aria-labelledby="total-a-payer"
      className={cn("rounded-card bg-hero p-5 text-hero-foreground shadow-card sm:p-6", className)}
    >
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 id="total-a-payer" className="text-base font-semibold opacity-90">
            Total à payer
          </h2>
          <p className="mt-1 flex items-baseline gap-2 font-heading tabular-nums">
            <span className="text-4xl font-extrabold sm:text-[2.5rem]">{formatAmount(total)}</span>
            <span className="text-lg font-bold opacity-80">FCFA</span>
          </p>
        </div>
        {/* Rien à payer : un personnage content, comme sur la page de présentation. */}
        {nothingToPay && cheer ? <Mascot id="sbee" className="-mb-2 w-14 shrink-0" /> : null}
      </div>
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
      {shared && shared.lines.length > 0 ? <SharedLines shared={shared} /> : null}
    </section>
  );
}

/** Une ligne par proche ; la toucher descend à « Partagés avec vous ». */
function SharedLines({ shared }: { shared: SharedDigest }) {
  const more = sharedMoreLabel(shared.more);
  return (
    <div className="mt-5 border-t border-hero-foreground/20 pt-4">
      <h3 className="text-sm font-semibold opacity-90">Chez vos proches</h3>
      <p className="text-sm opacity-80">Pour information : pas compté dans votre total.</p>
      <ul className="mt-2 flex flex-col">
        {shared.lines.map((line) => (
          <li key={line.key}>
            <a
              href="#partages-avec-vous"
              className="-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-hero-foreground/10 focus-visible:outline-2 focus-visible:outline-hero-foreground"
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold">{line.who}</span>
                <span className="block text-sm tabular-nums opacity-85">
                  {sharedCountLabel(line)}
                  {line.openCount > 0 && line.amount !== null ? ` · ${formatAmount(line.amount)}\u00A0FCFA` : null}
                </span>
              </span>
              <StatusBadge status={line.status} label={sharedStatusLabel(line)} className="shrink-0" />
            </a>
          </li>
        ))}
      </ul>
      {more ? <p className="mt-1 text-sm opacity-80">{more}</p> : null}
    </div>
  );
}
