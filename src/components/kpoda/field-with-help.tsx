import { CircleHelp } from "lucide-react";
import Image from "next/image";
import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * Champ de saisie avec étiquette, indication, message d'erreur et aide dépliable
 * (« Où trouver ma référence ? » + photo d'une facture, la référence entourée).
 * L'aide fonctionne sans JavaScript (élément <details>).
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
  help?: {
    title: string;
    text?: string;
    image?: { src: string; alt: string; width: number; height: number };
  };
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
      {help ? (
        <details className="group rounded-control bg-muted px-3.5 py-2 text-sm">
          <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 font-semibold text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
            <CircleHelp aria-hidden className="size-5" />
            {help.title}
          </summary>
          <div className="flex flex-col gap-3 pb-2 pt-1">
            {help.text ? <p className="text-base text-foreground">{help.text}</p> : null}
            {help.image ? (
              <Image
                src={help.image.src}
                alt={help.image.alt}
                width={help.image.width}
                height={help.image.height}
                className="h-auto w-full rounded-control ring-1 ring-border"
              />
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}
