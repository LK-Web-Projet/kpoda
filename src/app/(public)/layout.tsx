import Link from "next/link";
import { SkipLink } from "@/components/kpoda/skip-link";
import { Wordmark } from "@/components/kpoda/wordmark";
import { buttonVariants } from "@/components/ui/button";

/** Pages publiques : présentation, conditions, confidentialité, page de paiement partagée. */
export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SkipLink />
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
      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>Kpoda – développé par lk.corp solution</p>
          <nav aria-label="Informations légales">
            <ul className="flex flex-wrap gap-x-5 gap-y-2">
              <li>
                <Link href="/conditions" className="underline-offset-4 hover:text-foreground hover:underline">
                  Conditions d&apos;utilisation
                </Link>
              </li>
              <li>
                <Link href="/confidentialite" className="underline-offset-4 hover:text-foreground hover:underline">
                  Confidentialité
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      </footer>
    </>
  );
}
