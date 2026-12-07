"use client";

/** Bouton « Copier » (référence abonné, lien) : indispensable pour payer sur le site officiel. */
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function CopyButton({ value, label = "Copier", className }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setFailed(false);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Navigateur ancien ou page non sécurisée : la personne recopie à la main.
      setFailed(true);
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <Button type="button" variant="outline" size="sm" onClick={copy} className={className}>
        {copied ? <Check aria-hidden className="text-ok" /> : <Copy aria-hidden />}
        <span aria-live="polite">{copied ? "Copié !" : label}</span>
      </Button>
      {failed ? <span className="text-sm text-muted-foreground">Copie impossible : recopiez-la à la main.</span> : null}
    </span>
  );
}
