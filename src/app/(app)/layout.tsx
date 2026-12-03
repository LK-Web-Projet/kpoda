import { BottomNav, TopNav } from "@/components/kpoda/app-nav";
import { SkipLink } from "@/components/kpoda/skip-link";
import { Wordmark } from "@/components/kpoda/wordmark";

/**
 * Espace client : en-tête + barre de navigation du bas (mobile).
 * Sur écran large, la navigation passe dans l'en-tête.
 * La vérification de session sera ajoutée à l'étape 3.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SkipLink />
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-4 px-4 md:h-16 md:max-w-5xl">
          <Wordmark href="/accueil" />
          <TopNav className="hidden md:block" />
        </div>
      </header>
      <main id="contenu" className="mx-auto w-full max-w-3xl flex-1 px-4 pt-4 pb-28 md:pb-10">
        {children}
      </main>
      <BottomNav className="md:hidden" />
    </>
  );
}
