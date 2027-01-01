import { SkipLink } from "@/components/kpoda/skip-link";
import { VisitBeacon } from "@/components/kpoda/visit-beacon";
import { Wordmark } from "@/components/kpoda/wordmark";

/** Connexion et première configuration : une seule colonne, centrée, sans distraction. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SkipLink />
      <VisitBeacon />
      <div className="flex flex-1 flex-col items-center px-4 py-8 sm:justify-center">
        <div className="mb-8">
          <Wordmark className="text-3xl" />
        </div>
        <main id="contenu" className="w-full max-w-md">
          {children}
        </main>
      </div>
    </>
  );
}
