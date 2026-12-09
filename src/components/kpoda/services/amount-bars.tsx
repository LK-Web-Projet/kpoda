import { formatAmount, formatFcfa } from "@/core/format";

export type AmountBar = { readonly key: string; readonly label: string; readonly amount: number };

/**
 * Montants des dernières échéances (page d'un service, « statistiques simples ») :
 * une seule série, donc une seule teinte et pas de légende (le titre la nomme) ;
 * barres fines arrondies posées sur la ligne de base, espacées ; valeur au survol ; seule la
 * dernière valeur est écrite. Le dessin est masqué aux lecteurs d'écran, qui lisent un tableau
 * équivalent.
 */
export function AmountBars({ bars, title }: { bars: readonly AmountBar[]; title: string }) {
  if (bars.length < 2) return null;
  const max = Math.max(...bars.map((b) => b.amount), 1);
  const last = bars.at(-1);
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-base font-semibold">{title}</figcaption>
      <div aria-hidden className="flex h-40 items-end gap-[2px] border-b border-border px-1 pt-6">
        {bars.map((b) => (
          <div key={b.key} className="group relative flex h-full flex-1 flex-col items-center justify-end">
            <span className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-control bg-popover px-2 py-1 text-sm text-popover-foreground shadow-card ring-1 ring-border group-hover:block">
              {b.label} : {formatFcfa(b.amount)}
            </span>
            {/* Étiquette posée AU-DESSUS de la barre (position absolue) : elle ne prend pas de hauteur à la barre. */}
            <span className="relative w-full max-w-8 shrink-0 rounded-t-[4px] bg-primary" style={{ height: `${Math.max(4, (b.amount / max) * 100)}%` }}>
              {b === last ? (
                <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">
                  {formatAmount(b.amount)}
                </span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
      <div aria-hidden className="flex gap-[2px] px-1">
        {bars.map((b) => (
          <span key={b.key} className="flex-1 truncate text-center text-xs text-muted-foreground">
            {b.label}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Échéance</th>
            <th scope="col">Montant</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((b) => (
            <tr key={b.key}>
              <td>{b.label}</td>
              <td>{formatFcfa(b.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
