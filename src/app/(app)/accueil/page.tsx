import { BellOff, CalendarDays, ChartColumn, ChevronRight, Mail, MessageCircle, Plus, Send } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { HomeInvites } from "@/components/kpoda/push-notices";
import { ServiceSummaryCard } from "@/components/kpoda/services/service-summary-card";
import { ShareOffers } from "@/components/kpoda/services/share-offers";
import { SharedServices } from "@/components/kpoda/services/shared-services";
import { SyncStamp } from "@/components/kpoda/sync-stamp";
import { TotalCard } from "@/components/kpoda/total-card";
import { sharedDigest } from "@/core/shared-digest";
import { buttonVariants } from "@/components/ui/button";
import { MascotNote, Troupe } from "@/components/kpoda/troupe";
import { Skeleton } from "@/components/ui/skeleton";
import { effectiveChannels, getProfile } from "@/core/profile";
import { serviceStatus } from "@/core/service-status";
import { getSummary, listShareOffers } from "@/core/use-cases";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { sendSummaryEmailAction } from "@/server/actions/services";
import { requireMember } from "@/server/auth/session";
import { pushStateOf } from "@/server/push/state";
import { profileDeps, serviceDeps } from "@/server/services/deps";
import { whatsAppLink } from "@/server/whatsapp-link";

export const metadata: Metadata = { title: "Accueil" };

/** Tableau de bord (documentation/idéé.md, sections 12.2 et 12.3) : le montant d'abord. */
export default function Page({ searchParams }: PageProps<"/accueil">) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Home searchParams={searchParams} />
    </Suspense>
  );
}

async function Home({ searchParams }: Pick<PageProps<"/accueil">, "searchParams">) {
  const session = await requireMember();
  const profile = await getProfile(profileDeps(), session.userId);
  // Inscription pas encore terminée : on reprend le parcours (une seule fois).
  if (!profile.onboardedAt) redirect("/bienvenue/vous");

  const [summary, offers, params] = await Promise.all([
    getSummary(serviceDeps(), { userId: session.userId, via: "web" }),
    listShareOffers(serviceDeps(), { userId: session.userId }),
    searchParams,
  ]);
  // Proposé une fois un service ajouté, jamais avant : on sait alors de quoi on sera prévenu.
  const push = summary.services.length + summary.shared.length > 0 ? await pushStateOf(session.sessionId) : null;
  const now = new Date();
  const lateCount = summary.services.reduce((n, s) => n + serviceStatus(s, now).lateCount, 0);
  const lastSync = [...summary.services, ...summary.shared]
    .map((s) => s.lastSyncedAt)
    .filter((d): d is Date => d !== null)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const whatsappOn = isWhatsAppEnabled();
  const whatsapp = whatsappOn && profile.phoneVerified ? whatsAppLink("Mes factures") : null;
  // Même règle que l'envoi : les moyens cochés, vérifiés et disponibles (Mon profil).
  const channels = effectiveChannels(profile, whatsappOn);

  return (
    <div className="flex flex-col gap-5 py-2">
      <h1 className="font-heading text-2xl font-bold">Bonjour{profile.displayName ? ` ${profile.displayName}` : ""} 👋</h1>

      {params.bienvenue === "1" ? (
        <div role="status" className="flex flex-col items-center gap-3 rounded-card bg-ok-bg px-4 pt-5 pb-4 text-center text-ok">
          <Troupe />
          <p className="text-base font-semibold text-balance">Tout est prêt ! Nous surveillons vos factures et vous prévenons à temps.</p>
        </div>
      ) : null}

      <ShareOffers offers={offers} />

      {channels.length === 0 ? (
        <div className="flex flex-col gap-3 rounded-card bg-soon-bg p-4 text-soon sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2 text-base font-medium">
            <BellOff aria-hidden className="mt-0.5 size-5 shrink-0" />
            Vous ne recevez aucun rappel pour le moment : choisissez où les recevoir.
          </p>
          <Link href="/parametres/rappels" className={buttonVariants({ size: "sm", className: "shrink-0" })}>
            Choisir
          </Link>
        </div>
      ) : channels.length === 1 && channels[0] === "email" ? (
        <p className="flex items-start gap-2 rounded-card bg-card px-4 py-3 text-base ring-1 ring-border">
          <Mail aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
          <span>
            Vos rappels arrivent <strong className="font-semibold">par email</strong>
            {whatsappOn ? (
              <>
                .{" "}
                <Link href="/parametres/rappels" className="font-semibold text-primary underline-offset-4 hover:underline">
                  Les recevoir aussi sur WhatsApp
                </Link>
              </>
            ) : (
              " (WhatsApp : bientôt disponible)."
            )}
          </span>
        </p>
      ) : null}

      <TotalCard
        total={summary.amountDue}
        openCount={summary.openDues}
        lateCount={lateCount}
        shared={sharedDigest(summary.shared)}
        cheer={summary.services.length > 0}
        action={
          whatsapp ? (
            <a
              href={whatsapp.href}
              target={whatsapp.simulated ? undefined : "_blank"}
              rel="noopener noreferrer"
              className={buttonVariants({ variant: "secondary", size: "lg", className: "w-full sm:w-auto" })}
            >
              <MessageCircle aria-hidden />
              Recevoir sur WhatsApp
            </a>
          ) : undefined
        }
      />

      {summary.services.length === 0 ? (
        <MascotNote
          ids={["sbee", "soneb", "loyer"]}
          title="Présentez-nous votre première facture"
          action={
            <Link href="/services/ajouter" className={buttonVariants({ size: "lg" })}>
              <Plus aria-hidden />
              Ajouter un service
            </Link>
          }
        >
          Électricité, eau, loyer… Nous la surveillons, et vous prévenons avant la date limite.
        </MascotNote>
      ) : (
        <section aria-labelledby="mes-services" className="flex flex-col gap-3">
          <h2 id="mes-services" className="sr-only">
            Mes services
          </h2>
          {summary.services.map((service) => (
            <ServiceSummaryCard key={service.followId} service={service} now={now} />
          ))}
        </section>
      )}

      <SharedServices services={summary.shared} now={now} />

      <HomeInvites push={push} />

      {summary.services.length + summary.shared.length > 0 ? <CalendarLink /> : null}

      {summary.services.length > 0 ? <SpendingLink /> : null}

      {summary.services.length > 0 ? <SummaryEmailCard hasEmail={profile.email !== null} /> : null}

      {lastSync ? <SyncStamp at={lastSync} now={now} /> : null}
    </div>
  );
}

