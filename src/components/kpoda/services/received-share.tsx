/**
 * « Partage avec vous » sur la page Proches : voir les services reçus, quitter, et partager les siens
 * en retour. Kpoda connaît déjà la personne : il n'y a que les services à choisir.
 */
import { Handshake } from "lucide-react";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { ServiceChoice } from "@/components/kpoda/service-choice";
import { LeaveShareDialog } from "@/components/kpoda/services/leave-share-dialog";
import { buttonVariants } from "@/components/ui/button";
import type { ReceivedPerson, ShareableService } from "@/core/use-cases";
import { shareBackAction } from "@/server/actions/sharing";

const countLabel = (n: number) => (n === 0 ? "aucun service pour le moment" : n === 1 ? "1 service" : `${n} services`);

export function ReceivedShare({ person }: { person: ReceivedPerson }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-base">
        <span className="text-muted-foreground">Partage avec vous : </span>
        <span className="font-semibold">{countLabel(person.services)}</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {person.services > 0 ? (
          <Link href="/services#partages-avec-vous" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Voir ses services
          </Link>
        ) : null}
        <LeaveShareDialog shareId={person.shareId} ownerName={person.ownerName} from="proches" size="sm" />
      </div>
    </div>
  );
}

export function ShareBack({
  person,
  services,
  full,
  max,
  open,
}: {
  person: ReceivedPerson;
  services: readonly Pick<ShareableService, "followId" | "name" | "providerCode">[];
  /** Déjà le maximum de proches avec qui partager. */
  full: boolean;
  max: number;
  /** Juste après avoir accepté son partage : le choix est déjà ouvert. */
  open: boolean;
}) {
  const who = person.ownerName ?? "ce proche";
  if (services.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Pour partager aussi les vôtres,{" "}
        <Link href="/services/ajouter" className="font-semibold text-primary underline underline-offset-4">
          ajoutez d&apos;abord un service
        </Link>
        .
      </p>
    );
  }
  if (full) {
    return (
      <p className="text-sm text-muted-foreground">
        Vous partagez déjà vos services avec {max} proches, le maximum. Retirez-en un pour partager aussi avec {who}.
      </p>
    );
  }
  return (
    <details open={open} className="group">
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-control bg-primary px-4 py-2 font-semibold text-primary-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        <Handshake aria-hidden className="size-5 shrink-0" />
        Partager aussi mes services avec {who}
      </summary>
      <ActionForm action={shareBackAction} hidden={{ shareId: person.shareId }} className="pt-4">
        <ServiceChoice id={`retour-${person.shareId}`} services={services} legend="Les services à partager" laterHint="Un service ajouté plus tard ne sera pas partagé" />
        <p className="text-sm text-muted-foreground">
          {person.ownerName ?? "Votre proche"} verra la proposition dans son compte Kpoda et choisira d&apos;accepter ou non. Lecture seule ; vous pourrez arrêter à tout moment.
        </p>
        <SubmitButton size="lg" className="self-start" pendingLabel="Un instant…">
          Partager
        </SubmitButton>
      </ActionForm>
    </details>
  );
}
