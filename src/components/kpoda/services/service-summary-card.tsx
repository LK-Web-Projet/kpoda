import { CreditCard } from "lucide-react";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { ServiceCard } from "@/components/kpoda/service-card";
import { buttonVariants } from "@/components/ui/button";
import { serviceStatus } from "@/core/service-status";
import type { ServiceView } from "@/core/use-cases";
import { markDuePaidAction } from "@/server/actions/services";

/**
 * Carte d'un service suivi, avec ses actions rapides (maquette de l'accueil, idéé.md 12.3) :
 * [Payer] pour une facture d'un fournisseur, [J'ai payé] pour une échéance manuelle.
 */
export function ServiceSummaryCard({ service, now }: { service: ServiceView; now: Date }) {
  const s = serviceStatus(service, now);
  const next = service.openDues[0];
  const manual = service.kind === "MANUAL";
  const subtitle = service.name === service.providerLabel ? undefined : service.providerLabel;

  return (
    <ServiceCard
      href={`/services/${service.followId}`}
      category={service.category}
      providerCode={service.providerCode}
      title={service.name}
      subtitle={service.muted ? `${subtitle ?? service.providerLabel} · rappels coupés` : subtitle}
      amount={s.amount}
      emptyText={s.status === "settled" ? "Rien à payer" : "Montant à définir"}
      status={s.status}
      statusLabel={s.label}
      hint={s.hint ?? undefined}
      actions={
        next ? (
          manual ? (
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
