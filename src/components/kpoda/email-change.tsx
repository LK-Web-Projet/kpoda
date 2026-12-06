"use client";

/**
 * Ajouter ou changer son adresse email (Mon profil) : 1. l'adresse, 2. le code reçu.
 * L'adresse n'est enregistrée qu'une fois le code recopié.
 */
import { CircleCheck, LoaderCircle, Mail } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { FieldWithHelp } from "@/components/kpoda/field-with-help";
import { Button } from "@/components/ui/button";
import { type EmailChangeState, emailChangeAction } from "@/server/actions/account";

export function EmailChange({ doneHref, hasEmail }: { doneHref: string; hasEmail: boolean }) {
  const [state, action, pending] = useActionState<EmailChangeState, FormData>(emailChangeAction, null);

  if (state?.step === "done") {
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="flex items-start gap-2 rounded-control bg-ok-bg px-3.5 py-3 text-base font-medium text-ok">
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>Adresse vérifiée et enregistrée : {state.masked}. Vous pouvez aussi vous connecter avec elle.</span>
        </p>
        <Link href={doneHref} className="self-start text-base font-semibold text-primary underline-offset-4 hover:underline">
          Retour à mon profil
        </Link>
      </div>
    );
  }

  if (state?.step === "code") {
    return (
      <form action={action} className="flex flex-col gap-4" noValidate>
        <p className="text-base">
          Nous venons d&apos;envoyer un code à <strong className="font-semibold">{state.masked}</strong>. Il est valable 10 minutes
          (regardez aussi dans les indésirables).
        </p>
        <FieldWithHelp
          id="code"
          name="code"
          label="Le code à 6 chiffres"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          required
          error={state.error}
        />
        <Button type="submit" name="intent" value="verifier" size="lg" disabled={pending}>
          {pending ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
          {pending ? "Vérification…" : "Valider"}
        </Button>
        <Button type="submit" name="intent" value="autre" variant="ghost" disabled={pending} className="self-start">
          Changer d&apos;adresse
        </Button>
      </form>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FieldWithHelp
        id="email"
        name="email"
        type="email"
        label={hasEmail ? "Votre nouvelle adresse email" : "Votre adresse email"}
        autoComplete="email"
        inputMode="email"
        placeholder="exemple@gmail.com"
        required
        error={state?.error}
      />
      <Button type="submit" name="intent" value="envoyer" size="lg" disabled={pending}>
        {pending ? <LoaderCircle aria-hidden className="animate-spin" /> : <Mail aria-hidden />}
        {pending ? "Envoi…" : "Recevoir un code"}
      </Button>
    </form>
  );
}
