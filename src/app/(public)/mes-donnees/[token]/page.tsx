import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { readDataExportLink } from "@/core/auth";
import { authDeps } from "@/server/auth/deps";

// Lien personnel : ni indexé, ni transmis comme référent.
export const metadata: Metadata = { title: "Mes données", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * « Télécharger mes données » sans se connecter : lien envoyé par l'équipe à l'adresse vérifiée du compte
 * (src/core/staff/data-requests.ts). Afficher la page ne donne rien : il faut toucher le bouton.
 */
export default function Page({ params, searchParams }: PageProps<"/mes-donnees/[token]">) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 py-4">
      <Suspense fallback={<Skeleton className="h-60 w-full rounded-card" />}>
        <Ready params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Ready({ params, searchParams }: PageProps<"/mes-donnees/[token]">) {
  const [{ token }, { limite }] = await Promise.all([params, searchParams]);
  const card = "flex flex-col gap-4 rounded-card bg-card p-5 ring-1 ring-border";

  if (!(await readDataExportLink(authDeps(), token))) {
    return (
      <section className={card}>
        <h1 className="font-heading text-2xl font-bold">Lien expiré</h1>
        <p className="text-base">
          Ce lien n&apos;est plus valable. Connectez-vous puis ouvrez Réglages → Mes données, ou demandez un nouveau lien au service client.
        </p>
        <Link href="/connexion" className={buttonVariants({ variant: "outline", className: "self-start" })}>
          Se connecter
        </Link>
      </section>
    );
  }
  return (
    <section className={card}>
      <h1 className="font-heading text-2xl font-bold">Vos données</h1>
      <p className="text-base">Un fichier avec tout ce que Kpoda sait de vous : profil, services, factures, proches, choix.</p>
      {limite === "1" ? (
        <p role="alert" className="rounded-control bg-late-bg px-3.5 py-3 text-base font-medium text-late">
          Vous avez déjà téléchargé vos données 3 fois aujourd&apos;hui. Réessayez demain.
        </p>
      ) : null}
      <form action={`/mes-donnees/${token}/fichier`} method="post">
        <Button type="submit" size="lg">
          <Download aria-hidden />
          Télécharger
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">Gardez ce fichier pour vous : il contient vos références et vos montants.</p>
    </section>
  );
}
