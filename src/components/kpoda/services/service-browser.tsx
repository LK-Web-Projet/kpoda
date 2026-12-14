"use client";

/**
 * Liste de « Mes services » avec ses filtres : un bouton par type que la personne possède, et une recherche.
 * Les cartes viennent du serveur ; ici on choisit seulement lesquelles montrer. Sans JavaScript, tout est affiché.
 * Un seul service : ni filtre ni recherche, ils n'apporteraient rien.
 */
import { Search } from "lucide-react";
import { type ReactNode, useDeferredValue, useState } from "react";
import { SharedSection } from "@/components/kpoda/services/shared-section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type FilterItem, matchesSearch, serviceTypes } from "@/core/service-filter";

export type BrowserItem = FilterItem & { readonly id: string; readonly card: ReactNode };

const chip =
  "inline-flex min-h-11 items-center gap-2 rounded-full bg-card px-4 text-base font-medium ring-1 ring-border outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:ring-primary";

const countLabel = (n: number) => (n === 1 ? "1 service trouvé" : `${n} services trouvés`);

export function ServiceBrowser({ own, shared }: { own: readonly BrowserItem[]; shared: readonly BrowserItem[] }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const query = useDeferredValue(typed);

  const all = [...own, ...shared];
  const types = serviceTypes(all);
  // Dernier service de ce type retiré entre-temps : on revient à « Tous », jamais à une page vide sans raison.
  const type = types.some((t) => t.key === chosen) ? chosen : null;
  const keep = (item: BrowserItem) => (type === null || item.typeKey === type) && matchesSearch(item, query);
  const [mine, others] = [own.filter(keep), shared.filter(keep)];
  const found = mine.length + others.length;
  const filtering = type !== null || query.trim() !== "";
  const reset = () => {
    setChosen(null);
    setTyped("");
  };

  return (
    <>
      {all.length > 1 ? (
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Rechercher un service"
              placeholder="Rechercher un service"
              autoComplete="off"
              enterKeyHint="search"
              maxLength={60}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              // La liste est déjà à jour : « Entrée » range seulement le clavier du téléphone.
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              className="pl-11"
            />
          </div>
          {types.length > 1 ? (
            <div role="group" aria-label="Filtrer par type" className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={type === null} onClick={() => setChosen(null)} className={chip}>
                Tous <span className="text-sm tabular-nums opacity-80">{all.length}</span>
              </button>
              {types.map((t) => (
                <button key={t.key} type="button" aria-pressed={type === t.key} onClick={() => setChosen(type === t.key ? null : t.key)} className={chip}>
                  <span className="max-w-56 truncate">{t.label}</span> <span className="text-sm tabular-nums opacity-80">{t.count}</span>
                </button>
              ))}
            </div>
          ) : null}
          <p role="status" className={filtering && found > 0 ? "text-sm text-muted-foreground" : "sr-only"}>
            {filtering ? (found === 0 ? "Aucun service trouvé" : countLabel(found)) : ""}
          </p>
        </div>
      ) : null}

      {filtering && found === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card p-6 text-center ring-1 ring-border">
          <p className="text-lg font-semibold">Aucun service ne correspond</p>
          <p className="text-base text-muted-foreground">Essayez un autre mot, ou revenez à toute la liste.</p>
          <Button variant="outline" onClick={reset}>
            Tout afficher
          </Button>
        </div>
      ) : null}

      {mine.length > 0 ? <Cards items={mine} /> : null}
      {others.length > 0 ? (
        <SharedSection>
          <Cards items={others} />
        </SharedSection>
      ) : null}
    </>
  );
}

function Cards({ items }: { items: readonly BrowserItem[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.id}>{item.card}</li>
      ))}
    </ul>
  );
}
