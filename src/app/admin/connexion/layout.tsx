import { SkipLink } from "@/components/kpoda/skip-link";
import { Wordmark } from "@/components/kpoda/wordmark";

/** Connexion de l'équipe : une colonne centrée, clairement distincte de l'espace client. */
export default function StaffLoginLayout({ children }: LayoutProps<"/admin/connexion">) {
  return (
    <>
      <SkipLink />
      <div className="flex flex-1 flex-col items-center px-4 py-8 sm:justify-center">
        <div className="mb-8 flex items-center gap-2">
          <Wordmark href={null} className="text-3xl" />
          <span className="rounded-full bg-accent px-2.5 py-0.5 text-sm font-semibold text-accent-foreground">Admin</span>
        </div>
        <main id="contenu" className="w-full max-w-md">
          {children}
        </main>
      </div>
    </>
  );
}
