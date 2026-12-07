import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CategoryIcon } from "@/components/kpoda/category-icon";
import { ProviderTile } from "@/components/kpoda/provider-tile";
import { AddServiceForm } from "@/components/kpoda/services/add-service-form";
import { Skeleton } from "@/components/ui/skeleton";
import { requireMember } from "@/server/auth/session";
import { providersOpenTo } from "@/server/services/catalog";
import { addServiceProvider, providerTileDescription, todayIso } from "@/server/services/forms";

export const metadata: Metadata = { title: "Ajouter un service" };

/**
 * Ajouter un service : grandes tuiles (?f absent), puis le formulaire du fournisseur choisi.
 * Une seule action principale par écran (charte).
 */
export default function Page({ searchParams }: PageProps<"/services/ajouter">) {
  return (
    <div className="flex flex-col gap-6 py-2">
      <Suspense fallback={<AddSkeleton />}>
        <AddService searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AddService({ searchParams }: Pick<PageProps<"/services/ajouter">, "searchParams">) {
  const session = await requireMember();
  const { f } = await searchParams;
  const open = await providersOpenTo(session.userId);
  const code = typeof f === "string" ? f.toUpperCase() : null;

  if (code) {
    const provider = open.find((p) => p.code === code);
    if (!provider) notFound();
    return (
      <>
        <Link href="/services/ajouter" className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline">
          <ArrowLeft aria-hidden className="size-5" />
          Autre service
        </Link>
        <header className="flex items-center gap-3">
          <CategoryIcon category={provider.category} providerCode={provider.code} size="lg" />
          <div>
            <h1 className="font-heading text-2xl font-bold leading-tight">{provider.label}</h1>
            <p className="text-base text-muted-foreground">
              {provider.fetch ? "Nous vérifions vos factures chaque jour pour vous." : "Vous recevrez un rappel avant chaque échéance."}
            </p>
          </div>
        </header>
        <AddServiceForm provider={addServiceProvider(provider)} today={todayIso(new Date())} />
      </>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-bold">Ajouter un service</h1>
        <p className="text-lg text-muted-foreground">Que voulez-vous suivre ?</p>
      </header>
      {open.length === 0 ? (
        <p className="rounded-card bg-muted p-4 text-base">Aucun service n&apos;est encore disponible. Revenez bientôt !</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {open.map((p) => (
            <li key={p.code} className="flex">
              <ProviderTile
                href={`/services/ajouter?f=${p.code}`}
                category={p.category}
                providerCode={p.code}
                label={p.shortLabel}
                description={providerTileDescription(p)}
                className="w-full"
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function AddSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-9 w-2/3" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-card" />
        ))}
      </div>
    </div>
  );
}
