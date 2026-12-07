import { ExternalLink, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Amount } from "@/components/kpoda/amount";
import { CategoryIcon } from "@/components/kpoda/category-icon";
import { CopyButton } from "@/components/kpoda/services/copy-button";
import { StatusBadge } from "@/components/kpoda/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { NotFoundError } from "@/core/errors";
import { formatFullDate } from "@/core/format";
import { openPaymentLink, type PaymentInfo } from "@/core/use-cases";
import { serviceDeps } from "@/server/services/deps";

// Lien personnel : ni indexé, ni transmis comme référent au site du fournisseur.
export const metadata: Metadata = { title: "Paiement", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * Page publique de paiement (documentation/idéé.md, section 11.7) : la référence à copier,
 * le montant, et le bouton vers le site officiel. Aucun nom, aucun compte Kpoda.
 */
export default function Page({ params }: PageProps<"/p/[token]">) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 py-4">
      <Suspense fallback={<Skeleton className="h-80 w-full rounded-card" />}>
        <Payment params={params} />
      </Suspense>
    </div>
  );
}

async function Payment({ params }: Pick<PageProps<"/p/[token]">, "params">) {
  const { token } = await params;
  let info: PaymentInfo;
  try {
    info = await openPaymentLink(serviceDeps(), { token, from: "whatsapp" });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return (
        <section className="flex flex-col gap-3 rounded-card bg-card p-5 ring-1 ring-border">
          <h1 className="font-heading text-2xl font-bold">Lien expiré</h1>
          <p className="text-base">
            Ce lien de paiement n&apos;est plus valable (il dure 30 jours). Demandez un nouveau lien à la personne qui vous l&apos;a envoyé.
          </p>
        </section>
      );
    }
    throw error;
  }

  return (
    <>
      <header className="flex items-center gap-3">
        <CategoryIcon category={info.category} providerCode={info.providerCode} size="lg" />
        <div>
          <h1 className="font-heading text-2xl font-bold leading-tight">{info.providerLabel}</h1>
          {info.dueTitle ? <p className="text-base text-muted-foreground">{info.dueTitle}</p> : null}
        </div>
      </header>

      <section className="flex flex-col gap-2 rounded-card bg-card p-5 shadow-card ring-1 ring-border">
        {info.settled ? (
          <StatusBadge status="settled" label="Déjà réglée, rien à payer" className="self-start" />
        ) : (
          <>
            <span className="text-base font-semibold text-muted-foreground">Montant à payer</span>
            <Amount value={info.amount} size="xl" />
            {info.dueDate ? <span className="text-base">avant le {formatFullDate(info.dueDate)}</span> : null}
          </>
        )}
      </section>

      {info.reference ? (
        <section className="flex flex-col gap-3 rounded-card bg-card p-5 ring-1 ring-border">
          <span className="text-base font-semibold">1. Copiez la référence abonné</span>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-heading text-2xl font-bold tracking-wider">{info.reference}</span>
            <CopyButton value={info.reference} />
          </div>
          <span className="text-base font-semibold">2. Payez sur le site officiel</span>
          {info.paymentUrl ? (
            <a href={info.paymentUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "lg" })}>
              <ExternalLink aria-hidden />
              Payer sur le site officiel
            </a>
          ) : (
            <p className="text-base">En agence ou par Mobile Money, avec cette référence.</p>
          )}
        </section>
      ) : null}

      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
        Kpoda ne prend jamais votre argent : vous payez directement le fournisseur, sur son site officiel.
      </p>
    </>
  );
}
