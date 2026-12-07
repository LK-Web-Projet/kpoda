import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OnboardingSteps } from "@/components/kpoda/onboarding-steps";
import { PhoneVerify } from "@/components/kpoda/phone-verify";
import { Skeleton } from "@/components/ui/skeleton";
import { getProfile } from "@/core/profile";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { requireMember } from "@/server/auth/session";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Votre numéro WhatsApp" };

/** Inscription, étape 1 : relier son numéro WhatsApp (déjà fait si connexion par WhatsApp). */
export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <OnboardingSteps current={1} />
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-extrabold">Votre numéro WhatsApp</h1>
        <p className="text-lg text-muted-foreground">C&apos;est là que nous vous enverrons les rappels de vos factures.</p>
      </header>
      <Suspense fallback={<Skeleton className="h-40 w-full" />}>
        <Step />
      </Suspense>
    </div>
  );
}

async function Step() {
  const session = await requireMember();
  const profile = await getProfile(profileDeps(), session.userId);
  if (profile.onboardedAt) redirect("/accueil");
  // Numéro déjà relié, ou WhatsApp en pause (les rappels partiront par email) : étape suivante.
  if (profile.phoneVerified || !isWhatsAppEnabled()) redirect("/bienvenue/service");
  return (
    <>
      <PhoneVerify doneHref="/bienvenue/service" />
      <Link href="/bienvenue/service" className="inline-flex min-h-12 items-center self-center text-base font-semibold text-primary underline-offset-4 hover:underline">
        Plus tard
      </Link>
      <p className="text-center text-sm text-muted-foreground">Sans numéro, vous ne recevrez pas de rappels sur WhatsApp. Vous pourrez le relier dans Réglages.</p>
    </>
  );
}
