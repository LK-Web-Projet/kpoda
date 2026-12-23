import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TermsForm } from "@/components/kpoda/auth/terms-form";
import { Troupe } from "@/components/kpoda/troupe";
import { Skeleton } from "@/components/ui/skeleton";
import { hasAcceptedTerms, requireUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Bienvenue" };

/**
 * Première connexion : acceptation des conditions (ConsentRecord).
 * Les étapes suivantes du parcours d'inscription (numéro WhatsApp, premier service, rappels)
 * arrivent avec les étapes 5 à 7 de la pipeline.
 */
export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Troupe className="mb-2 justify-start" />
        <h1 className="font-heading text-3xl font-extrabold">Bienvenue sur Kpoda</h1>
        <p className="text-lg text-muted-foreground">Une dernière chose avant de commencer.</p>
      </header>
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Consents />
      </Suspense>
    </div>
  );
}

async function Consents() {
  const session = await requireUser();
  if (await hasAcceptedTerms(session.userId)) redirect("/accueil");
  return <TermsForm />;
}
