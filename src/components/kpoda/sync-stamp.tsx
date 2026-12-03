import { CircleCheck, Hourglass } from "lucide-react";
import type { ReactNode } from "react";
import { formatSyncStamp } from "@/core/format/date";
import { cn } from "@/lib/utils";

/**
 * « Vérifié aujourd'hui à 06:12 » + bouton d'actualisation (charte : « Rassurant »).
 * `now` est passé explicitement : le calcul est fait au rendu, dans le fuseau de l'utilisateur.
 */
export function SyncStamp({
  at,
  now,
  timeZone,
  refresh,
  className,
}: {
  at: Date | null;
  now: Date;
  timeZone?: string;
  /** Bouton « Actualiser » (action serveur, à brancher à l'étape 6). */
  refresh?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2", className)}>
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
        {at ? (
          <CircleCheck aria-hidden className="size-4 text-ok" />
        ) : (
          <Hourglass aria-hidden className="size-4" />
        )}
        {at ? `Vérifié ${formatSyncStamp(at, now, timeZone)}` : "Pas encore vérifié"}
      </p>
      {refresh}
    </div>
  );
}
