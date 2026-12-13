"use client";

/**
 * Première connexion : enregistrer la clé de double authentification dans une application
 * (Google Authenticator, Microsoft Authenticator, 2FAS, Aegis…).
 * - sur ordinateur : scanner le QR code (dessiné par le serveur, reçu tout prêt) ;
 * - sur téléphone : le lien ouvre directement l'application ;
 * - sinon : saisir la clé à la main (« Saisir une clé de configuration »).
 * La clé n'est affichée qu'ici, le temps de l'inscription (10 minutes).
 */
import { Check, Copy, Smartphone } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";

/** « ABCD EFGH IJKL … » : plus facile à recopier. */
export function groupKey(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

export function TotpEnrollment({ secret, uri, qr }: { secret: string; uri: string; qr: ReactNode }) {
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

      <div className="hidden flex-col gap-4 md:flex">
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-base text-muted-foreground">
          <li>Ouvrez votre application d&apos;authentification sur votre téléphone.</li>
          <li>Choisissez « Ajouter un compte », puis « Scanner un QR code ».</li>
          <li>Scannez ce code, puis entrez plus bas les 6 chiffres affichés.</li>
        </ol>
        <div className="self-center">{qr}</div>
      </div>

      <div className="flex flex-col gap-3 md:hidden">
        <p className="text-base text-muted-foreground">
          Ajoutez Kpoda à votre application d&apos;authentification, puis entrez plus bas les 6 chiffres affichés.
        </p>
        <a href={uri} className={buttonVariants({ className: "self-start" })}>
          <Smartphone aria-hidden />
          Ouvrir dans l&apos;application
        </a>
      </div>

      <details className="rounded-control border border-border p-3">
        <summary className="cursor-pointer text-base font-semibold">Ça ne marche pas ? Entrer une clé à la main</summary>
        <div className="flex flex-col gap-3 pt-3">
          <p className="text-base text-muted-foreground">
            Dans l&apos;application, choisissez « Saisir une clé de configuration » (type : <em>basée sur le temps</em>) et recopiez
            cette clé :
          </p>
          <p className="rounded-control bg-muted px-3 py-3 font-mono text-lg font-semibold tracking-wider break-all text-foreground">
            {groupKey(secret)}
          </p>
          <Button type="button" variant="outline" onClick={copy} className="self-start">
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? "Clé copiée" : "Copier la clé"}
          </Button>
          <p role="status" aria-live="polite" className="sr-only">
            {copied ? "Clé copiée" : ""}
          </p>
        </div>
      </details>

      <p className="text-sm text-muted-foreground">
        Gardez cette application : elle vous sera demandée à chaque connexion. Téléphone perdu ? Un super-administrateur
        peut réinitialiser votre double authentification.
      </p>
    </section>
  );
}
