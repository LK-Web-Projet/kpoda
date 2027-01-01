import Link from "next/link";
import { PublicFooter } from "@/components/kpoda/public-footer";
import { SkipLink } from "@/components/kpoda/skip-link";
import { VisitBeacon } from "@/components/kpoda/visit-beacon";
import { Wordmark } from "@/components/kpoda/wordmark";
import { buttonVariants } from "@/components/ui/button";

/** Pages publiques (la présentation est dans (vitrine)) : conditions, confidentialité, page de paiement partagée. */
export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SkipLink />
      <VisitBeacon />
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-4">
          <Wordmark />
          <Link href="/connexion" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Se connecter
          </Link>
        </div>
      </header>
      <main id="contenu" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        {children}
      </main>
      <PublicFooter />
    </>
  );
}
