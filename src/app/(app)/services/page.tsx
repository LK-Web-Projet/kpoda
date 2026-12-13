import { CircleCheck, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ServiceSummaryCard } from "@/components/kpoda/services/service-summary-card";
import { ShareOffers } from "@/components/kpoda/services/share-offers";
import { SharedServices } from "@/components/kpoda/services/shared-services";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getSummary, listShareOffers } from "@/core/use-cases";
import { requireMember } from "@/server/auth/session";
import { serviceDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Mes services" };

export default function Page({ searchParams }: PageProps<"/services">) {
  return (
    <div className="flex flex-col gap-5 py-2">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-3xl font-bold">Mes services</h1>
        <Link href="/services/ajouter" className={buttonVariants({ size: "lg" })}>
          <Plus aria-hidden />
          Ajouter
        </Link>
      </header>
      <Suspense fallback={<ListSkeleton />}>
        <Services searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Services({ searchParams }: Pick<PageProps<"/services">, "searchParams">) {
  const session = await requireMember();
  const [summary, offers, params] = await Promise.all([
    getSummary(serviceDeps(), { userId: session.userId, via: "web" }),
    listShareOffers(serviceDeps(), { userId: session.userId }),
    searchParams,
  ]);
  const now = new Date();
  return (
    <>
      {params.retire === "1" || params.quitte === "1" ? (
        <p role="status" className="flex items-center gap-2 rounded-control bg-ok-bg px-3.5 py-3 text-base font-medium text-ok">
          <CircleCheck aria-hidden className="size-5" /> {params.quitte === "1" ? "C'est fait : vous ne voyez plus ces services." : "Service retiré."}
        </p>
      ) : null}
      <ShareOffers offers={offers} />
      {summary.services.length === 0 ? (
        <p className="rounded-card bg-card p-6 text-center text-lg ring-1 ring-border">
          Vous ne suivez encore aucun service. Touchez « Ajouter » pour commencer.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {summary.services.map((service) => (
            <li key={service.followId}>
              <ServiceSummaryCard service={service} now={now} />
            </li>
          ))}
        </ul>
      )}
      <SharedServices services={summary.shared} now={now} />
    </>
  );
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-32 w-full rounded-card" />
      <Skeleton className="h-32 w-full rounded-card" />
    </div>
  );
}
