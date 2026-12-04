import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { OnboardingSteps } from "@/components/kpoda/onboarding-steps";
import { AcquisitionSelect, CommuneSelect, HouseholdSelect, ReminderFields } from "@/components/kpoda/settings-fields";
import { Skeleton } from "@/components/ui/skeleton";
import { getProfile } from "@/core/profile";
import { completeOnboardingAction } from "@/server/actions/account";
import { requireMember } from "@/server/auth/session";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Vos rappels" };

/**
 * Inscription, étape 3 : rappels (le 25 à 8 h par défaut), types de messages cochés par défaut,
 * puis questions FACULTATIVES et case IA NON cochée (documentation/donnees-et-ia.md, section 3).
 */
export default function Page() {
  return (
    <div className="flex flex-col gap-6">
      <OnboardingSteps current={3} />
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-extrabold">Vos rappels</h1>
        <p className="text-lg text-muted-foreground">Les réglages proposés conviennent à la plupart des gens : vous pouvez simplement valider.</p>
      </header>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Step />
      </Suspense>
    </div>
  );
}

async function Step() {
  const session = await requireMember();
  const profile = await getProfile(profileDeps(), session.userId);
  if (profile.onboardedAt) redirect("/accueil");
  return (
    <ActionForm action={completeOnboardingAction} className="gap-5">
      <ReminderFields day={profile.reminderDay} hour={profile.reminderHour} notifications={profile.notifications} />
      <p className="text-sm text-muted-foreground">
        Vous pourrez ajouter un proche qui recevra aussi les rappels, dans « Destinataires ».
      </p>

      <details className="rounded-card bg-card p-4 ring-1 ring-border">
        <summary className="flex min-h-10 cursor-pointer list-none items-center font-semibold text-primary [&::-webkit-details-marker]:hidden">
          Quelques questions pour mieux vous servir (facultatif)
        </summary>
        <div className="flex flex-col gap-4 pt-4">
          <CommuneSelect value={profile.commune} />
          <HouseholdSelect value={profile.householdType} />
          <AcquisitionSelect />
        </div>
      </details>

      <label className="flex cursor-pointer items-start gap-3 rounded-card bg-card p-4 ring-1 ring-border has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
        <input type="checkbox" name="ia" className="mt-0.5 size-6 shrink-0 accent-primary" />
        <span className="flex flex-col gap-1 text-base">
          J&apos;accepte que mes données, rendues anonymes, aident à améliorer les services de Kpoda grâce à l&apos;IA.
          <span className="text-sm text-muted-foreground">Facultatif. Vous pouvez changer d&apos;avis à tout moment dans « Mes données ».</span>
        </span>
      </label>

      <SubmitButton size="lg" pendingLabel="Un instant…">
        Terminer
      </SubmitButton>
    </ActionForm>
  );
}
