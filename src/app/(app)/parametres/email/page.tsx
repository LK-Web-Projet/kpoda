import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EmailChange } from "@/components/kpoda/email-change";
import { Skeleton } from "@/components/ui/skeleton";
import { maskEmail } from "@/core/auth";
import { getProfile } from "@/core/profile";
import { requireMember } from "@/server/auth/session";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Mon adresse email" };

/** Ajouter ou changer son adresse email (Mon profil) : un code est envoyé à la nouvelle adresse. */
export default function Page() {
  return (
    <div className="flex flex-col gap-6 py-2">
      <Link href="/parametres" className="inline-flex min-h-12 items-center gap-2 self-start text-base font-semibold text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden className="size-5" />
        Réglages
      </Link>
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-bold">Mon adresse email</h1>
        <p className="text-base text-muted-foreground">
          Pour recevoir vos rappels par email et vous connecter avec un code. Nous vérifions l&apos;adresse avec un code à 6 chiffres.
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
      {profile.email ? (
        <p className="rounded-card bg-card p-4 text-base ring-1 ring-border">
          Adresse actuelle : <strong className="font-semibold">{maskEmail(profile.email)}</strong>. Une fois la nouvelle vérifiée,
          l&apos;ancienne ne servira plus à vous connecter.
        </p>
      ) : null}
      <EmailChange doneHref="/parametres" hasEmail={profile.email !== null} />
    </>
  );
}
