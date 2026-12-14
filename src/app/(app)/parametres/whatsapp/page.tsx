import type { Metadata } from "next";
import { Suspense } from "react";
import { PhoneVerify } from "@/components/kpoda/phone-verify";
import { SettingsPage } from "@/components/kpoda/settings-page";
import { Skeleton } from "@/components/ui/skeleton";
import { maskPhone } from "@/core/format";
import { getProfile } from "@/core/profile";
import { isWhatsAppEnabled, WHATSAPP_PAUSED } from "@/lib/whatsapp-pause";
import { requireMember } from "@/server/auth/session";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Numéro WhatsApp" };

/** Relier (ou changer) son numéro WhatsApp depuis les Réglages : même parcours qu'à l'inscription. */
export default function Page() {
  return (
    <SettingsPage
      title="Numéro WhatsApp"
      intro="C'est là que partent vos rappels. Il suffit d'envoyer un message depuis le bon téléphone : rien à recopier."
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
      {profile.phoneVerified && profile.phone ? (
        <p className="rounded-card bg-card p-4 text-base ring-1 ring-border">
          Numéro actuel : <strong className="font-heading tracking-wide">{maskPhone(profile.phone)}</strong>. Pour le remplacer, faites la même chose depuis le nouveau téléphone.
        </p>
      ) : null}
      {isWhatsAppEnabled() ? (
        <PhoneVerify doneHref="/parametres/profil" startLabel={profile.phoneVerified ? "Changer de numéro sur WhatsApp" : "Vérifier sur WhatsApp"} />
      ) : (
        <p role="status" className="rounded-card bg-muted p-4 text-base">
          {WHATSAPP_PAUSED.phone}
        </p>
      )}
    </>
  );
}
