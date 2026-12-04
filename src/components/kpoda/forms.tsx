"use client";

/**
 * Formulaires de l'espace client, branchés sur des actions serveur (src/server/actions).
 *
 * - <ActionForm> : envoie le formulaire à l'action et affiche son message (réussite ou erreur)
 *   juste en dessous, lu par les lecteurs d'écran. Utilisable depuis une page serveur :
 *   <ActionForm action={markDuePaidAction} hidden={{ dueId }}><SubmitButton>J'ai payé</SubmitButton></ActionForm>
 * - <SubmitButton> : bouton d'envoi qui se désactive et montre un indicateur pendant l'envoi
 *   (une personne peu habituée touche souvent deux fois).
 */
import { CircleCheck, LoaderCircle } from "lucide-react";
import { type ComponentProps, type ReactNode, useActionState } from "react";
import { useFormStatus } from "react-dom";
import { FormError } from "@/components/kpoda/auth/form-error";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ActionState } from "@/server/actions/helpers";

export type FormAction = (prev: ActionState, formData: FormData) => Promise<ActionState>;

export function SubmitButton({
  children,
  pendingLabel,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "type"> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-busy={pending || undefined} className={className} {...props}>
      {pending ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}

export function FormMessage({ state, id }: { state: ActionState; id?: string }) {
  if (state?.error) return <FormError id={id} message={state.error} />;
  if (state?.ok) {
    return (
      <p id={id} role="status" className="flex items-start gap-2 rounded-control bg-ok-bg px-3.5 py-3 text-base font-medium text-ok">
        <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
        <span>{state.ok}</span>
      </p>
    );
  }
  return null;
}

export function ActionForm({
  action,
  hidden,
  children,
  className,
  messageClassName,
}: {
  action: FormAction;
  /** Champs cachés (identifiants), ex. { followId } */
  hidden?: Readonly<Record<string, string>>;
  children: ReactNode;
  className?: string;
  messageClassName?: string;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(action, null);
  return (
    <form action={formAction} className={cn("flex flex-col gap-3", className)}>
      {hidden ? Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />) : null}
      {children}
      <div aria-live="polite" className={cn(!state && "hidden", messageClassName)}>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
