import { ArrowLeft, CalendarPlus, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarView } from "@/components/kpoda/calendar/calendar-view";
import { CalendarSummaryBand } from "@/components/kpoda/calendar/summary-band";
import { buttonVariants } from "@/components/ui/button";
import { MascotNote } from "@/components/kpoda/troupe";

import { Skeleton } from "@/components/ui/skeleton";
import { getCalendar } from "@/core/use-cases";
import { cn } from "@/lib/utils";
import { requireMember } from "@/server/auth/session";
import { serviceDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Calendrier" };

/** « Calendrier » : toutes les échéances du mois, jour par jour (les siennes et celles de ses proches). */
export default function Page({ searchParams }: PageProps<"/calendrier">) {
  return (
    <div className="flex flex-col gap-5 py-2">
      <Link href="/accueil" className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-5" />
        Accueil
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-bold">Calendrier</h1>
        <p className="text-base text-muted-foreground">Toutes vos échéances, jour par jour.</p>
      </header>
      <Suspense fallback={<CalendarSkeleton />}>
        <Calendar searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const NAV_BUTTON = "inline-flex size-12 shrink-0 items-center justify-center rounded-control bg-card ring-1 ring-border outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50";

async function Calendar({ searchParams }: Pick<PageProps<"/calendrier">, "searchParams">) {
  const session = await requireMember();
  const query = await searchParams;
  const calendar = await getCalendar(serviceDeps(), { userId: session.userId, month: query.mois, via: "web" });

  if (!calendar.hasServices && !calendar.hasShared) {
    return (
      <MascotNote
        ids={["ecole", "loyer", "tontine"]}
        title="Votre calendrier attend ses dates"
        action={
          <Link href="/services/ajouter" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden />
            Ajouter un service
          </Link>
        }
      >
        Ajoutez un service : électricité, eau, loyer… Chaque date limite viendra se placer ici.
      </MascotNote>
    );
  }

  return (
    <>
      <nav aria-label="Changer de mois" className="flex items-center justify-between gap-2">
        {calendar.previous ? (
          <Link href={`/calendrier?mois=${calendar.previous}`} aria-label="Mois précédent" className={NAV_BUTTON}>
            <ChevronLeft aria-hidden className="size-6" />
          </Link>
        ) : (
          <span className={cn(NAV_BUTTON, "opacity-40")} aria-hidden>
            <ChevronLeft className="size-6" />
          </span>
        )}
        <div className="flex min-w-0 flex-col items-center">
          <h2 className="font-heading text-2xl font-bold first-letter:uppercase" aria-live="polite">
            {calendar.label}
          </h2>
          {calendar.isCurrent ? null : (
            <Link href="/calendrier" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
              Revenir à aujourd&apos;hui
            </Link>
          )}
        </div>
        {calendar.next ? (
          <Link href={`/calendrier?mois=${calendar.next}`} aria-label="Mois suivant" className={NAV_BUTTON}>
            <ChevronRight aria-hidden className="size-6" />
          </Link>
        ) : (
          <span className={cn(NAV_BUTTON, "opacity-40")} aria-hidden>
            <ChevronRight className="size-6" />
          </span>
        )}
      </nav>

      <CalendarSummaryBand calendar={calendar} />

      <CalendarView key={calendar.month} entries={calendar.entries} month={calendar.month} today={calendar.today} hasShared={calendar.hasShared} />

      <section aria-labelledby="agenda" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
        <h2 id="agenda" className="font-heading text-lg font-bold">
          Dans l&apos;agenda de votre téléphone
        </h2>
        <p className="text-base text-muted-foreground">
          Un fichier à ouvrir : vos échéances des 12 prochains mois s&apos;ajoutent à votre agenda, avec un rappel la veille. Il ne se met pas à jour tout
          seul : refaites-le quand vous ajoutez un service.
        </p>
        <form method="post" action="/calendrier/agenda">
          <button type="submit" className={buttonVariants({ variant: "secondary", size: "lg", className: "w-full sm:w-auto" })}>
            <CalendarPlus aria-hidden />
            Ajouter à mon agenda
          </button>
        </form>
      </section>
    </>
  );
}

function CalendarSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Chargement du calendrier">
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-40 w-full rounded-card" />
      <Skeleton className="h-96 w-full rounded-card" />
    </div>
  );
}
