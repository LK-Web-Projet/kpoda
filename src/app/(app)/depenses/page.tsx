import { ArrowLeft, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MonthlyChart } from "@/components/kpoda/spending/monthly-chart";
import { ServiceShares } from "@/components/kpoda/spending/service-shares";
import { SpendingFilters } from "@/components/kpoda/spending/spending-filters";
import { SpendingTiles } from "@/components/kpoda/spending/spending-tiles";
import { buttonVariants } from "@/components/ui/button";
import { MascotNote } from "@/components/kpoda/troupe";

import { Skeleton } from "@/components/ui/skeleton";
import { NotFoundError } from "@/core/errors";
import { formatFcfa } from "@/core/format";
import { DEFAULT_SPENDING_PERIOD, getSpendingStats, isSpendingPeriod } from "@/core/use-cases";
import { requireMember } from "@/server/auth/session";
import { serviceDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Mes dépenses" };

/** « Mes dépenses » : combien coûtent ses services, filtrés par service et par période. */
export default function Page({ searchParams }: PageProps<"/depenses">) {
  return (
    <div className="flex flex-col gap-5 py-2">
      <Link href="/accueil" className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-5" />
        Accueil
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-bold">Mes dépenses</h1>
        <p className="text-base text-muted-foreground">Combien vous coûtent vos services, mois après mois.</p>
      </header>
      <Suspense fallback={<StatsSkeleton />}>
        <Stats searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const ID = /^[a-z0-9]{10,40}$/;

async function Stats({ searchParams }: Pick<PageProps<"/depenses">, "searchParams">) {
  const session = await requireMember();
  const query = await searchParams;
  const service = typeof query.service === "string" && ID.test(query.service) ? query.service : null;
  const period = isSpendingPeriod(query.periode) ? query.periode : DEFAULT_SPENDING_PERIOD;
  let stats;
  try {
    stats = await getSpendingStats(serviceDeps(), { userId: session.userId, followId: service, period, via: "web" });
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const now = new Date();

  if (stats.services.length === 0) {
    return (
      <MascotNote
        ids={["sbee", "soneb"]}
        title="Rien à compter pour l'instant"
        action={
          <Link href="/services/ajouter" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden />
            Ajouter un service
          </Link>
        }
      >
        Ajoutez un service : vous verrez ce qu&apos;il vous coûte, mois après mois.
      </MascotNote>
    );
  }

  const scope = stats.scopeName ?? "tous vos services";
  return (
    <>
      <SpendingFilters stats={stats} now={now} />

      {stats.bills === 0 ? (
        <p className="rounded-card bg-card p-5 text-base ring-1 ring-border">
          Aucune facture pour {scope} sur cette période. Essayez une période plus longue.
          {stats.since ? ` Les données commencent en ${stats.since}.` : null}
        </p>
      ) : (
        <>
          <SpendingTiles stats={stats} />

          <section aria-labelledby="par-mois" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
            <h2 id="par-mois" className="font-heading text-xl font-bold">
              Mois par mois
            </h2>
            <MonthlyChart months={stats.months} title={`Dépenses par mois – ${scope}`} />
            <details className="rounded-control bg-muted px-3.5 py-2">
              <summary className="flex min-h-10 cursor-pointer list-none items-center font-semibold text-primary [&::-webkit-details-marker]:hidden">
                Voir le détail mois par mois
              </summary>
              <ul className="flex flex-col divide-y divide-border pb-1">
                {[...stats.months].reverse().map((m) => (
                  <li key={m.key} className="flex items-baseline justify-between gap-3 py-2 text-base">
                    <span className="first-letter:uppercase">{m.fullLabel}</span>
                    <span className="tabular-nums">
                      {m.total > 0 ? (
                        <>
                          <strong className="font-semibold">{formatFcfa(m.total)}</strong>
                          <span className="text-sm text-muted-foreground">
                            {" "}
                            · {m.bills} {m.bills > 1 ? "factures" : "facture"}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">aucune facture</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          </section>

          {stats.followId === null && stats.byService.length > 0 ? (
            <section aria-labelledby="par-service" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
              <h2 id="par-service" className="font-heading text-xl font-bold">
                Par service
              </h2>
              <ServiceShares services={stats.byService} period={stats.period} />
            </section>
          ) : null}

          {stats.followId ? (
            <Link href={`/services/${stats.followId}`} className={buttonVariants({ variant: "outline", size: "lg", className: "self-start" })}>
              Voir les factures de ce service
            </Link>
          ) : null}
        </>
      )}

      <p className="text-sm text-muted-foreground">
        Une facture compte dans le mois qu&apos;elle concerne, qu&apos;elle soit déjà payée ou non. L&apos;historique commence au jour où chaque service a été
        ajouté à Kpoda{stats.since ? ` (premières données : ${stats.since})` : ""}.
      </p>
    </>
  );
}

function StatsSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-11 w-full rounded-full" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Skeleton className="h-28 w-full rounded-card" />
        <Skeleton className="h-28 w-full rounded-card" />
      </div>
      <Skeleton className="h-64 w-full rounded-card" />
    </div>
  );
}
