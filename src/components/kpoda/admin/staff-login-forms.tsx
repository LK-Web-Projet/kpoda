"use client";

/**
 * Connexion de l'équipe : adresse professionnelle, code reçu par email, code de l'application.
 */
import { LoaderCircle } from "lucide-react";
import { useActionState } from "react";
import { FormError } from "@/components/kpoda/auth/form-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionState } from "@/server/actions/helpers";
import { requestStaffCodeAction, verifyStaffCodeAction, verifyStaffMfaAction } from "@/server/actions/staff";

export function StaffEmailForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(requestStaffCodeAction, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <Label htmlFor="email" className="text-base font-semibold">
        Adresse professionnelle
      </Label>
      <Input
        id="email"
        name="email"
        type="email"
        autoComplete="username"
        required
        autoFocus
        aria-describedby={state?.error ? "email-erreur" : undefined}
        aria-invalid={state?.error ? true : undefined}
        className="h-12 text-base"
      />
      <FormError id="email-erreur" message={state?.error} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
        {pending ? "Envoi…" : "Recevoir un code"}
      </Button>
    </form>
  );
}

function SixDigitForm({
  action: serverAction,
  label,
  submit,
  autoComplete,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  label: string;
  submit: string;
  autoComplete: "one-time-code" | "off";
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(serverAction, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <Label htmlFor="code" className="text-base font-semibold">
        {label}
      </Label>
      <Input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete={autoComplete}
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
        {pending ? "Vérification…" : submit}
      </Button>
    </form>
  );
}

export function StaffCodeForm() {
  return <SixDigitForm action={verifyStaffCodeAction} label="Code reçu par email" submit="Continuer" autoComplete="one-time-code" />;
}

export function StaffMfaForm({ enrolling }: { enrolling: boolean }) {
  return (
    <SixDigitForm
      action={verifyStaffMfaAction}
      label="Code affiché dans l'application"
      submit={enrolling ? "Activer et me connecter" : "Me connecter"}
      autoComplete="off"
    />
  );
}
