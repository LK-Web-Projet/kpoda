import { CircleCheck, CircleHelp, CircleOff, CirclePause, Hourglass, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { CategoryIcon } from "@/components/kpoda/category-icon";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { HelpCaution, HelpImage } from "@/components/kpoda/where-to-find";
import { AIDE_REFERENCE_CODES, helpAnchor, whereToFindHelp } from "@/components/kpoda/where-to-find-help";
import { findProvider } from "@/core/providers/registry";
import { providersOpenTo } from "@/server/services/catalog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatDayMonth } from "@/core/format";
import { formatSyncStamp } from "@/core/format/date";
import { isProviderTrouble, type CustomerProviderState } from "@/core/ops/providers";
import { myTickets, SUPPORT_CATEGORIES, SUPPORT_MESSAGE_MAX } from "@/core/support";
import { contactSupportAction, rateSupportAction, replySupportAction } from "@/server/actions/account";
import { requireMember } from "@/server/auth/session";
import { providerStatusLines } from "@/server/services/health";
import { supportDeps } from "@/server/support/deps";

export const metadata: Metadata = { title: "Aide" };

/** Questions fréquentes, en mots simples (documentation/idéé.md, section 12.2). */
const FAQ: ReadonlyArray<{ q: string; a: string }> = [
  {
    q: "Kpoda paie-t-il mes factures ?",
    a: "Non. Kpoda vous prévient et vous montre combien payer. Vous payez vous-même, sur le site officiel du fournisseur ou en agence. Kpoda ne touche jamais à votre argent.",
  },
  {
    q: "J'ai payé, mais la facture apparaît encore.",
    a: "Le fournisseur met parfois quelques jours à enregistrer un paiement. Touchez « J'ai payé » : la facture est marquée réglée tout de suite. Si elle est toujours impayée chez le fournisseur 7 jours plus tard, nous vous le signalons.",
  },
  {
    q: "À quelle fréquence mes factures sont-elles vérifiées ?",
    a: "Chaque jour, automatiquement. Vous pouvez aussi toucher « Actualiser » sur la page d'un service.",
  },
  {
    q: "Pourquoi le nom du titulaire est-il caché ?",
    a: "Pour votre confidentialité, s'il y a quelqu'un à côté de vous. Touchez l'œil 👁 pour l'afficher en entier.",
  },
  {
    q: "Puis-je suivre la facture de mes parents ?",
    a: "Oui : ajoutez leur référence comme la vôtre et donnez-lui un nom (« Chez maman »). Vous pouvez aussi ajouter un proche (par email ou WhatsApp) dans « Proches » pour qu'il reçoive un résumé des rappels, de tous vos services ou seulement de ceux que vous choisissez.",
  },
  {
    q: "Un proche partage ses services avec moi : voit-il aussi les miens ?",
    a: "Non, jamais sans votre accord. Pour les lui montrer, ouvrez « Proches » et touchez « Partager aussi mes services ». Vous choisissez lesquels, il accepte, et chacun peut arrêter de son côté quand il veut.",
  },
  {
    q: "Puis-je installer Kpoda comme une application ?",
    a: "Oui, gratuitement : dans Réglages, « Installer Kpoda ». Son icône arrive sur votre écran d'accueil. Il faut internet pour voir vos factures ; vos rappels, eux, arrivent toujours par WhatsApp ou par email.",
  },
  {
    q: "À quoi sert la cloche en haut à droite ?",
    a: "Elle montre les nouvelles de vos services : nouvelle facture, date limite qui approche, retard, facture réglée. Le nombre en rouge indique ce que vous n'avez pas encore vu. Pour choisir ce qui s'y affiche : Réglages, puis « Rappels ».",
  },
  {
    q: "Puis-je être prévenu sur mon téléphone, même quand Kpoda est fermé ?",
    a: "Oui : dans Réglages, « Notifications », touchez « Activer ». Sur iPhone, il faut d'abord installer Kpoda sur l'écran d'accueil. Par défaut, l'écran verrouillé ne montre ni le service ni le montant ; vous pouvez choisir de les afficher. Se déconnecter coupe les notifications de l'appareil.",
  },
  {
    q: "Comment arrêter les messages WhatsApp ?",
    a: "Dans Réglages, « Rappels », décochez les messages que vous ne voulez plus, ou coupez les rappels d'un seul service sur sa page. Un destinataire peut écrire STOP à tout moment.",
  },
];

const HEALTH: Record<CustomerProviderState, { label: string; icon: typeof CircleCheck; className: string }> = {
  ok: { label: "Fonctionne normalement", icon: CircleCheck, className: "text-ok" },
  degraded: { label: "Répond mal en ce moment", icon: TriangleAlert, className: "text-soon" },
  unknown: { label: "Pas encore vérifié aujourd'hui", icon: Hourglass, className: "text-muted-foreground" },
  paused: { label: "Vérifications en pause", icon: CirclePause, className: "text-soon" },
  stopped: { label: "Plus vérifié automatiquement", icon: CircleOff, className: "text-soon" },
};

const field =
  "w-full rounded-control border border-input bg-card px-3.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export default function Page() {
  return (
    <div className="flex flex-col gap-8 py-2">
      <h1 className="font-heading text-3xl font-bold">Aide</h1>

      {/* En premier : on vient souvent ici quand quelque chose ne marche pas. */}
      <Suspense fallback={<Skeleton className="h-40 w-full rounded-card" />}>
        <Status />
      </Suspense>

      <section aria-labelledby="faq" className="flex flex-col gap-3">
        <h2 id="faq" className="font-heading text-xl font-bold">
          Questions fréquentes
        </h2>
        <div className="flex flex-col gap-2">
          {/* « Où trouver ma référence ? » : même aide que la fenêtre du formulaire d'ajout (même ancre). */}
          <Suspense fallback={<Skeleton className="h-14 w-full rounded-card" />}>
            <ReferenceHelp />
          </Suspense>
          {FAQ.map(({ q, a }) => (
            <details key={q} className="group rounded-card bg-card px-4 py-2 ring-1 ring-border">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 text-base font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                <CircleHelp aria-hidden className="size-5 shrink-0 text-primary" />
                {q}
              </summary>
              <p className="pb-3 pl-7 text-base">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <Suspense fallback={null}>
        <MyTickets />
      </Suspense>

      <section aria-labelledby="contact" className="flex flex-col gap-4 rounded-card bg-card p-4 ring-1 ring-border">
        <h2 id="contact" className="font-heading text-xl font-bold">
          Nous contacter
        </h2>
        <ActionForm action={contactSupportAction}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="sujet" className="text-base font-semibold">
              Sujet
            </Label>
            <select id="sujet" name="category" required defaultValue="" className={`${field} h-12`}>
              <option value="" disabled>
                — Choisissez —
              </option>
              {Object.entries(SUPPORT_CATEGORIES).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="message" className="text-base font-semibold">
              Votre message
            </Label>
            <p id="message-aide" className="text-sm text-muted-foreground">
              N&apos;écrivez jamais de code de connexion ni de mot de passe : nous ne vous les demanderons jamais.
            </p>
            <textarea id="message" name="message" required minLength={10} maxLength={SUPPORT_MESSAGE_MAX} rows={5} aria-describedby="message-aide" className={field} />
          </div>
          <SubmitButton className="self-start" pendingLabel="Envoi…">
            Envoyer
          </SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}

const TICKET_STATE = {
  open: { label: "Nous préparons la réponse", className: "bg-soon-bg text-soon" },
  pending_user: { label: "Nous vous avons répondu", className: "bg-ok-bg text-ok" },
  resolved: { label: "Terminée", className: "bg-muted text-foreground" },
} as const;

/** « Mes demandes » : questions posées au service client, réponses, suite, satisfaction. */
async function MyTickets() {
  const session = await requireMember();
  const tickets = await myTickets(supportDeps(), session.userId);
  if (tickets.length === 0) return null;
  return (
    <section aria-labelledby="demandes" className="flex flex-col gap-3">
      <h2 id="demandes" className="font-heading text-xl font-bold">
        Mes demandes
      </h2>
      <div className="flex flex-col gap-2">
        {tickets.map((ticket) => {
          const state = TICKET_STATE[ticket.status];
          return (
            // Ouverte d'office quand une réponse attend d'être lue.
            <details key={ticket.id} open={ticket.status === "pending_user"} className="rounded-card bg-card px-4 py-3 ring-1 ring-border">
              <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center justify-between gap-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                <span className="text-base font-semibold">
                  {ticket.subject} <span className="text-sm font-normal text-muted-foreground">du {formatDayMonth(ticket.createdAt)}</span>
                </span>
                <span className={cn("rounded-full px-2.5 py-0.5 text-sm font-semibold", state.className)}>{state.label}</span>
              </summary>
              <div className="flex flex-col gap-4 pt-2 pb-1">
                <ol className="flex flex-col gap-3">
                  {ticket.messages.map((message) => (
                    <li key={message.id} className={cn("flex flex-col gap-0.5", message.from === "me" ? "items-end" : "items-start")}>
                      <p
                        className={cn(
                          "max-w-[90%] rounded-control px-3.5 py-2.5 text-base break-words whitespace-pre-line",
                          message.from === "me" ? "bg-accent text-accent-foreground" : "bg-muted text-foreground",
                        )}
                      >
                        {message.text}
                      </p>
                      <span className="text-sm text-muted-foreground">
                        {message.from === "me" ? "Vous" : "Service client"} · {formatDayMonth(message.createdAt)}
                      </span>
                    </li>
                  ))}
                </ol>
                {ticket.status === "resolved" && ticket.csat === null ? (
                  <ActionForm action={rateSupportAction} hidden={{ ticketId: ticket.id }}>
                    <p className="text-base font-semibold">Êtes-vous satisfait de la réponse ?</p>
                    <div className="flex gap-2">
                      <SubmitButton name="answer" value="oui" variant="secondary">
                        👍 Oui
                      </SubmitButton>
                      <SubmitButton name="answer" value="non" variant="secondary">
                        👎 Non
                      </SubmitButton>
                    </div>
                  </ActionForm>
                ) : null}
                <ActionForm action={replySupportAction} hidden={{ ticketId: ticket.id }}>
                  <Label htmlFor={`suite-${ticket.id}`} className="text-base font-semibold">
                    {ticket.status === "resolved" ? "Encore besoin d'aide ?" : "Répondre"}
                  </Label>
                  <textarea id={`suite-${ticket.id}`} name="message" required minLength={2} maxLength={SUPPORT_MESSAGE_MAX} rows={3} className={field} />
                  <SubmitButton variant="secondary" className="self-start" pendingLabel="Envoi…">
                    Envoyer
                  </SubmitButton>
                </ActionForm>
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}

/** Seulement les fournisseurs que la personne peut ajouter (ceux en essai : membres testeurs). */
async function ReferenceHelp() {
  const session = await requireMember();
  const open = new Set((await providersOpenTo(session.userId)).map((p) => p.code));
  return AIDE_REFERENCE_CODES.filter((code) => open.has(code)).map((code) => {
    const provider = findProvider(code);
    const help = provider ? whereToFindHelp(provider, provider.fields[0]) : undefined;
    if (!provider || !help) return null;
    return (
      <details key={provider.code} id={helpAnchor(provider.code)} className="group scroll-mt-20 rounded-card bg-card px-4 py-2 ring-1 ring-border">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 text-base font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
          <CircleHelp aria-hidden className="size-5 shrink-0 text-primary" />
          {help.title}
        </summary>
        <div className="flex flex-col gap-3 pb-3 pl-7">
          <p className="text-base">{help.text}</p>
          {help.image ? <HelpImage image={help.image} /> : null}
          {help.caution ? <HelpCaution>{help.caution}</HelpCaution> : null}
        </div>
      </details>
    );
  });
}

async function Status() {
  const session = await requireMember();
  const now = new Date();
  const lines = await providerStatusLines(session.userId, now);
  if (lines.length === 0) return null;
  const troubles = lines.filter((l) => l.followed && isProviderTrouble(l.state));
  const names = (state: CustomerProviderState) => listNames(troubles.filter((l) => l.state === state).map((l) => l.provider.shortLabel));
  return (
    <section aria-labelledby="etat" className="flex flex-col gap-3">
      <h2 id="etat" className="font-heading text-xl font-bold">
        État des fournisseurs
      </h2>
      <ul className="flex flex-col divide-y divide-border rounded-card bg-card ring-1 ring-border">
        {lines.map(({ provider, state, followed, lastOkAt }) => {
          const h = HEALTH[state];
          return (
            <li key={provider.code} className="flex items-start gap-3 px-4 py-3">
              <CategoryIcon category={provider.category} providerCode={provider.code} size="sm" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="text-base font-semibold">{provider.shortLabel}</span>
                  <span className={cn("flex items-center gap-1.5 text-sm font-semibold", h.className)}>
                    <h.icon aria-hidden className="size-4 shrink-0" />
                    {h.label}
                  </span>
                </span>
                <span className="text-sm text-muted-foreground">
                  {[followed ? "Vous le suivez" : null, lastOkAt ? `Dernière vérification réussie ${formatSyncStamp(lastOkAt, now)}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {troubles.length > 0 ? (
        <div role="status" className="flex flex-col gap-2 rounded-card bg-soon-bg p-4 text-base text-soon">
          {names("degraded") ? (
            <p>
              Le site de {names("degraded")} répond mal en ce moment : vos montants peuvent avoir quelques heures de retard. Payez quand même avant
              la date limite ; la facture et le site officiel font foi.
            </p>
          ) : null}
          {names("paused") ? (
            <p>
              Les vérifications automatiques sont en pause pour le moment. Pour avoir le dernier montant, touchez « Actualiser » sur la page du
              service.
            </p>
          ) : null}
          {names("stopped") ? (
            <p>
              {names("stopped")} n&apos;est plus vérifié automatiquement. Vos factures déjà connues restent visibles ; pour le dernier montant,
              voyez le site officiel.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** « SBEE », « SBEE et SONEB », « SBEE, SONEB et CanalBox ». */
function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} et ${names.at(-1)}`;
}
