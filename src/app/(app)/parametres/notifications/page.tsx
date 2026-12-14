import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PushSettings } from "@/components/kpoda/push-notices";
import { SettingsPage } from "@/components/kpoda/settings-page";
import { Skeleton } from "@/components/ui/skeleton";
import { getProfile } from "@/core/profile";
import { requireMember } from "@/server/auth/session";
import { pushStateOf } from "@/server/push/state";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Notifications sur cet appareil" };

/** Notifications du téléphone ou de l'ordinateur : activer, essayer, couper, détails affichés. */
export default function Page() {
  return (
    <SettingsPage title="Notifications" intro="Vos rappels sur l'écran de votre téléphone ou de votre ordinateur.">
      <Suspense fallback={<Skeleton className="h-48 w-full rounded-card" />}>
        <Device />
      </Suspense>
      <p className="px-1 text-base text-muted-foreground">
        L&apos;heure et le type de messages se choisissent dans{" "}
        <Link href="/parametres/rappels" className="font-semibold text-primary underline-offset-4 hover:underline">
          Rappels
        </Link>
        .
      </p>
    </SettingsPage>
  );
}

async function Device() {
  const session = await requireMember();
  const [profile, push] = await Promise.all([getProfile(profileDeps(), session.userId), pushStateOf(session.sessionId)]);
  if (!push) return <p className="rounded-card bg-muted p-4 text-base">Indisponible pour le moment. Réessayez dans quelques minutes.</p>;
  return <PushSettings push={push} details={profile.pushDetails} devices={profile.pushDevices} />;
}
