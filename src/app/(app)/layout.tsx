import { Info } from "lucide-react";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { BottomNav, TopNav } from "@/components/kpoda/app-nav";
import { NotificationBell } from "@/components/kpoda/notification-bell";
import { OpenRefresh } from "@/components/kpoda/open-refresh";
import { PushUpkeep } from "@/components/kpoda/push-notices";
import { SkipLink } from "@/components/kpoda/skip-link";
import { Wordmark } from "@/components/kpoda/wordmark";
import { Skeleton } from "@/components/ui/skeleton";
import { requireMember } from "@/server/auth/session";
import { currentSettings } from "@/server/ops/settings";

/**
 * Espace client : en-tête + barre de navigation du bas (mobile).
 * Sur écran large, la navigation passe dans l'en-tête.
 *
 * Le contenu n'est rendu qu'une fois la session vérifiée (et les conditions acceptées).
 * Ce contrôle s'ajoute à celui de chaque page et de chaque action : il ne le remplace pas.
 *
 * À droite de l'en-tête, la cloche : ses nouvelles, sur toutes les pages (/notifications).
 * En haut, le message de l'équipe s'il y en a un (back-office, Réglages).
 * Au chargement, <OpenRefresh /> revérifie les factures qui datent de plus d'une heure, et <PushUpkeep />
 * les notifications de l'appareil, si elles y sont activées.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SkipLink />
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-4 px-4 md:h-16 md:max-w-5xl">
          <Wordmark href="/accueil" />
          <div className="flex items-center gap-1">
            <TopNav className="hidden md:block" />
            <NotificationBell />
          </div>
        </div>
      </header>
      <main id="contenu" className="mx-auto w-full max-w-3xl flex-1 px-4 pt-4 pb-28 md:pb-10">
        <Suspense fallback={<ContentSkeleton />}>
          <MemberGate>{children}</MemberGate>
        </Suspense>
      </main>
      <BottomNav className="md:hidden" />
    </>
  );
}

async function MemberGate({ children }: { children: ReactNode }) {
  await requireMember();
  const notice = (await currentSettings())["site.notice"];
  return (
    <>
      {notice ? (
        <p role="status" className="mb-4 flex items-start gap-2 rounded-card bg-soon-bg p-4 text-base font-medium text-soon">
          <Info aria-hidden className="mt-0.5 size-5 shrink-0" />
          {notice}
        </p>
      ) : null}
      {children}
      <OpenRefresh />
      <PushUpkeep />
    </>
  );
}

function ContentSkeleton() {
  return (
    <div className="flex flex-col gap-4 py-6" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-36 w-full rounded-card" />
      <Skeleton className="h-24 w-full rounded-card" />
      <Skeleton className="h-24 w-full rounded-card" />
    </div>
  );
}
