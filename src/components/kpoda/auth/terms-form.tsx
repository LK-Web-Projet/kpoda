"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { acceptTermsAction, type FormState } from "@/server/actions/auth";
import { FormError } from "./form-error";

const box =
  "flex cursor-pointer items-start gap-3 rounded-card bg-card p-4 ring-1 ring-border has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50";
const check = "mt-0.5 size-6 shrink-0 accent-primary";

/** Acceptation à l'inscription : conditions obligatoires ; amélioration par l'IA facultative, décochée. */
export function TermsForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(acceptTermsAction, null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <label className={box}>
        <input type="checkbox" name="conditions" required className={check} aria-describedby="conditions-erreur" />
        <span className="text-base">
          J&apos;accepte les{" "}
          <Link href="/conditions" target="_blank" className="font-semibold text-primary underline underline-offset-4">
            conditions d&apos;utilisation
          </Link>{" "}
          et la{" "}
          <Link href="/confidentialite" target="_blank" className="font-semibold text-primary underline underline-offset-4">
            politique de confidentialité
          </Link>
          . <span className="text-muted-foreground">(obligatoire)</span>
        </span>
      </label>
      <label className={box}>
        <input type="checkbox" name="ia" className={check} />
        <span className="flex flex-col gap-1 text-base">
          J&apos;accepte que mes données, rendues anonymes, aident à améliorer les services de Kpoda grâce à l&apos;IA.
          <span className="text-sm text-muted-foreground">Facultatif. Vous pouvez changer d&apos;avis à tout moment dans Paramètres.</span>
        </span>
      </label>
      <FormError id="conditions-erreur" message={state?.error} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
        Continuer
      </Button>
    </form>
  );
}
