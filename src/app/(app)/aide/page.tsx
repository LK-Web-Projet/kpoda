import { CircleCheck, CircleHelp, Hourglass, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { CategoryIcon } from "@/components/kpoda/category-icon";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { isAutomatic } from "@/core/providers/contract";
import { SUPPORT_CATEGORIES, SUPPORT_MESSAGE_MAX } from "@/server/account/support";
import { contactSupportAction } from "@/server/actions/account";
import { requireMember } from "@/server/auth/session";
import { providersOpenTo } from "@/server/services/catalog";
import { providerHealth } from "@/server/services/health";

export const metadata: Metadata = { title: "Aide" };

/** Questions fréquentes, en mots simples (documentation/idéé.md, section 12.2). */
const FAQ: ReadonlyArray<{ q: string; a: string }> = [
  {
    q: "Où trouver ma référence SBEE ou SONEB ?",
    a: "En haut de votre facture, à côté de « Référence abonné » : 12 chiffres puis 2 lettres. Elle figure aussi sur vos reçus de paiement.",
  },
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
    a: "Oui : ajoutez leur référence comme la vôtre et donnez-lui un nom (« Chez maman »). Vous pouvez aussi ajouter un proche (par email ou WhatsApp) dans « Proches » pour qu'il reçoive un résumé des rappels.",
  },
  {
    q: "Comment arrêter les messages WhatsApp ?",
    a: "Dans Réglages, décochez les messages que vous ne voulez plus, ou coupez les rappels d'un seul service sur sa page. Un destinataire peut écrire STOP à tout moment.",
  },
];

const HEALTH = {
  ok: { label: "Fonctionne normalement", icon: CircleCheck, className: "text-ok" },
  degraded: { label: "Perturbé : vérifications retardées", icon: TriangleAlert, className: "text-soon" },
  unknown: { label: "Pas encore de vérification aujourd'hui", icon: Hourglass, className: "text-muted-foreground" },
} as const;

const field =
  "w-full rounded-control border border-input bg-card px-3.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export default function Page() {
  return (
    <div className="flex flex-col gap-8 py-2">
      <h1 className="font-heading text-3xl font-bold">Aide</h1>

      <section aria-labelledby="faq" className="flex flex-col gap-3">
        <h2 id="faq" className="font-heading text-xl font-bold">
          Questions fréquentes
        </h2>
        <div className="flex flex-col gap-2">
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

      <Suspense fallback={<Skeleton className="h-40 w-full rounded-card" />}>
        <Status />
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

async function Status() {
  const session = await requireMember();
  const providers = (await providersOpenTo(session.userId)).filter(isAutomatic);
  if (providers.length === 0) return null;
  const health = await providerHealth(providers, new Date());
  return (
    <section aria-labelledby="etat" className="flex flex-col gap-3">
      <h2 id="etat" className="font-heading text-xl font-bold">
        État des fournisseurs
      </h2>
      <ul className="flex flex-col divide-y divide-border rounded-card bg-card ring-1 ring-border">
        {providers.map((p) => {
          const h = HEALTH[health.get(p.code) ?? "unknown"];
          return (
            <li key={p.code} className="flex items-center gap-3 px-4 py-3">
              <CategoryIcon category={p.category} providerCode={p.code} size="sm" />
              <span className="flex-1 text-base font-semibold">{p.shortLabel}</span>
              <span className={`flex items-center gap-1.5 text-sm font-medium ${h.className}`}>
                <h.icon aria-hidden className="size-4" />
                {h.label}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
