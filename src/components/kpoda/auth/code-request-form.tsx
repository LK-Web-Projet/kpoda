"use client";

/**
 * Demande d'un code à 6 chiffres : par email (cas courant) ou par WhatsApp (repli payant).
 */
import { LoaderCircle, Mail, MessageCircle } from "lucide-react";
import { useActionState } from "react";
import { FieldWithHelp } from "@/components/kpoda/field-with-help";
import { Button } from "@/components/ui/button";
import { type FormState, requestCodeAction } from "@/server/actions/auth";
import { FormError } from "./form-error";
import { Turnstile } from "./turnstile";

export function CodeRequestForm({
  channel,
  next,
  turnstileSiteKey,
}: {
  channel: "email" | "whatsapp";
  next: string;
  turnstileSiteKey: string | null;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(requestCodeAction, null);
  const fieldError = state?.field === "email" || state?.field === "phone" ? state.error : undefined;
  const formError = fieldError ? undefined : state?.error;

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="channel" value={channel} />
      <input type="hidden" name="suivant" value={next} />
      {channel === "email" ? (
        <FieldWithHelp
          id="email"
          name="email"
          type="email"
          label="Votre adresse email"
          autoComplete="email"
          inputMode="email"
          placeholder="exemple@gmail.com"
          required
          error={fieldError}
        />
      ) : (
        <FieldWithHelp
          id="phone"
          name="phone"
          type="tel"
          label="Votre numéro WhatsApp"
          hint="Exemple : 01 97 00 00 81"
          autoComplete="tel"
          inputMode="tel"
          required
          error={fieldError}
        />
      )}
      <Turnstile siteKey={turnstileSiteKey} />
      <FormError message={formError} />
      <Button type="submit" size="lg" variant={channel === "email" ? "outline" : "default"} disabled={pending}>
        {pending ? (
          <LoaderCircle aria-hidden className="animate-spin" />
        ) : channel === "email" ? (
          <Mail aria-hidden />
        ) : (
          <MessageCircle aria-hidden />
        )}
        {pending ? "Envoi…" : channel === "email" ? "Recevoir un code" : "Recevoir un code sur WhatsApp"}
      </Button>
    </form>
  );
}
