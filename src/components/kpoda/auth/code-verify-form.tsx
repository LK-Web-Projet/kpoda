"use client";

import { LoaderCircle } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type FormState, verifyCodeAction } from "@/server/actions/auth";
import { FormError } from "./form-error";

/** Saisie du code reçu : grand champ chiffré, rempli automatiquement par le téléphone si possible. */
export function CodeVerifyForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(verifyCodeAction, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <Label htmlFor="code" className="text-base font-semibold">
        Code à 6 chiffres
      </Label>
      <Input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]*"
        maxLength={7}
        required
        autoFocus
        aria-describedby={state?.error ? "code-erreur" : undefined}
        aria-invalid={state?.error ? true : undefined}
        className="h-14 text-center font-heading text-2xl font-bold tracking-[0.4em] tabular-nums"
      />
      <FormError id="code-erreur" message={state?.error} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
        {pending ? "Vérification…" : "Me connecter"}
      </Button>
    </form>
  );
}
