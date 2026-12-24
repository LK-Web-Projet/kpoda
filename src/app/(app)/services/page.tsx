import { CircleCheck, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { categoryLabel } from "@/components/kpoda/category-icon";
import { type BrowserItem, ServiceBrowser } from "@/components/kpoda/services/service-browser";
import { ServiceSummaryCard } from "@/components/kpoda/services/service-summary-card";
import { ShareOffers } from "@/components/kpoda/services/share-offers";
import { buttonVariants } from "@/components/ui/button";
import { MascotNote } from "@/components/kpoda/troupe";

import { Skeleton } from "@/components/ui/skeleton";
import { filterItem } from "@/core/service-filter";
import { getSummary, listShareOffers, type ServiceView } from "@/core/use-cases";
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
  const item = (service: ServiceView): BrowserItem => ({
    ...filterItem({ ...service, categoryLabel: categoryLabel(service.category), sharedBy: service.shared?.ownerName ?? null }),
    id: service.followId,
    card: <ServiceSummaryCard service={service} now={now} />,
  });
  return (
    <>
      {params.retire === "1" || params.quitte === "1" ? (
        <p role="status" className="flex items-center gap-2 rounded-control bg-ok-bg px-3.5 py-3 text-base font-medium text-ok">
          <CircleCheck aria-hidden className="size-5" /> {params.quitte === "1" ? "C'est fait : vous ne voyez plus ces services." : "Service retiré."}
        </p>
      ) : null}
      <ShareOffers offers={offers} />
      {summary.services.length === 0 ? (
        <MascotNote ids={["sbee", "soneb", "loyer"]} title="Vous ne suivez encore aucun service">
          Touchez « Ajouter » pour commencer : électricité, eau, loyer, scolarité…
        </MascotNote>
      ) : null}
      <ServiceBrowser own={summary.services.map(item)} shared={summary.shared.map(item)} />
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
