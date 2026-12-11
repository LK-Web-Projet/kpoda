"use client";

/**
 * Première connexion : enregistrer la clé de double authentification dans une application
 * (Google Authenticator, Microsoft Authenticator, 2FAS, Aegis…).
 * - sur téléphone : le lien ouvre directement l'application ;
 * - sinon : saisir la clé à la main (« Saisir une clé de configuration »).
 * La clé n'est affichée qu'ici, le temps de l'inscription (10 minutes).
 */
import { Check, Copy, Smartphone } from "lucide-react";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";

/** « ABCD EFGH IJKL … » : plus facile à recopier. */
export function groupKey(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

export function TotpEnrollment({ secret, uri }: { secret: string; uri: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section aria-labelledby="cle-titre" className="flex flex-col gap-4 rounded-card border border-border bg-card p-5">
      <h2 id="cle-titre" className="font-heading text-xl font-bold">
        Activez la double authentification
      </h2>
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-base text-muted-foreground">
        <li>Ouvrez votre application d&apos;authentification sur votre téléphone.</li>
        <li>
          Choisissez « Ajouter un compte », puis « Saisir une clé de configuration » (type : <em>basée sur le temps</em>).
        </li>
        <li>Recopiez la clé ci-dessous, puis entrez le code à 6 chiffres affiché.</li>
      </ol>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold text-muted-foreground">Clé</p>
        <p className="rounded-control bg-muted px-3 py-3 font-mono text-lg font-semibold tracking-wider break-all text-foreground">
          {groupKey(secret)}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={copy}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? "Clé copiée" : "Copier la clé"}
          </Button>
          <a href={uri} className={buttonVariants({ variant: "outline", className: "md:hidden" })}>
            <Smartphone aria-hidden />
            Ouvrir dans l&apos;application
          </a>
        </div>
        <p role="status" aria-live="polite" className="sr-only">
          {copied ? "Clé copiée" : ""}
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        Gardez cette application : elle vous sera demandée à chaque connexion. Téléphone perdu ? Un super-administrateur
        peut réinitialiser votre double authentification.
      </p>
    </section>
  );
}
