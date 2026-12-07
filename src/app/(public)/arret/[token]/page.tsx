import { CircleCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { readContactUnsubscribe } from "@/core/use-cases";
import { unsubscribeContactAction } from "@/server/actions/contacts";
import { serviceDeps } from "@/server/services/deps";

// Lien personnel : ni indexé, ni transmis comme référent.
export const metadata: Metadata = { title: "Ne plus recevoir", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * « Ne plus recevoir » (lien en bas de chaque email envoyé à un proche ; idéé.md, section 11.3).
 * Pas de compte à créer, pas de connexion : un bouton. Afficher la page ne désinscrit pas
 * (les antivirus de messagerie ouvrent les liens) ; le clic, si.
 */
export default function Page({ params }: PageProps<"/arret/[token]">) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 py-4">
      <Suspense fallback={<Skeleton className="h-60 w-full rounded-card" />}>
        <Unsubscribe params={params} />
      </Suspense>
    </div>
  );
}

async function Unsubscribe({ params }: Pick<PageProps<"/arret/[token]">, "params">) {
  const { token } = await params;
  const info = await readContactUnsubscribe(serviceDeps(), { token });

  if (!info) {
    return (
      <section className="flex flex-col gap-3 rounded-card bg-card p-5 ring-1 ring-border">
        <h1 className="font-heading text-2xl font-bold">Lien invalide</h1>
        <p className="text-base">
          Ce lien n&apos;est pas valable : il a peut-être été coupé. Utilisez le lien « Ne plus recevoir » en bas du dernier email reçu.
        </p>
      </section>
    );
  }

  if (info.stopped) {
    return (
      <section className="flex flex-col gap-3 rounded-card bg-card p-5 ring-1 ring-border">
        <h1 className="flex items-center gap-2 font-heading text-2xl font-bold">
          <CircleCheck aria-hidden className="size-6 text-ok" />
          C&apos;est fait
        </h1>
        <p className="text-base">Vous ne recevez plus d&apos;emails de rappel de Kpoda à {info.emailMasked}.</p>
        <Discover />
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4 rounded-card bg-card p-5 ring-1 ring-border">
      <h1 className="font-heading text-2xl font-bold">Ne plus recevoir ces emails</h1>
      <p className="text-base">
        Un proche vous a ajouté pour recevoir un résumé des rappels de ses factures, à <strong className="font-semibold">{info.emailMasked}</strong>.
      </p>
      <ActionForm action={unsubscribeContactAction} hidden={{ token }}>
        <SubmitButton size="lg" pendingLabel="Un instant…">
          Ne plus recevoir
        </SubmitButton>
      </ActionForm>
      <p className="text-sm text-muted-foreground">Plus aucun rappel ne vous sera envoyé à cette adresse, de la part de personne.</p>
      <Discover />
    </section>
  );
}

function Discover() {
  return (
    <Link href="/" className={buttonVariants({ variant: "outline", className: "self-start" })}>
      Découvrir Kpoda pour vos propres factures
    </Link>
  );
}
