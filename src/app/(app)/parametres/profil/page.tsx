import { CircleCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { CommuneSelect, HouseholdSelect } from "@/components/kpoda/settings-fields";
import { SettingsCard, SettingsPage } from "@/components/kpoda/settings-page";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { maskEmail } from "@/core/auth";
import { maskPhone } from "@/core/format";
import { getProfile } from "@/core/profile";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { updateProfileAction } from "@/server/actions/account";
import { requireMember } from "@/server/auth/session";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Mon profil" };

/** Qui on est, et comment nous joindre : identité, email, numéro WhatsApp. */
export default function Page() {
  return (
    <SettingsPage title="Mon profil" intro="Votre nom, et les adresses où vous joindre.">
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-card" />}>
        <Profile />
      </Suspense>
    </SettingsPage>
  );
}

async function Profile() {
  const session = await requireMember();
  const profile = await getProfile(profileDeps(), session.userId);
  const whatsappOn = isWhatsAppEnabled();
  const phone = profile.phoneVerified && profile.phone ? maskPhone(profile.phone) : null;
  return (
    <>
      <SettingsCard id="identite" title="Qui êtes-vous ?">
        <ActionForm action={updateProfileAction}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="prenom" className="text-base font-semibold">
                Prénom (pour vous saluer)
              </Label>
              <Input id="prenom" name="displayName" defaultValue={profile.displayName ?? ""} maxLength={40} autoComplete="given-name" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="nom" className="text-base font-semibold">
                Nom
              </Label>
              <Input id="nom" name="lastName" defaultValue={profile.lastName ?? ""} maxLength={60} autoComplete="family-name" />
            </div>
          </div>
          <CommuneSelect value={profile.commune} />
          <HouseholdSelect value={profile.householdType} />
          <SubmitButton className="self-start" pendingLabel="Enregistrement…">
            Enregistrer
          </SubmitButton>
        </ActionForm>
      </SettingsCard>

      <SettingsCard id="email" title="Mon email" className="gap-3">
        {profile.email ? (
          <Verified>{maskEmail(profile.email)}</Verified>
        ) : (
          <p className="text-base text-muted-foreground">Aucune adresse email.</p>
        )}
        <Link href="/parametres/email" className={buttonVariants({ variant: "outline", className: "self-start" })}>
          {profile.email ? "Changer d'email" : "Ajouter mon email"}
        </Link>
      </SettingsCard>

      {whatsappOn || phone ? (
        <SettingsCard id="whatsapp" title="Mon numéro WhatsApp" className="gap-3">
          {phone ? (
            <Verified>
              <span className="font-heading tracking-wide">{phone}</span>
            </Verified>
          ) : (
            <p className="text-base text-muted-foreground">Aucun numéro relié.</p>
          )}
          {whatsappOn ? (
            <Link href="/parametres/whatsapp" className={buttonVariants({ variant: "outline", className: "self-start" })}>
              {phone ? "Changer de numéro" : "Relier mon numéro"}
            </Link>
          ) : (
            <p className="text-sm text-muted-foreground">WhatsApp est temporairement indisponible : bientôt de retour.</p>
          )}
        </SettingsCard>
      ) : null}
    </>
  );
}

const Verified = ({ children }: { children: ReactNode }) => (
  <p className="flex items-center gap-2 text-base">
    <CircleCheck aria-hidden className="size-5 shrink-0 text-ok" />
    <span className="min-w-0 wrap-break-word">{children} · vérifié</span>
  </p>
);
