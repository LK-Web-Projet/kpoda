import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PhoneVerify } from "@/components/kpoda/phone-verify";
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
    <div className="flex flex-col gap-6 py-2">
      <Link href="/parametres" className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-5" />
        Réglages
      </Link>
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-bold">Numéro WhatsApp</h1>
        <p className="text-base text-muted-foreground">
          C&apos;est là que partent vos rappels. Il suffit d&apos;envoyer un message depuis le bon téléphone : rien à recopier.
        </p>
      </header>
      <Suspense fallback={<Skeleton className="h-40 w-full rounded-card" />}>
        <Current />
      </Suspense>
    </div>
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
        <PhoneVerify doneHref="/parametres?numero=1" startLabel={profile.phoneVerified ? "Changer de numéro sur WhatsApp" : "Vérifier sur WhatsApp"} />
      ) : (
        <p role="status" className="rounded-card bg-muted p-4 text-base">
          {WHATSAPP_PAUSED.phone}
        </p>
      )}
    </>
  );
}
