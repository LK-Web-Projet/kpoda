"use client";

/**
 * « Envoyer à quelqu'un pour qu'il paie » : crée un lien /p/[jeton] (30 jours) qui montre la
 * référence et le montant, sans le nom du titulaire, puis propose de l'envoyer sur WhatsApp.
 */
import { LoaderCircle, Send } from "lucide-react";
import { useState, useTransition } from "react";
import { buttonVariants, Button } from "@/components/ui/button";
import { sharePaymentLinkAction } from "@/server/actions/services";
import { CopyButton } from "./copy-button";

export function SharePaymentLink({ followId, dueId = null, serviceName }: { followId: string; dueId?: string | null; serviceName: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function create() {
    startTransition(async () => {
      const result = await sharePaymentLinkAction(followId, dueId);
      if ("error" in result) setError(result.error);
      else {
        setError(null);
        setUrl(result.url);
      }
    });
  }

  if (!url) {
    return (
      <div className="flex flex-col gap-2">
        <Button type="button" variant="outline" onClick={create} disabled={pending} className="h-auto min-h-12 py-2.5 text-center whitespace-normal">
          {pending ? <LoaderCircle aria-hidden className="animate-spin" /> : <Send aria-hidden />}
          Envoyer à quelqu&apos;un pour qu&apos;il paie
        </Button>
        {error ? <p role="alert" className="text-sm font-medium text-destructive">{error}</p> : null}
      </div>
    );
  }

  const message = `Bonjour, peux-tu payer cette facture (${serviceName}) pour moi ? Tout est ici : ${url}`;
  return (
    <div className="flex flex-col gap-3 rounded-card bg-muted p-4" role="status">
      <p className="text-base">Lien prêt, valable 30 jours. Il montre la référence et le montant, pas votre nom.</p>
      <p className="break-all rounded-control bg-card px-3 py-2 font-mono text-sm ring-1 ring-border">{url}</p>
      <div className="flex flex-wrap gap-2">
        <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm" })}>
          <Send aria-hidden />
          Envoyer sur WhatsApp
        </a>
        <CopyButton value={url} label="Copier le lien" />
      </div>
    </div>
  );
}
