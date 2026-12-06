import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CodeRequestForm } from "@/components/kpoda/auth/code-request-form";
import { WhatsAppWait } from "@/components/kpoda/auth/whatsapp-wait";
import { Skeleton } from "@/components/ui/skeleton";
import { waLoginMessage } from "@/core/auth";
import { getConfig } from "@/lib/config";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { readPendingWhatsApp } from "@/server/auth/pending";
import { turnstileSiteKey } from "@/server/auth/turnstile";

export const metadata: Metadata = { title: "Connexion avec WhatsApp" };

export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-extrabold">Continuer avec WhatsApp</h1>
        <p className="text-lg text-muted-foreground">Un message suffit : aucun code à recopier.</p>
      </header>
      <Suspense fallback={<Skeleton className="h-72 w-full" />}>
        <WhatsAppStep />
      </Suspense>
    </div>
  );
}

async function WhatsAppStep() {
  // Le cookie d'abord : la page est alors rendue à la demande (jamais au build, où la
  // configuration de production n'est pas lue).
  const pending = await readPendingWhatsApp();
  if (!isWhatsAppEnabled()) redirect("/connexion?erreur=whatsapp_indisponible");
  if (!pending) redirect("/connexion");

  const config = getConfig();
  const number = config.whatsapp.businessNumber;
  // Sans numéro configuré (développement) : le simulateur remplace WhatsApp.
  const simulated = !config.whatsapp.cloudApi || !number;
  const text = encodeURIComponent(waLoginMessage(pending.code));
  const href = simulated ? `/simulateur-whatsapp?texte=${text}` : `https://wa.me/${number}?text=${text}`;

  return (
    <>
      <WhatsAppWait href={href} code={pending.code} simulated={simulated} />

      <details className="group rounded-card bg-card p-4 ring-1 ring-border">
        <summary className="flex min-h-10 cursor-pointer list-none items-center font-semibold text-primary [&::-webkit-details-marker]:hidden">
          WhatsApp n&apos;est pas sur ce téléphone ? Recevoir un code
        </summary>
        <div className="pt-4">
          <CodeRequestForm channel="whatsapp" next={pending.next} turnstileSiteKey={turnstileSiteKey()} />
        </div>
      </details>

      <Link
        href="/connexion"
        className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline"
      >
        <ArrowLeft aria-hidden className="size-5" />
        Autre moyen de connexion
      </Link>
    </>
  );
}
