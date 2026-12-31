import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WhereToFind, type WhereToFindHelp } from "@/components/kpoda/where-to-find";
import { cn } from "@/lib/utils";

/**
 * Champ de saisie avec étiquette, indication, message d'erreur et, dessous, l'aide
 * « Vous ne savez pas où trouver votre référence ? » : une fenêtre avec la facture d'exemple,
 * la valeur encadrée en rouge (src/components/kpoda/where-to-find.tsx).
 */
export function FieldWithHelp({
  id,
  label,
  hint,
  error,
  help,
  className,
  ...inputProps
}: Omit<ComponentProps<typeof Input>, "id"> & {
  id: string;
  label: string;
  /** Exemple ou précision, sous l'étiquette : « 12 caractères, ex. 987654321098AB » */
  hint?: string;
  error?: string;
  help?: WhereToFindHelp;
}) {
  const hintId = hint ? `${id}-indication` : undefined;
  const errorId = error ? `${id}-erreur` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Label htmlFor={id} className="text-base font-semibold">
        {label}
      </Label>
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <Input id={id} aria-describedby={describedBy} aria-invalid={error ? true : undefined} {...inputProps} />
      {error ? (
        <p id={errorId} role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {help ? <WhereToFind help={help} /> : null}
    </div>
  );
}
