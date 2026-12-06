import { CircleCheck, Clock, OctagonX, UserRound } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { FieldWithHelp } from "@/components/kpoda/field-with-help";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { Skeleton } from "@/components/ui/skeleton";
import { type ContactStatus, DEFAULT_LIMITS, listContacts } from "@/core/use-cases";
import { isWhatsAppEnabled, WHATSAPP_PAUSED } from "@/lib/whatsapp-pause";
import { inviteContactAction, removeContactAction } from "@/server/actions/contacts";
import { requireMember } from "@/server/auth/session";
import { serviceDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Destinataires" };

const STATUS: Record<ContactStatus, { label: string; icon: typeof Clock; className: string }> = {
  PENDING: { label: "En attente de son accord", icon: Clock, className: "bg-soon-bg text-soon" },
  ACTIVE: { label: "Reçoit vos rappels", icon: CircleCheck, className: "bg-ok-bg text-ok" },
  DECLINED: { label: "A refusé", icon: OctagonX, className: "bg-late-bg text-late" },
  STOPPED: { label: "A demandé l'arrêt (STOP)", icon: OctagonX, className: "bg-late-bg text-late" },
};

/** Proches qui reçoivent aussi les rappels (documentation/idéé.md, section 11.3). */
export default function Page() {
  return (
    <div className="flex flex-col gap-6 py-2">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-bold">Destinataires</h1>
        <p className="text-base text-muted-foreground">
          Un proche peut recevoir aussi vos rappels sur WhatsApp (un enfant, un conjoint…). Nous lui demandons d&apos;abord son accord.
        </p>
      </header>
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-card" />}>
        <Contacts />
      </Suspense>
    </div>
  );
}

async function Contacts() {
  const session = await requireMember();
  const contacts = await listContacts(serviceDeps(), { userId: session.userId });
  const max = DEFAULT_LIMITS.maxContactsPerUser;

  return (
    <>
      {contacts.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {contacts.map((c) => {
            const status = STATUS[c.status];
            const removable = c.status === "PENDING" || c.status === "ACTIVE";
            return (
              <li key={c.id} className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
                <div className="flex items-start gap-3">
                  <UserRound aria-hidden className="mt-0.5 size-6 shrink-0 text-muted-foreground" />
                  <div className="flex flex-1 flex-col gap-1">
                    <p className="text-base font-semibold">{c.label ?? "Destinataire"}</p>
                    <p className="font-heading text-sm tracking-wide text-muted-foreground">{c.phoneMasked}</p>
                    <span className={`inline-flex items-center gap-1.5 self-start rounded-full px-2.5 py-1 text-sm font-semibold ${status.className}`}>
                      <status.icon aria-hidden className="size-4" />
                      {status.label}
                    </span>
                  </div>
                </div>
                {removable ? (
                  <ActionForm action={removeContactAction} hidden={{ contactId: c.id }}>
                    <SubmitButton variant="outline" size="sm" className="self-start" pendingLabel="Retrait…">
                      Retirer
                    </SubmitButton>
                  </ActionForm>
                ) : (
                  <p className="text-sm text-muted-foreground">Son choix est respecté : vous ne pouvez pas l&apos;inviter de nouveau.</p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-card bg-card p-4 text-base ring-1 ring-border">Aucun destinataire pour le moment.</p>
      )}

      {!isWhatsAppEnabled() ? (
        <p role="status" className="rounded-card bg-muted p-4 text-base">
          {WHATSAPP_PAUSED.contacts}
        </p>
      ) : contacts.length < max ? (
        <section aria-labelledby="ajouter-destinataire" className="flex flex-col gap-4 rounded-card bg-card p-4 ring-1 ring-border">
          <h2 id="ajouter-destinataire" className="font-heading text-xl font-bold">
            Ajouter un destinataire
          </h2>
          <ActionForm action={inviteContactAction}>
            <FieldWithHelp id="dest-phone" name="phone" type="tel" inputMode="tel" autoComplete="off" label="Son numéro WhatsApp" hint="Ex. 01 97 00 00 00" required maxLength={20} />
            <FieldWithHelp id="dest-label" name="label" label="Son nom (facultatif)" hint="Ex. Maman, Koffi" maxLength={40} autoComplete="off" />
            <SubmitButton size="lg" pendingLabel="Ajout…">
              Ajouter
            </SubmitButton>
          </ActionForm>
          <p className="text-sm text-muted-foreground">
            Au plus {max} destinataires. La personne peut refuser, ou écrire STOP à tout moment : elle ne recevra plus rien.
          </p>
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">Vous avez atteint le maximum de {max} destinataires.</p>
      )}
    </>
  );
}
