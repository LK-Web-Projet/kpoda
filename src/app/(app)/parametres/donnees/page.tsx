import { ArrowLeft, Download, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FieldWithHelp } from "@/components/kpoda/field-with-help";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getConsents, OPTIONAL_PURPOSES, type OptionalPurpose } from "@/core/profile";
import { DELETE_CONFIRMATION } from "@/server/account/data-rights";
import { deleteAccountAction, updateConsentsAction } from "@/server/actions/account";
import { requireMember } from "@/server/auth/session";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Mes données" };

const check =
  "flex cursor-pointer items-start gap-3 rounded-control bg-card p-3 ring-1 ring-border has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50";

/** Consentements par finalité, export, suppression du compte (documentation/donnees-et-ia.md). */
export default function Page({ searchParams }: PageProps<"/parametres/donnees">) {
  return (
    <div className="flex flex-col gap-6 py-2">
      <Link href="/parametres" className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-5" />
        Réglages
      </Link>
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-bold">Mes données</h1>
        <p className="text-base text-muted-foreground">
          Vos données vous appartiennent. Kpoda ne les vend jamais. Plus de détails dans la{" "}
          <Link href="/confidentialite" className="font-semibold text-primary underline underline-offset-4">
            politique de confidentialité
          </Link>
          .
        </p>
      </header>
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-card" />}>
        <Data searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Data({ searchParams }: Pick<PageProps<"/parametres/donnees">, "searchParams">) {
  const session = await requireMember();
  const [consents, params] = await Promise.all([getConsents(profileDeps(), session.userId), searchParams]);
  return (
    <>
      <section aria-labelledby="choix" className="flex flex-col gap-4 rounded-card bg-card p-4 ring-1 ring-border">
        <h2 id="choix" className="font-heading text-lg font-bold">
          Mes choix
        </h2>
        <ActionForm action={updateConsentsAction}>
          {(Object.keys(OPTIONAL_PURPOSES) as OptionalPurpose[]).map((purpose) => (
            <label key={purpose} className={check}>
              <input type="checkbox" name={purpose} defaultChecked={consents[purpose]} className="mt-0.5 size-6 shrink-0 accent-primary" />
              <span className="flex flex-col gap-1">
                <span className="text-base font-medium">{OPTIONAL_PURPOSES[purpose].label}</span>
                <span className="text-sm text-muted-foreground">{OPTIONAL_PURPOSES[purpose].hint}</span>
              </span>
            </label>
          ))}
          <SubmitButton className="self-start" pendingLabel="Enregistrement…">
            Enregistrer mes choix
          </SubmitButton>
        </ActionForm>
      </section>

      <section aria-labelledby="export" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-border">
        <h2 id="export" className="font-heading text-lg font-bold">
          Télécharger mes données
        </h2>
        <p className="text-base">Un fichier avec tout ce que Kpoda sait de vous : profil, services, factures, destinataires, choix.</p>
        {params.export === "limite" ? (
          <p role="alert" className="rounded-control bg-late-bg px-3.5 py-3 text-base font-medium text-late">
            Vous avez déjà téléchargé vos données 3 fois aujourd&apos;hui. Réessayez demain.
          </p>
        ) : null}
        <form action="/parametres/donnees/export" method="post">
          <Button type="submit" variant="outline">
            <Download aria-hidden />
            Télécharger (fichier JSON)
          </Button>
        </form>
      </section>

      <section aria-labelledby="supprimer" className="flex flex-col gap-3 rounded-card bg-card p-4 ring-1 ring-destructive/40">
        <h2 id="supprimer" className="flex items-center gap-2 font-heading text-lg font-bold text-destructive">
          <TriangleAlert aria-hidden className="size-5" />
          Supprimer mon compte
        </h2>
        <p className="text-base">
          Votre numéro, votre email, vos services, vos références et vos destinataires sont effacés tout de suite. Ce n&apos;est pas réversible.
          Les montants des factures restent dans nos statistiques, sans aucun lien avec vous.
        </p>
        <ActionForm action={deleteAccountAction}>
          <FieldWithHelp
            id="confirmation"
            name="confirmation"
            label={`Pour confirmer, écrivez ${DELETE_CONFIRMATION}`}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={20}
            required
          />
          <SubmitButton variant="destructive" className="self-start" pendingLabel="Suppression…">
            Supprimer définitivement mon compte
          </SubmitButton>
        </ActionForm>
      </section>
    </>
  );
}
