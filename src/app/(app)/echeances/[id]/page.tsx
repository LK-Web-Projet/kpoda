import { ArrowLeft, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Amount } from "@/components/kpoda/amount";
import { CategoryIcon } from "@/components/kpoda/category-icon";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { CopyButton } from "@/components/kpoda/services/copy-button";
import { SharePaymentLink } from "@/components/kpoda/services/share-payment-link";
import { StatusBadge } from "@/components/kpoda/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { NotFoundError } from "@/core/errors";
import { formatDueHint, formatFullDate, formatSyncStamp } from "@/core/format";
import { type DueDetail, getDueDetail, sharedByLabel } from "@/core/use-cases";
import { markDuePaidAction } from "@/server/actions/services";
import { requireMember } from "@/server/auth/session";
import { serviceDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Échéance" };

/** Une échéance (documentation/idéé.md, section 12.2) : montant, solde, période, dates, chronologie. */
export default function Page({ params }: PageProps<"/echeances/[id]">) {
  return (
    <div className="flex flex-col gap-6 py-2">
      <Suspense fallback={<DueSkeleton />}>
        <Due params={params} />
      </Suspense>
    </div>
  );
}

async function Due({ params }: Pick<PageProps<"/echeances/[id]">, "params">) {
  const session = await requireMember();
  const { id } = await params;
  let detail: DueDetail;
  try {
    detail = await getDueDetail(serviceDeps(), { userId: session.userId, dueId: id });
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const { service, due, events } = detail;
  const now = new Date();
  const open = due.status === "OPEN" || due.status === "PARTIAL";
  const manual = due.source === "manual";
  const rows: Array<[string, string]> = [
    ...(due.amount !== null ? ([["Montant", `${due.amount.toLocaleString("fr-FR")} FCFA`]] as Array<[string, string]>) : []),
    ...(open && due.balance !== null && due.balance !== due.amount
      ? ([["Reste à payer", `${due.balance.toLocaleString("fr-FR")} FCFA`]] as Array<[string, string]>)
      : []),
    ...(due.periodStart && due.periodEnd
      ? ([["Période", `du ${formatFullDate(due.periodStart)} au ${formatFullDate(due.periodEnd)}`]] as Array<[string, string]>)
      : []),
    ...(due.dueDate || open ? ([["Date limite", due.dueDate ? formatFullDate(due.dueDate) : "Pas encore communiquée"]] as Array<[string, string]>) : []),
    ...(due.settledAt ? ([["Réglée le", formatFullDate(due.settledAt)]] as Array<[string, string]>) : []),
    [manual ? "Ajoutée le" : "Vue pour la première fois", formatFullDate(due.firstSeenAt)],
  ];

  return (
    <>
      <Link
        href={`/services/${service.followId}`}
        className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline"
      >
        <ArrowLeft aria-hidden className="size-5" />
        {service.name}
      </Link>

      <header className="flex flex-col gap-3 rounded-card bg-card p-5 shadow-card ring-1 ring-border">
        <div className="flex items-center gap-3">
          <CategoryIcon category={service.category} providerCode={service.providerCode} />
          <h1 className="font-heading text-xl font-bold leading-tight">{due.title ?? "Échéance"}</h1>
        </div>
        {open && due.balance !== null ? <Amount value={due.balance} size="xl" /> : due.amount !== null ? <Amount value={due.amount} size="xl" /> : null}
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={due.display} label={due.displayLabel} />
          {open && due.dueDate ? <span className="text-base font-medium text-muted-foreground">{formatDueHint(due.dueDate, now)}</span> : null}
        </div>
      </header>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-card bg-card p-4 text-base ring-1 ring-border">
        {rows.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      {open && !due.dueDate ? (
        <p role="note" className="rounded-control bg-soon-bg px-3.5 py-3 text-base font-medium text-soon">
          Le fournisseur n&apos;a pas encore donné la date limite de cette facture. Elle s&apos;affichera ici dès qu&apos;elle sera
          connue, et vous recevrez un rappel avant.
        </p>
      ) : null}

      {open ? (
        <section aria-label="Actions" className="flex flex-col gap-3">
          {!manual && service.reference ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-card p-4 ring-1 ring-border">
              <p className="flex flex-col">
                <span className="text-sm text-muted-foreground">Référence à saisir sur le site officiel</span>
                <span className="font-heading text-lg font-bold tracking-wider">{service.reference}</span>
              </p>
              <CopyButton value={service.reference} />
            </div>
          ) : null}
          {!manual && service.paymentUrl ? (
            <a href={service.paymentUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "lg" })}>
              <ExternalLink aria-hidden />
              Payer sur le site officiel
            </a>
          ) : null}
          {service.shared ? (
            <p className="text-sm text-muted-foreground">
              {sharedByLabel(service.shared.ownerName)} : seule cette personne peut indiquer que c&apos;est payé.
            </p>
          ) : (
            <ActionForm action={markDuePaidAction} hidden={{ dueId: due.id }}>
              {!manual ? (
                <p className="text-sm text-muted-foreground">
                  Déjà payée ? Elle sera marquée réglée tout de suite ; si le fournisseur la montre encore impayée dans 7 jours, nous vous le dirons.
                </p>
              ) : null}
              <SubmitButton variant={manual ? "default" : "outline"} size={manual ? "lg" : "default"} pendingLabel="Un instant…">
                J&apos;ai payé
              </SubmitButton>
            </ActionForm>
          )}
          {!manual && !service.shared ? <SharePaymentLink followId={service.followId} dueId={due.id} serviceName={service.providerLabel} /> : null}
        </section>
      ) : null}

      {events.length > 0 ? (
        <section aria-labelledby="chronologie" className="flex flex-col gap-3">
          <h2 id="chronologie" className="font-heading text-xl font-bold">
            Ce qui s&apos;est passé
          </h2>
          <ol className="flex flex-col gap-0 border-l-2 border-border pl-4">
            {events.map((event) => (
              <li key={event.id} className="relative pb-4 last:pb-0">
                <span aria-hidden className="absolute -left-[1.4rem] top-1.5 size-3 rounded-full bg-primary ring-4 ring-background" />
                <p className="text-base font-medium">{event.label}</p>
                <p className="text-sm text-muted-foreground">{formatSyncStamp(event.occurredAt, now)}</p>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}

function DueSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-40 w-full rounded-card" />
      <Skeleton className="h-32 w-full rounded-card" />
    </div>
  );
}
