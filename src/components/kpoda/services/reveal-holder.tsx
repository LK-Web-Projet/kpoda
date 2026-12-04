"use client";

/**
 * Nom du titulaire : masqué par défaut (« T•••••• K•••• »), affiché en entier seulement avec
 * le bouton « œil » (demande au serveur, enregistrée dans l'analytics). Masqué de nouveau au
 * second appui.
 */
import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { revealHolderAction } from "@/server/actions/services";

export function RevealHolder({ followId, masked }: { followId: string; masked: string }) {
  const [full, setFull] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function toggle() {
    if (full) {
      setFull(null);
      return;
    }
    startTransition(async () => {
      const result = await revealHolderAction(followId);
      if ("error" in result) setError(result.error);
      else {
        setError(null);
        setFull(result.name ?? masked);
      }
    });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="font-heading text-base font-semibold tracking-wide" aria-live="polite">
        {full ?? masked}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={toggle}
        disabled={pending}
        aria-pressed={full !== null}
        aria-label={full ? "Masquer le nom du titulaire" : "Afficher le nom complet du titulaire"}
      >
        {pending ? <LoaderCircle aria-hidden className="animate-spin" /> : full ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
      </Button>
      {error ? <span role="alert" className="text-sm text-destructive">{error}</span> : null}
    </span>
  );
}
