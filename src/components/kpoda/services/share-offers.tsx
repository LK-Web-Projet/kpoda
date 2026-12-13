import { Handshake } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import type { ShareOffer } from "@/core/use-cases";
import { answerShareOfferAction } from "@/server/actions/sharing";

/**
 * « Awa partage 2 services avec vous » : [Accepter] [Refuser] (étape 9 bis).
 * Avant l'accord, rien d'autre n'est montré : ni nom de service, ni montant.
 */
export function ShareOffers({ offers }: { offers: readonly ShareOffer[] }) {
  if (offers.length === 0) return null;
  return (
    <section aria-label="Services partagés avec vous : votre réponse" className="flex flex-col gap-3">
      {offers.map((offer) => (
        <div key={offer.id} className="flex flex-col gap-3 rounded-card bg-accent p-4 text-accent-foreground ring-1 ring-border">
          <div className="flex items-start gap-3">
            <Handshake aria-hidden className="mt-0.5 size-6 shrink-0" />
            <div className="flex flex-col gap-1">
              <h2 className="font-heading text-lg font-bold">
                {offer.ownerName ?? "Un proche"} partage {offer.services === 1 ? "1 service" : `${offer.services} services`} avec vous
              </h2>
              <p className="text-base">
                Si vous acceptez, vous verrez ces factures ici, en lecture seule, et vous recevrez leurs rappels. Vous pourrez arrêter à tout moment.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <ActionForm action={answerShareOfferAction} hidden={{ offerId: offer.id, answer: "oui" }}>
              <SubmitButton className="w-full sm:w-auto" pendingLabel="Un instant…">
                Accepter
              </SubmitButton>
            </ActionForm>
            <ActionForm action={answerShareOfferAction} hidden={{ offerId: offer.id, answer: "non" }}>
              <SubmitButton variant="outline" className="w-full sm:w-auto" pendingLabel="Un instant…">
                Refuser
              </SubmitButton>
            </ActionForm>
          </div>
        </div>
      ))}
    </section>
  );
}
