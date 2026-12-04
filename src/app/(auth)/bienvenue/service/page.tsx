import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OnboardingSteps } from "@/components/kpoda/onboarding-steps";
import { ProviderTile } from "@/components/kpoda/provider-tile";
import { AddServiceForm } from "@/components/kpoda/services/add-service-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getProfile } from "@/core/profile";
import { requireMember } from "@/server/auth/session";
import { providersOpenTo } from "@/server/services/catalog";
import { profileDeps } from "@/server/services/deps";
import { addServiceProvider, providerTileDescription, todayIso } from "@/server/services/forms";

export const metadata: Metadata = { title: "Votre premier service" };

/** Inscription, étape 2 : grandes tuiles, puis formulaire du fournisseur avec vérification immédiate. */
export default function Page({ searchParams }: PageProps<"/bienvenue/service">) {
  return (
    <div className="flex flex-col gap-6">
      <OnboardingSteps current={2} />
      <Suspense fallback={<Skeleton className="h-72 w-full" />}>
        <Step searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Step({ searchParams }: Pick<PageProps<"/bienvenue/service">, "searchParams">) {
  const session = await requireMember();
  const profile = await getProfile(profileDeps(), session.userId);
  if (profile.onboardedAt) redirect("/accueil");
  const [{ f }, open] = await Promise.all([searchParams, providersOpenTo(session.userId)]);
  const provider = typeof f === "string" ? open.find((p) => p.code === f.toUpperCase()) : undefined;

  if (provider) {
    return (
      <>
        <Link href="/bienvenue/service" className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline">
          <ArrowLeft aria-hidden className="size-5" />
          Autre service
        </Link>
        <h1 className="font-heading text-2xl font-extrabold">
          {provider.icon} {provider.label}
        </h1>
        <AddServiceForm provider={addServiceProvider(provider)} onboarding today={todayIso(new Date())} />
      </>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-extrabold">Votre premier service</h1>
        <p className="text-lg text-muted-foreground">Quelle facture voulez-vous suivre ?</p>
      </header>
      <ul className="grid grid-cols-2 gap-3">
        {open.map((p) => (
          <li key={p.code} className="flex">
            <ProviderTile
              href={`/bienvenue/service?f=${p.code}`}
              category={p.category}
              providerCode={p.code}
              label={p.shortLabel}
              description={providerTileDescription(p)}
              className="w-full"
            />
          </li>
        ))}
      </ul>
      <Link href="/bienvenue/rappels" className="inline-flex min-h-12 items-center self-center text-base font-semibold text-primary underline-offset-4 hover:underline">
        Plus tard
      </Link>
    </>
  );
}