/** Accès au « Calendrier » : toutes les échéances du mois, jour par jour. */
function CalendarLink() {
  return (
    <Link
      href="/calendrier"
      className="flex items-center gap-3 rounded-card bg-card p-4 ring-1 ring-border outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-control bg-accent text-accent-foreground">
        <CalendarDays aria-hidden className="size-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-heading text-lg font-bold">Calendrier</span>
        <span className="block text-sm text-muted-foreground">Toutes vos échéances du mois, jour par jour.</span>
      </span>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}

/** Accès à « Mes dépenses » : combien coûtent ses services, mois après mois. */
function SpendingLink() {
  return (
    <Link
      href="/depenses"
      className="flex items-center gap-3 rounded-card bg-card p-4 ring-1 ring-border outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-control bg-accent text-accent-foreground">
        <ChartColumn aria-hidden className="size-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-heading text-lg font-bold">Mes dépenses</span>
        <span className="block text-sm text-muted-foreground">Combien vous coûtent vos services, mois par mois.</span>
      </span>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}

/** « M'envoyer mon résumé » : le point de toutes ses factures, tout de suite, par email. */
function SummaryEmailCard({ hasEmail }: { hasEmail: boolean }) {
  return (
    <section aria-labelledby="resume-email" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
      <div className="flex items-start gap-2">
        <Mail aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        <div>
          <h2 id="resume-email" className="text-base font-semibold">
            Mon résumé par email
          </h2>
          <p className="text-sm text-muted-foreground">Recevez tout de suite le point de toutes vos factures : total, montants et dates limites.</p>
        </div>
      </div>
      {hasEmail ? (
        <ActionForm action={sendSummaryEmailAction}>
          <SubmitButton variant="secondary" className="w-full sm:w-auto sm:self-start" pendingLabel="Envoi en cours…">
            <Send aria-hidden />
            M&apos;envoyer mon résumé
          </SubmitButton>
        </ActionForm>
      ) : (
        <Link href="/parametres/email" className={buttonVariants({ variant: "secondary", className: "w-full sm:w-auto sm:self-start" })}>
          Ajouter mon adresse email
        </Link>
      )}
    </section>
  );
}

function HomeSkeleton() {
  return (
    <div className="flex flex-col gap-4 py-2" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-40 w-full rounded-card" />
      <Skeleton className="h-32 w-full rounded-card" />
      <Skeleton className="h-32 w-full rounded-card" />
    </div>
  );
}
