import { CircleCheck, MessageCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { DatesCounter } from "@/components/kpoda/landing/dates-counter";
import { EnergyYear } from "@/components/kpoda/landing/energy-year";
import { LandingHero } from "@/components/kpoda/landing/hero";
import { MonthDemo } from "@/components/kpoda/landing/month-demo";
import { Profiles } from "@/components/kpoda/landing/profiles";
import { FinalCall, HowItWorks, Questions } from "@/components/kpoda/landing/sections";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";

export const metadata: Metadata = { title: { absolute: "Kpoda – Ne ratez plus aucune facture" } };

/** Page de présentation (modèle « la troupe ») : une action principale, « Commencer gratuitement ». */
export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <>
      <Suspense fallback={null}>
        <Notice searchParams={searchParams} />
      </Suspense>
      <LandingHero
        secondaryAction={
          <Suspense fallback={null}>
            <WhatsAppButton />
          </Suspense>
        }
      />
      <DatesCounter />
      <MonthDemo />
      <Profiles />
      <EnergyYear />
      <HowItWorks />
      <Questions />
      <FinalCall />
    </>
  );
}

/** « Continuer avec WhatsApp », seulement si WhatsApp n'est pas en pause (lu à la demande, jamais au build). */
async function WhatsAppButton() {
  await connection();
  if (!isWhatsAppEnabled()) return null;
  return (
    <Link
      href="/connexion"
      className="inline-flex min-h-13 items-center gap-2.5 rounded-control border-[1.5px] border-white/70 px-5.5 text-base font-semibold text-white outline-none transition-colors hover:bg-white/10 focus-visible:ring-3 focus-visible:ring-amber-400"
    >
      <MessageCircle aria-hidden className="size-5" />
      Continuer avec WhatsApp
    </Link>
  );
}

async function Notice({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const { compte } = await searchParams;
  if (compte !== "supprime") return null;
  return (
    <div className="bg-hero px-4 pt-2 sm:px-8">
      <p role="status" className="mx-auto flex max-w-6xl items-center gap-2 rounded-control bg-ok-bg px-3.5 py-3 text-base font-medium text-ok">
        <CircleCheck aria-hidden className="size-5" /> Votre compte a été supprimé. Merci d&apos;avoir utilisé Kpoda.
      </p>
    </div>
  );
}
