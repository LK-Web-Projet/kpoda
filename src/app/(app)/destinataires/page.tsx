import { CircleCheck, Clock, Mail, MessageCircle, OctagonX, Smartphone, UserRound } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AppAccessChoice } from "@/components/kpoda/app-access-choice";
import { ContactWays } from "@/components/kpoda/contact-ways";
import { FieldWithHelp } from "@/components/kpoda/field-with-help";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { MascotNote } from "@/components/kpoda/troupe";

import { ServiceChoice } from "@/components/kpoda/service-choice";
import { ReceivedShare, ShareBack } from "@/components/kpoda/services/received-share";
import { ShareOffers } from "@/components/kpoda/services/share-offers";
import { Skeleton } from "@/components/ui/skeleton";
import {
  type ContactStatus,
  type ContactView,
  type ContactWay,
  DEFAULT_LIMITS,
  listContacts,
  listReceivedPeople,
  listShareableServices,
  listShareOffers,
  sharedServicesLabel,
} from "@/core/use-cases";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { inviteContactAction, removeContactAction, setContactServicesAction } from "@/server/actions/contacts";
import { requireMember } from "@/server/auth/session";
import { serviceDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Proches" };

type Badge = { label: string; icon: typeof Clock; className: string };

const WAITING = "bg-soon-bg text-soon";
const OK = "bg-ok-bg text-ok";
const REFUSED = "bg-late-bg text-late";

const WHATSAPP_STATUS: Record<ContactStatus, Badge> = {
  PENDING: { label: "En attente de son accord", icon: Clock, className: WAITING },
  ACTIVE: { label: "Reçoit vos rappels", icon: CircleCheck, className: OK },
  DECLINED: { label: "A refusé", icon: OctagonX, className: REFUSED },
  STOPPED: { label: "A demandé l'arrêt (STOP)", icon: OctagonX, className: REFUSED },
};

const EMAIL_STATUS: Record<ContactStatus, Badge> = {
  PENDING: { label: "Premier email bientôt envoyé", icon: Clock, className: WAITING },
  ACTIVE: { label: "Reçoit vos rappels", icon: CircleCheck, className: OK },
  DECLINED: { label: "Ne souhaite pas les recevoir", icon: OctagonX, className: REFUSED },
  STOPPED: { label: "A choisi de ne plus recevoir", icon: OctagonX, className: REFUSED },
};

/** Son compte Kpoda : ce qu'il y voit, selon l'accès donné et sa réponse ; null : accès fermé. */
function accessBadge(c: ContactView): Badge | null {
  if (c.share === "left") return { label: "A quitté le partage : ne reçoit plus rien", icon: OctagonX, className: REFUSED };
  if (!c.appAccess) return null;
  if (c.share === "accepted") return { label: "Voit ces services dans son compte", icon: CircleCheck, className: OK };
  if (c.share === "declined") return { label: "N'a pas voulu les voir dans son compte", icon: OctagonX, className: REFUSED };
  if (c.account) return { label: "En attente de son accord", icon: Clock, className: WAITING };
  return { label: "Pourra les voir dans son compte, s'il accepte", icon: Clock, className: WAITING };
}

const isRefused = (w: ContactWay | null) => w?.status === "DECLINED" || w?.status === "STOPPED";
const isOpen = (w: ContactWay | null) => w?.status === "PENDING" || w?.status === "ACTIVE";

/** Proches qui reçoivent aussi un résumé des rappels (documentation/idéé.md, section 11.3). */
export default function Page({ searchParams }: PageProps<"/destinataires">) {
  return (
    <div className="flex flex-col gap-6 py-2">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-bold">Proches</h1>
        <p className="text-base text-muted-foreground">
          Partagez vos rappels avec un proche (un enfant, un conjoint…). Ceux qui partagent les leurs avec vous sont ici aussi.
        </p>
      </header>
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-card" />}>
        <Contacts searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** Un moyen de le joindre et son état ; `left` : il a quitté le partage, l'état du moyen ne dit plus rien d'utile. */
function Way({ icon: Icon, way, statuses, left }: { icon: typeof Mail; way: ContactWay; statuses: Record<ContactStatus, Badge>; left: boolean }) {
  const status = left ? null : statuses[way.status];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Icon aria-hidden className="size-4 text-muted-foreground" />
      <span className="text-sm tracking-wide text-muted-foreground">{way.masked}</span>
      {status ? (
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold ${status.className}`}>
          <status.icon aria-hidden className="size-4" />
          {status.label}
        </span>
      ) : null}
    </div>
  );
}

const NOTICES = {
  propose: "C'est proposé : cette personne le verra dans son compte Kpoda et choisira d'accepter ou non.",
  quitte: "C'est fait : vous ne voyez plus ces services.",
} as const;

function Notice({ children }: { children: string }) {
  return (
    <p role="status" className="flex items-start gap-2 rounded-control bg-ok-bg px-3.5 py-3 text-base font-medium text-ok">
      <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

async function Contacts({ searchParams }: Pick<PageProps<"/destinataires">, "searchParams">) {
  const session = await requireMember();
  const deps = serviceDeps();
  const [contacts, received, offers, shareable, params] = await Promise.all([
    listContacts(deps, { userId: session.userId }),
    listReceivedPeople(deps, { userId: session.userId }),
    listShareOffers(deps, { userId: session.userId }),
    listShareableServices(deps, { userId: session.userId }),
    searchParams,
  ]);
  const services = shareable.map(({ followId, name, providerCode }) => ({ followId, name, providerCode }));
  const receivedOnly = received.filter((p) => p.contactId === null);
  const justAccepted = received.find((p) => p.shareId === params.accepte);
  const max = DEFAULT_LIMITS.maxContactsPerUser;
  const whatsappOn = isWhatsAppEnabled();

  return (
    <>
      {justAccepted ? <Notice>{`C'est fait : vous voyez maintenant les services de ${justAccepted.ownerName ?? "votre proche"}.`}</Notice> : null}
      {params.propose === "1" ? <Notice>{NOTICES.propose}</Notice> : null}
      {params.quitte === "1" ? <Notice>{NOTICES.quitte}</Notice> : null}
      <ShareOffers offers={offers} />
      {contacts.length + receivedOnly.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {/* Ils partagent avec moi, et je ne partage rien avec eux. */}
          {receivedOnly.map((person) => (
            <li key={person.shareId} className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
              <div className="flex items-center gap-3">
                <UserRound aria-hidden className="size-6 shrink-0 text-muted-foreground" />
                <p className="text-base font-semibold">{person.ownerName ?? "Proche"}</p>
              </div>
              <ReceivedShare person={person} />
              <ShareBack
                key={justAccepted === person ? "ouvert" : "ferme"}
                person={person}
                services={services}
                full={contacts.length >= max}
                max={max}
                open={justAccepted === person}
              />
            </li>
          ))}
          {contacts.map((c) => {
            const theirs = received.find((p) => p.contactId === c.id);
            const removable = isOpen(c.email) || isOpen(c.whatsapp) || isOpen(c.account);
            const refused = isRefused(c.email) || isRefused(c.whatsapp);
            const left = c.share === "left";
            const access = accessBadge(c);
            return (
              <li key={c.id} className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
                <div className="flex items-start gap-3">
                  <UserRound aria-hidden className="mt-0.5 size-6 shrink-0 text-muted-foreground" />
                  <div className="flex flex-1 flex-col gap-2">
                    <p className="text-base font-semibold">{c.label ?? theirs?.ownerName ?? "Proche"}</p>
                    {c.email ? <Way icon={Mail} way={c.email} statuses={EMAIL_STATUS} left={left} /> : null}
                    {c.whatsapp ? <Way icon={MessageCircle} way={c.whatsapp} statuses={WHATSAPP_STATUS} left={left} /> : null}
                    {c.account ? (
                      <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Smartphone aria-hidden className="size-4" />
                        Par son compte Kpoda
                      </p>
                    ) : null}
                    {access ? (
                      <span className={`inline-flex items-center self-start gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold ${access.className}`}>
                        <access.icon aria-hidden className="size-4 shrink-0" />
                        {access.label}
                      </span>
                    ) : null}
                  </div>
                </div>
                {/* Il a arrêté les messages mais voit encore les services dans son compte : l'accès se ferme ici. */}
                {(removable && !left) || c.share === "accepted" ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-base">
                      <span className="text-muted-foreground">Vous partagez : </span>
                      <span className="font-semibold">{sharedServicesLabel(c, services)}</span>
                    </p>
                    {services.length > 0 ? (
                      <details className="group">
                        <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-control font-semibold text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
                          Choisir ses services
                        </summary>
                        <ActionForm action={setContactServicesAction} hidden={{ personId: c.id }} className="pt-2">
                          {/* Après l'enregistrement, le choix affiché repart de ce qui est en base. */}
                          <ServiceChoice
                            key={c.allServices ? "all" : c.followIds.join()}
                            id={c.id}
                            services={services}
                            allServices={c.allServices}
                            followIds={c.followIds}
                          />
                          {c.account ? null : <AppAccessChoice key={`acces-${c.appAccess}`} initial={c.appAccess} />}
                          <SubmitButton size="sm" className="self-start" pendingLabel="Enregistrement…">
                            Enregistrer
                          </SubmitButton>
                        </ActionForm>
                      </details>
                    ) : null}
                  </div>
                ) : null}
                {left && removable ? <p className="text-sm text-muted-foreground">{c.account ? "Pour lui proposer de nouveau : retirez ce proche, puis partagez à nouveau." : "Pour partager de nouveau : retirez ce proche, puis ajoutez-le."}</p> : null}
                {refused ? (
                  <p className="text-sm text-muted-foreground">Son choix est respecté : vous ne pouvez pas l&apos;inviter de nouveau par ce moyen.</p>
                ) : null}
                {removable ? (
                  <ActionForm action={removeContactAction} hidden={{ personId: c.id }}>
                    <SubmitButton variant="outline" size="sm" className="self-start" pendingLabel="Retrait…">
                      {theirs && !left && c.share !== "declined" ? "Ne plus partager mes services" : "Retirer"}
                    </SubmitButton>
                  </ActionForm>
                ) : null}
                {theirs ? (
                  <div className="border-t border-border pt-3">
                    <ReceivedShare person={theirs} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <MascotNote ids={["loyer", "tontine"]} title="Aucun proche pour le moment">
          Ajoutez quelqu&apos;un ci-dessous (un enfant, un conjoint…) : il recevra aussi vos rappels.
        </MascotNote>
      )}

      {contacts.length < max ? (
        <section aria-labelledby="ajouter-proche" className="flex flex-col gap-4 rounded-card bg-card p-4 ring-1 ring-border">
          <h2 id="ajouter-proche" className="font-heading text-xl font-bold">
            Ajouter un proche
          </h2>
          <ActionForm action={inviteContactAction}>
            <FieldWithHelp id="dest-label" name="label" label="Son nom (facultatif)" hint="Ex. Maman, Koffi" maxLength={40} autoComplete="off" />
            <ContactWays whatsappEnabled={whatsappOn} />
            {/* Proche ajouté : le choix repart de « Tous » pour le suivant. */}
            {services.length > 0 ? <ServiceChoice key={contacts.length} id="nouveau" services={services} /> : null}
            <AppAccessChoice key={`acces-${contacts.length}`} initial />
            <SubmitButton size="lg" pendingLabel="Ajout…">
              Ajouter
            </SubmitButton>
          </ActionForm>
          <p className="text-sm text-muted-foreground">
            Au plus {max} proches. Par email, nous lui écrivons d&apos;abord pour dire que vous l&apos;avez ajouté ; chaque email a un lien
            « Ne plus recevoir ». Sur WhatsApp, il accepte d&apos;abord, et peut écrire STOP à tout moment.
          </p>
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">Vous partagez vos services avec {max} proches, le maximum. Ceux qui partagent avec vous ne comptent pas.</p>
      )}
    </>
  );
}
