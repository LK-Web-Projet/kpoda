"use client";

/**
 * Attente de la confirmation WhatsApp : bouton « Ouvrir WhatsApp » (message prérempli),
 * puis suivi automatique toutes les 2,5 secondes jusqu'à la confirmation dans WhatsApp.
 */
import { CircleCheck, Hourglass, LoaderCircle, MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { pollWhatsAppAction, type WhatsAppPoll } from "@/server/actions/auth";

const POLL_MS = 2500;

export function WhatsAppWait({ href, code, simulated }: { href: string; code: string; simulated: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<WhatsAppPoll>({ status: "waiting", messageReceived: false });

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      // Pas de requête quand l'onglet est caché : on reprend au retour sur la page.
      if (document.visibilityState === "visible") {
        try {
          const result = await pollWhatsAppAction();
          if (stopped) return;
          setState(result);
          if (result.status === "confirmed") {
            router.replace(result.next);
            return;
          }
          if (result.status === "expired") return;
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
  }, [router]);

  if (state.status === "expired") {
    return (
      <div className="flex flex-col gap-4">
        <p className="flex items-start gap-2 text-base">
          <Hourglass aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          Cette demande a expiré (10 minutes). Recommencez, cela ne prend qu&apos;un instant.
        </p>
        <Button size="lg" onClick={() => router.replace("/connexion")}>
          Recommencer
        </Button>
      </div>
    );
  }

  const confirmed = state.status === "confirmed";
  const received = state.status === "waiting" && state.messageReceived;

  return (
    <div className="flex flex-col gap-5">
      <a
        href={href}
        target={simulated ? undefined : "_blank"}
        rel="noopener noreferrer"
        className={buttonVariants({ size: "lg", className: "w-full" })}
      >
        <MessageCircle aria-hidden />
        {simulated ? "Ouvrir le simulateur WhatsApp" : "Ouvrir WhatsApp"}
      </a>

      <ol className="flex flex-col gap-3 text-base">
        <li className="flex gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent font-bold text-accent-foreground">1</span>
          <span>
            Dans WhatsApp, touchez <strong>Envoyer</strong>. Le message contient le code{" "}
            <strong className="font-heading tracking-wider">{`${code.slice(0, 4)}-${code.slice(4)}`}</strong>.
          </span>
        </li>
        <li className="flex gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent font-bold text-accent-foreground">2</span>
          <span>
            Kpoda vous demande si c&apos;est bien vous : touchez <strong>Oui, c&apos;est moi</strong>.
          </span>
        </li>
      </ol>

      <p role="status" aria-live="polite" className="flex items-center gap-2 rounded-control bg-muted px-3.5 py-3 text-base">
        {confirmed ? (
          <>
            <CircleCheck aria-hidden className="size-5 text-ok" /> C&apos;est fait ! Ouverture de votre espace…
          </>
        ) : received ? (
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
