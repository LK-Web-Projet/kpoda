"use client";

/**
 * « Vérifier sur WhatsApp » (inscription, étape 1 ; Réglages) : documentation/idéé.md, section 11.2.
 *
 * 1. Le bouton crée la demande et affiche « Ouvrir WhatsApp » (message prérempli avec le code).
 * 2. La personne touche « Envoyer », puis « Oui, c'est moi » dans WhatsApp.
 * 3. La page interroge l'état toutes les 2,5 s et avance seule dès que le numéro est relié.
 */
import { CircleCheck, Hourglass, LoaderCircle, MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { FormError } from "@/components/kpoda/auth/form-error";
import { SubmitButton } from "@/components/kpoda/forms";
import { buttonVariants } from "@/components/ui/button";
import { type PhonePoll, type PhoneVerifyState, pollPhoneVerificationAction, startPhoneVerificationAction } from "@/server/actions/account";

const POLL_MS = 2500;

export function PhoneVerify({ doneHref, startLabel = "Vérifier sur WhatsApp" }: { doneHref: string; startLabel?: string }) {
  const [state, start] = useActionState<PhoneVerifyState, FormData>(startPhoneVerificationAction, null);
  const started = state && "code" in state ? state : null;

  if (!started) {
    return (
      <form action={start} className="flex flex-col gap-3">
        <SubmitButton size="lg" pendingLabel="Un instant…">
          <MessageCircle aria-hidden />
          {startLabel}
        </SubmitButton>
        <FormError message={state && "error" in state ? state.error : null} />
      </form>
    );
  }
  return <PhoneWait key={started.code} started={started} doneHref={doneHref} restart={start} />;
}

function PhoneWait({
  started,
  doneHref,
  restart,
}: {
  started: { code: string; href: string; simulated: boolean };
  doneHref: string;
  restart: (formData: FormData) => void;
}) {
  const router = useRouter();
  const [poll, setPoll] = useState<PhonePoll>({ verified: false, messageReceived: false, expired: false });

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      // Pas de requête quand l'onglet est caché (la personne est dans WhatsApp) : reprise au retour.
      if (document.visibilityState === "visible") {
        try {
          const result = await pollPhoneVerificationAction();
          if (stopped) return;
          setPoll(result);
          if (result.verified) {
            router.replace(doneHref);
            router.refresh();
            return;
          }
          if (result.expired) return;
        } catch {
          // Réseau coupé : on réessaie au prochain tour.
        }
      }
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [router, doneHref]);

  if (poll.expired && !poll.verified) {
    return (
      <form action={restart} className="flex flex-col gap-4">
        <p className="flex items-start gap-2 text-base">
          <Hourglass aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          Cette demande n&apos;est plus valable (10 minutes, ou réponse « Non »). Recommencez, cela ne prend qu&apos;un instant.
        </p>
        <SubmitButton size="lg">Recommencer</SubmitButton>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <a
        href={started.href}
        target={started.simulated ? undefined : "_blank"}
        rel="noopener noreferrer"
        className={buttonVariants({ size: "lg", className: "w-full" })}
      >
        <MessageCircle aria-hidden />
        {started.simulated ? "Ouvrir le simulateur WhatsApp" : "Ouvrir WhatsApp"}
      </a>
      <ol className="flex flex-col gap-3 text-base">
        <li className="flex gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent font-bold text-accent-foreground">1</span>
          <span>
            Dans WhatsApp, touchez <strong>Envoyer</strong>. Le message contient le code{" "}
            <strong className="font-heading tracking-wider">{`${started.code.slice(0, 4)}-${started.code.slice(4)}`}</strong>.
          </span>
        </li>
        <li className="flex gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent font-bold text-accent-foreground">2</span>
          <span>
            Kpoda vous demande confirmation : touchez <strong>Oui, c&apos;est moi</strong>.
          </span>
        </li>
      </ol>
      <p role="status" aria-live="polite" className="flex items-center gap-2 rounded-control bg-muted px-3.5 py-3 text-base">
        {poll.verified ? (
          <>
            <CircleCheck aria-hidden className="size-5 text-ok" /> Numéro relié !
          </>
        ) : poll.messageReceived ? (
          <>
            <LoaderCircle aria-hidden className="size-5 animate-spin" /> Message reçu. Touchez « Oui, c&apos;est moi » dans WhatsApp.
          </>
        ) : (
          <>
            <LoaderCircle aria-hidden className="size-5 animate-spin" /> En attente de votre message WhatsApp…
          </>
        )}
      </p>
    </div>
  );
}
