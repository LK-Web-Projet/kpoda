import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isSiteLinkValid } from "@/core/auth";
import { openSiteLinkAction } from "@/server/actions/auth";
import { authDeps } from "@/server/auth/deps";

// Lien personnel : ni indexé, ni transmis comme référent.
export const metadata: Metadata = { title: "Ouvrir Kpoda", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * Lien « Ouvrir le site » envoyé par le bot WhatsApp (idéé.md, section 11.2).
 * Afficher la page ne connecte pas (les aperçus de liens ouvrent les adresses tout seuls) :
 * il faut toucher « Se connecter ». Le lien ne sert qu'une fois, pendant 15 minutes.
 */
export default function Page({ params }: PageProps<"/connexion/lien/[token]">) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<Skeleton className="h-60 w-full rounded-card" />}>
        <SiteLink params={params} />
      </Suspense>
    </div>
  );
}

async function SiteLink({ params }: Pick<PageProps<"/connexion/lien/[token]">, "params">) {
  const { token } = await params;
  const valid = await isSiteLinkValid(authDeps(), token);

  if (!valid) {
    return (
      <section className="flex flex-col gap-3 rounded-card bg-card p-5 ring-1 ring-border">
        <h1 className="font-heading text-2xl font-bold">Lien plus valable</h1>
        <p className="text-base">
          Ce lien ne sert qu&apos;une fois, pendant 15 minutes. Pour en recevoir un nouveau, écrivez « site » au bot Kpoda sur
          WhatsApp.
        </p>
        <Link href="/connexion" className={buttonVariants({ variant: "outline", className: "self-start" })}>
          Se connecter autrement
        </Link>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4 rounded-card bg-card p-5 ring-1 ring-border">
      <h1 className="font-heading text-2xl font-bold">Ouvrir Kpoda</h1>
      <p className="text-base">Vous avez demandé ce lien sur WhatsApp. Touchez le bouton pour ouvrir votre compte.</p>
      <ActionForm action={openSiteLinkAction} hidden={{ token }}>
        <SubmitButton size="lg" pendingLabel="Connexion…">
          Se connecter
        </SubmitButton>
      </ActionForm>
      <p className="text-sm text-muted-foreground">Vous n&apos;avez rien demandé ? Ne touchez à rien : ce lien expirera tout seul.</p>
    </section>
  );
}
