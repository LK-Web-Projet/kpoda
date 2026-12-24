import { formatAmount, formatFcfa } from "@/core/format";
import type { SpendingMonth } from "@/core/use-cases";

/**
 * Dépenses mois par mois : une seule série (une teinte, pas de légende : le titre la nomme),
 * barres fines arrondies posées sur la ligne de base, espacées de 2 px. Un mois sans facture
 * n'a pas de barre (on ne dessine pas ce qu'on ne sait pas). Seul le mois le plus cher porte
 * son montant ; les autres l'ont au survol ou au toucher. Le dessin est masqué aux lecteurs
 * d'écran, qui lisent un tableau équivalent.
 */
export function MonthlyChart({ months, title }: { months: readonly SpendingMonth[]; title: string }) {
  const max = Math.max(...months.map((m) => m.total), 1);
  // Jusqu'à 6 mois, les étiquettes tiennent en 14 px même sur un téléphone de 360 px ; au-delà, 12 px.
  const small = months.length > 6 ? "text-xs" : "text-sm";
  const peak = months.reduce<SpendingMonth | null>((best, m) => (m.total > 0 && (!best || m.total > best.total) ? m : best), null);
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-base font-semibold">{title}</figcaption>
      <div aria-hidden className="flex h-44 items-end gap-[2px] border-b border-border px-1 pt-6">
        {months.map((m) => (
          <div key={m.key} tabIndex={-1} className="group relative flex h-full flex-1 flex-col items-center justify-end">
            <span className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-control bg-popover px-2 py-1 text-sm text-popover-foreground shadow-card ring-1 ring-border group-hover:block group-focus:block">
              {m.fullLabel} : {m.total > 0 ? `${formatFcfa(m.total)} (${m.bills} ${m.bills > 1 ? "factures" : "facture"})` : "aucune facture"}
            </span>
            {m.total > 0 ? (
              // Étiquette posée AU-DESSUS de la barre (position absolue) : elle ne prend pas de hauteur à la barre.
              <span className="relative w-full max-w-8 shrink-0 rounded-t-[4px] bg-primary" style={{ height: `${Math.max(3, (m.total / max) * 100)}%` }}>
                {m === peak ? (
                  <span className={`absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap font-semibold tabular-nums text-foreground ${small}`}>
                    {formatAmount(m.total)}
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <div aria-hidden className="flex gap-[2px] px-1">
        {months.map((m) => (
          <span key={m.key} className={`flex-1 truncate text-center text-muted-foreground ${small}`}>
            {m.label}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Mois</th>
            <th scope="col">Dépenses</th>
            <th scope="col">Factures</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.key}>
              <td>{m.fullLabel}</td>
              <td>{formatFcfa(m.total)}</td>
              <td>{m.bills}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
