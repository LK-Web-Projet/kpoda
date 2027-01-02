import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { InstallWelcome } from "@/components/kpoda/install-app";
import { Skeleton } from "@/components/ui/skeleton";
import { getProfile } from "@/core/profile";
import { requireMember } from "@/server/auth/session";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Installer Kpoda" };

const NEXT = "/accueil?bienvenue=1";

/**
 * Juste après l'inscription : proposer d'installer Kpoda sur l'appareil.
 * Android et ordinateur : un bouton. iPhone : les étapes en images. Déjà installée : on continue.
 * Facultatif : « Plus tard » mène à l'accueil, et l'invitation reste dans Réglages → Application.
 */
export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <p className="text-sm font-semibold text-primary">Inscription terminée</p>
        <h1 className="font-heading text-3xl font-extrabold">Gardez Kpoda sous la main</h1>
        <p className="text-lg text-muted-foreground">
          Installez-la sur votre téléphone : elle s&apos;ouvre d&apos;un seul geste, comme une application. Rien à télécharger dans un magasin
          d&apos;applications.
        </p>
      </header>
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Step />
      </Suspense>
    </div>
  );
}

async function Step() {
  const session = await requireMember();
  const profile = await getProfile(profileDeps(), session.userId);
  if (!profile.onboardedAt) redirect("/bienvenue/vous");
  return <InstallWelcome next={NEXT} />;
}
