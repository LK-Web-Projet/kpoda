import { BellOff, CircleCheck, Mail, MessageCircle, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ServiceSummaryCard } from "@/components/kpoda/services/service-summary-card";
import { SyncStamp } from "@/components/kpoda/sync-stamp";
import { TotalCard } from "@/components/kpoda/total-card";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getProfile } from "@/core/profile";
import { serviceStatus } from "@/core/service-status";
import { getSummary } from "@/core/use-cases";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { requireMember } from "@/server/auth/session";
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
  if (!profile.onboardedAt) redirect("/bienvenue/numero");

  const [summary, params] = await Promise.all([getSummary(serviceDeps(), { userId: session.userId, via: "web" }), searchParams]);
  const now = new Date();
  const lateCount = summary.services.reduce((n, s) => n + serviceStatus(s, now).lateCount, 0);
  const lastSync = summary.services
    .map((s) => s.lastSyncedAt)
    .filter((d): d is Date => d !== null)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const whatsappOn = isWhatsAppEnabled();
  const whatsapp = whatsappOn && profile.phoneVerified ? whatsAppLink("Mes factures") : null;
  // Même règle que l'envoi (src/core/notifications/dispatch.ts) : WhatsApp si possible, sinon email.
  const channel = whatsapp ? "whatsapp" : profile.email ? "email" : null;

  return (
    <div className="flex flex-col gap-5 py-2">
      <h1 className="font-heading text-2xl font-bold">Bonjour{profile.displayName ? ` ${profile.displayName}` : ""} 👋</h1>

      {params.bienvenue === "1" ? (
        <p role="status" className="flex items-start gap-2 rounded-control bg-ok-bg px-3.5 py-3 text-base font-medium text-ok">
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
          Tout est prêt ! Nous surveillons vos factures et vous prévenons à temps.
        </p>
      ) : null}

      {channel === null ? (
        <div className="flex flex-col gap-3 rounded-card bg-soon-bg p-4 text-soon sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2 text-base font-medium">
            <BellOff aria-hidden className="mt-0.5 size-5 shrink-0" />
            {whatsappOn
              ? "Les rappels sont désactivés : votre numéro WhatsApp n'est pas encore relié."
              : "WhatsApp est temporairement indisponible : nous ne pouvons pas vous envoyer de rappels pour le moment."}
          </p>
          {whatsappOn ? (
            <Link href="/parametres/whatsapp" className={buttonVariants({ size: "sm", className: "shrink-0" })}>
              Relier mon numéro
            </Link>
          ) : null}
        </div>
      ) : channel === "email" ? (
        <p className="flex items-start gap-2 rounded-card bg-card px-4 py-3 text-base ring-1 ring-border">
          <Mail aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
          <span>
            Vos rappels arrivent <strong className="font-semibold">par email</strong>
            {whatsappOn ? (
              <>
                .{" "}
                <Link href="/parametres/whatsapp" className="font-semibold text-primary underline-offset-4 hover:underline">
                  Les recevoir sur WhatsApp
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
        <section className="flex flex-col items-center gap-4 rounded-card bg-card p-6 text-center ring-1 ring-border">
          <p className="text-lg">Ajoutez votre première facture : électricité, eau, loyer…</p>
          <Link href="/services/ajouter" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden />
            Ajouter un service
          </Link>
        </section>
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

      {lastSync ? <SyncStamp at={lastSync} now={now} /> : null}
    </div>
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
