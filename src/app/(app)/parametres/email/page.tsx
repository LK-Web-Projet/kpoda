import type { Metadata } from "next";
import { Suspense } from "react";
import { EmailChange } from "@/components/kpoda/email-change";
import { SettingsPage } from "@/components/kpoda/settings-page";
import { Skeleton } from "@/components/ui/skeleton";
import { maskEmail } from "@/core/auth";
import { getProfile } from "@/core/profile";
import { requireMember } from "@/server/auth/session";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Mon adresse email" };

/** Ajouter ou changer son adresse email (Mon profil) : un code est envoyé à la nouvelle adresse. */
export default function Page() {
  return (
    <SettingsPage
      title="Mon adresse email"
      intro="Pour recevoir vos rappels par email et vous connecter avec un code. Nous vérifions l'adresse avec un code à 6 chiffres."
      back={{ href: "/parametres/profil", label: "Mon profil" }}
    >
      <Suspense fallback={<Skeleton className="h-40 w-full rounded-card" />}>
        <Current />
      </Suspense>
    </SettingsPage>
  );
}

async function Current() {
  const session = await requireMember();
  const profile = await getProfile(profileDeps(), session.userId);
  return (
    <>
      {profile.email ? (
        <p className="rounded-card bg-card p-4 text-base ring-1 ring-border">
          Adresse actuelle : <strong className="font-semibold">{maskEmail(profile.email)}</strong>. Une fois la nouvelle vérifiée,
          l&apos;ancienne ne servira plus à vous connecter.
        </p>
      ) : null}
      <EmailChange doneHref="/parametres/profil" hasEmail={profile.email !== null} />
    </>
  );
}
