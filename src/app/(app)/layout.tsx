import { Info } from "lucide-react";
import type { Viewport } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { BottomNav, TopNav } from "@/components/kpoda/app-nav";
import { AppOpen } from "@/components/kpoda/app-open";
import { InstallAnnouncement } from "@/components/kpoda/install-app";
import { NotificationBell } from "@/components/kpoda/notification-bell";
import { OpenRefresh } from "@/components/kpoda/open-refresh";
import { PushUpkeep } from "@/components/kpoda/push-notices";
import { SkipLink } from "@/components/kpoda/skip-link";
import { Wordmark } from "@/components/kpoda/wordmark";
import { Skeleton } from "@/components/ui/skeleton";
import { requireMember } from "@/server/auth/session";
import { currentSettings } from "@/server/ops/settings";

/** La page va jusqu'aux bords de l'écran : sans cela, iPhone ne donne pas la place de son trait d'accueil. */
export const viewport: Viewport = { viewportFit: "cover" };

/**
 * Espace client : en-tête + barre de navigation du bas (mobile).
 * Sur écran large, la navigation passe dans l'en-tête.
 * Sur iPhone (`ios:`), l'en-tête n'a pas de trait : le contenu se floute et s'efface dessous.
 *
 * Le contenu n'est rendu qu'une fois la session vérifiée (et les conditions acceptées).
 * Ce contrôle s'ajoute à celui de chaque page et de chaque action : il ne le remplace pas.
 *
 * À droite de l'en-tête, la cloche : ses nouvelles, sur toutes les pages (/notifications).
 * En haut, le message de l'équipe s'il y en a un (back-office, Réglages).
 * Au chargement, <OpenRefresh /> revérifie les factures qui datent de plus d'une heure, et <PushUpkeep />
 * les notifications de l'appareil, si elles y sont activées ; <AppOpen /> note une ouverture depuis l'icône.
 * <InstallAnnouncement /> : l'invitation à installer lancée depuis le back-office, une fois par appareil.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SkipLink />
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur supports-backdrop-filter:bg-background/80 max-md:ios:border-transparent max-md:ios:bg-transparent max-md:ios:backdrop-blur-none">
        {/* Le flou est sur ce fond, pas sur l'en-tête : sinon le verre de la cloche ne verrait rien derrière lui. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 -bottom-4 -z-10 hidden bg-background/88 mask-[linear-gradient(#000_76%,transparent)] backdrop-blur-md max-md:ios:block"
        />
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-4 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] md:h-16 md:max-w-5xl">
          <Wordmark href="/accueil" />
          <div className="flex items-center gap-1">
            <TopNav className="hidden md:block" />
            <NotificationBell />
          </div>
        </div>
      </header>
      <main id="contenu" className="mx-auto w-full max-w-3xl flex-1 pt-4 pr-[max(1rem,env(safe-area-inset-right))] pb-28 pl-[max(1rem,env(safe-area-inset-left))] md:pb-10">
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
  const settings = await currentSettings();
  const notice = settings["site.notice"];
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
      <AppOpen />
      <InstallAnnouncement launchedAt={settings["install.campaign"]} />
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
