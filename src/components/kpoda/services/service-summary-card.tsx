import { CreditCard } from "lucide-react";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { ServiceCard } from "@/components/kpoda/service-card";
import { buttonVariants } from "@/components/ui/button";
import { serviceStatus } from "@/core/service-status";
import { type ServiceView, sharedByLabel } from "@/core/use-cases";
import { markDuePaidAction } from "@/server/actions/services";

/** « 1 facture à payer », « 2 échéances à payer », « 1 réabonnement à payer ». */
export function openCountLabel(count: number, kind: ServiceView["kind"]): string | undefined {
  if (count === 0) return undefined;
  const word = kind === "MANUAL" ? "échéance" : kind === "SUBSCRIPTION" ? "réabonnement" : "facture";
  return `${count} ${word}${count > 1 ? "s" : ""} à payer`;
}

/**
 * Carte d'un service suivi, avec ses actions rapides (maquette de l'accueil, idéé.md 12.3) :
 * [Payer] pour une facture d'un fournisseur, [J'ai payé] pour une échéance manuelle.
 * Service partagé par un proche : « Partagé par Awa », et jamais [J'ai payé] (lecture seule).
 */
export function ServiceSummaryCard({ service, now }: { service: ServiceView; now: Date }) {
  const s = serviceStatus(service, now);
  const next = service.openDues[0];
  const manual = service.kind === "MANUAL";
  const subtitle = [
    service.name === service.providerLabel && !service.muted ? null : service.providerLabel,
    service.shared ? sharedByLabel(service.shared.ownerName) : null,
    service.muted ? "rappels coupés" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <ServiceCard
      href={`/services/${service.followId}`}
      category={service.category}
      providerCode={service.providerCode}
      title={service.name}
      subtitle={subtitle || undefined}
      amount={s.amount}
      emptyText={s.status === "settled" ? "Rien à payer" : "Montant à définir"}
      status={s.status}
      statusLabel={s.label}
      hint={s.hint ?? undefined}
      countLabel={openCountLabel(service.openDues.length, service.kind)}
      actions={
        next ? (
          manual && service.shared ? null : manual ? (
            <ActionForm action={markDuePaidAction} hidden={{ dueId: next.id }}>
              <SubmitButton size="sm" variant="secondary" pendingLabel="Un instant…">
                J&apos;ai payé
              </SubmitButton>
            </ActionForm>
          ) : service.paymentUrl ? (
            <Link href={`/services/${service.followId}#payer`} className={buttonVariants({ size: "sm" })}>
              <CreditCard aria-hidden />
              Payer
            </Link>
          ) : null
        ) : null
      }
    />
  );
}
