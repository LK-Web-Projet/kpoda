import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ChannelChoices } from "@/components/kpoda/channel-choices";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { OnboardingSteps } from "@/components/kpoda/onboarding-steps";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { maskEmail } from "@/core/auth";
import { maskPhone } from "@/core/format";
import { getProfile } from "@/core/profile";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { onboardingYouAction } from "@/server/actions/account";
import { requireMember } from "@/server/auth/session";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Vous" };

/**
 * Inscription, étape 1 : prénom, nom, et où recevoir les rappels (email, WhatsApp, ou les deux).
 * Avec Google, le prénom est déjà rempli. WhatsApp coché sans numéro → étape « Votre numéro ».
 */
export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <OnboardingSteps current={1} />
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-extrabold">Faisons connaissance</h1>
        <p className="text-lg text-muted-foreground">Votre nom, et où vous voulez recevoir les rappels de vos factures.</p>
      </header>
      <Suspense fallback={<Skeleton className="h-72 w-full" />}>
        <Step />
      </Suspense>
    </div>
  );
}

async function Step() {
  const session = await requireMember();
  const profile = await getProfile(profileDeps(), session.userId);
  if (profile.onboardedAt) redirect("/accueil");
  const whatsappOn = isWhatsAppEnabled();
  return (
    <ActionForm action={onboardingYouAction} className="gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="prenom" className="text-base font-semibold">
            Prénom
          </Label>
          <Input id="prenom" name="displayName" defaultValue={profile.displayName ?? ""} maxLength={40} autoComplete="given-name" required />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="nom" className="text-base font-semibold">
            Nom
          </Label>
          <Input id="nom" name="lastName" defaultValue={profile.lastName ?? ""} maxLength={60} autoComplete="family-name" />
        </div>
      </div>
      <ChannelChoices
        emailMasked={profile.email ? maskEmail(profile.email) : null}
        phoneMasked={profile.phoneVerified && profile.phone ? maskPhone(profile.phone) : null}
        whatsappEnabled={whatsappOn}
        notifyByEmail={profile.notifyByEmail}
        notifyByWhatsapp={profile.notifyByWhatsapp}
      />
      <p className="text-sm text-muted-foreground">Les deux cochées : vous recevez le même rappel par email et sur WhatsApp. Vous pourrez changer dans Réglages.</p>
      <SubmitButton size="lg" pendingLabel="Enregistrement…">
        Continuer
      </SubmitButton>
    </ActionForm>
  );
}
