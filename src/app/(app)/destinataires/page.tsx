import { CircleCheck, Clock, Mail, MessageCircle, OctagonX, UserRound } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ContactWays } from "@/components/kpoda/contact-ways";
import { FieldWithHelp } from "@/components/kpoda/field-with-help";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { ServiceChoice } from "@/components/kpoda/service-choice";
import { Skeleton } from "@/components/ui/skeleton";
import {
  type ContactStatus,
  type ContactWay,
  DEFAULT_LIMITS,
  listContacts,
  listShareableServices,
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

const isRefused = (w: ContactWay | null) => w?.status === "DECLINED" || w?.status === "STOPPED";
const isOpen = (w: ContactWay | null) => w?.status === "PENDING" || w?.status === "ACTIVE";

/** Proches qui reçoivent aussi un résumé des rappels (documentation/idéé.md, section 11.3). */
export default function Page() {
  return (
    <div className="flex flex-col gap-6 py-2">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-bold">Proches</h1>
        <p className="text-base text-muted-foreground">
          Un proche (un enfant, un conjoint…) peut recevoir aussi un résumé de vos rappels, par email ou sur WhatsApp.
          Vous choisissez pour quels services.
        </p>
      </header>
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-card" />}>
        <Contacts />
      </Suspense>
    </div>
  );
}

function Way({ icon: Icon, way, statuses }: { icon: typeof Mail; way: ContactWay; statuses: Record<ContactStatus, Badge> }) {
  const status = statuses[way.status];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Icon aria-hidden className="size-4 text-muted-foreground" />
      <span className="text-sm tracking-wide text-muted-foreground">{way.masked}</span>
      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold ${status.className}`}>
        <status.icon aria-hidden className="size-4" />
        {status.label}
      </span>
    </div>
  );
}

async function Contacts() {
  const session = await requireMember();
  const deps = serviceDeps();
  const contacts = await listContacts(deps, { userId: session.userId });
  const services = (await listShareableServices(deps, { userId: session.userId })).map(({ followId, name, providerCode }) => ({ followId, name, providerCode }));
  const max = DEFAULT_LIMITS.maxContactsPerUser;
  const whatsappOn = isWhatsAppEnabled();

  return (
    <>
      {contacts.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {contacts.map((c) => {
            const removable = isOpen(c.email) || isOpen(c.whatsapp);
            const refused = isRefused(c.email) || isRefused(c.whatsapp);
            return (
              <li key={c.id} className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
                <div className="flex items-start gap-3">
                  <UserRound aria-hidden className="mt-0.5 size-6 shrink-0 text-muted-foreground" />
                  <div className="flex flex-1 flex-col gap-2">
                    <p className="text-base font-semibold">{c.label ?? "Proche"}</p>
                    {c.email ? <Way icon={Mail} way={c.email} statuses={EMAIL_STATUS} /> : null}
                    {c.whatsapp ? <Way icon={MessageCircle} way={c.whatsapp} statuses={WHATSAPP_STATUS} /> : null}
                  </div>
                </div>
                {removable ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-base">
                      <span className="text-muted-foreground">Reçoit : </span>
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
                          <SubmitButton size="sm" className="self-start" pendingLabel="Enregistrement…">
                            Enregistrer
                          </SubmitButton>
                        </ActionForm>
                      </details>
                    ) : null}
                  </div>
                ) : null}
                {refused ? (
                  <p className="text-sm text-muted-foreground">Son choix est respecté : vous ne pouvez pas l&apos;inviter de nouveau par ce moyen.</p>
                ) : null}
                {removable ? (
                  <ActionForm action={removeContactAction} hidden={{ personId: c.id }}>
                    <SubmitButton variant="outline" size="sm" className="self-start" pendingLabel="Retrait…">
                      Retirer
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-card bg-card p-4 text-base ring-1 ring-border">Aucun proche pour le moment.</p>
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
        <p className="text-sm text-muted-foreground">Vous avez atteint le maximum de {max} proches.</p>
      )}
    </>
  );
}
