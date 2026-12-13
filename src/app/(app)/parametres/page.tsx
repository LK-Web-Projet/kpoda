import { ChevronRight, CircleCheck, CircleHelp, LogOut, MessageCircle, MonitorSmartphone, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChannelChoices } from "@/components/kpoda/channel-choices";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { InstallSettings } from "@/components/kpoda/install-app";
import { PushSettings } from "@/components/kpoda/push-notices";
import { CommuneSelect, HouseholdSelect, ReminderFields } from "@/components/kpoda/settings-fields";
import { ThemeSwitcher } from "@/components/kpoda/theme-switcher";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { maskEmail } from "@/core/auth";
import { maskPhone } from "@/core/format";
import { channelsSentence, effectiveChannels, getProfile } from "@/core/profile";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { updateChannelsAction, updateProfileAction, updateRemindersAction } from "@/server/actions/account";
import { logoutAction } from "@/server/actions/auth";
import { requireMember } from "@/server/auth/session";
import { pushStateOf } from "@/server/push/state";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Réglages" };

const rows = [
  { href: "/destinataires", label: "Mes proches", hint: "Qui reçoit aussi vos rappels, et pour quels services", icon: MessageCircle },
  { href: "/parametres/appareils", label: "Mes appareils", hint: "Où votre compte est connecté", icon: MonitorSmartphone },
  { href: "/parametres/donnees", label: "Mes données", hint: "Consentements, export, suppression", icon: ShieldCheck },
  { href: "/aide", label: "Aide", hint: "Questions fréquentes, nous contacter", icon: CircleHelp },
] as const;

/** Réglages (documentation/idéé.md, section 12.2) : où recevoir les rappels (WhatsApp, email), rappels, profil, compte. */
export default function Page() {
  return (
    <div className="flex flex-col gap-8 py-2">
      <h1 className="font-heading text-3xl font-bold">Réglages</h1>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-card" />}>
        <Settings />
      </Suspense>

      <ThemeSwitcher />

      <InstallSettings />

      <nav aria-labelledby="compte" className="flex flex-col gap-3">
        <h2 id="compte" className="font-heading text-lg font-bold">
          Compte et sécurité
        </h2>
        <ul className="flex flex-col overflow-hidden rounded-card bg-card ring-1 ring-border">
          {rows.map(({ href, label, hint, icon: Icon }) => (
            <li key={href} className="border-b border-border last:border-b-0">
              <Link href={href} className="flex min-h-16 items-center gap-3 px-4 py-3 outline-none hover:bg-muted focus-visible:bg-muted">
                <Icon aria-hidden className="size-6 text-muted-foreground" />
                <span className="flex flex-1 flex-col">
                  <span className="text-base font-semibold">{label}</span>
                  <span className="text-sm text-muted-foreground">{hint}</span>
                </span>
                <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <form action={logoutAction}>
        <Button type="submit" variant="outline" size="lg" className="w-full">
          <LogOut aria-hidden />
          Se déconnecter
        </Button>
      </form>
    </div>
  );
}

async function Settings() {
  const session = await requireMember();
  const [profile, push] = await Promise.all([getProfile(profileDeps(), session.userId), pushStateOf(session.sessionId)]);
  const whatsappOn = isWhatsAppEnabled();
  const channels = effectiveChannels(profile, whatsappOn);
  const phoneMasked = profile.phoneVerified && profile.phone ? maskPhone(profile.phone) : null;
  const emailMasked = profile.email ? maskEmail(profile.email) : null;
  return (
    <>
      <section aria-labelledby="profil" className="flex flex-col gap-4 rounded-card bg-card p-4 ring-1 ring-border">
        <h2 id="profil" className="font-heading text-lg font-bold">
          Mon profil
        </h2>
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
      </section>

      <section aria-labelledby="canal" className="flex flex-col gap-4 rounded-card bg-card p-4 ring-1 ring-border">
        <h2 id="canal" className="font-heading text-lg font-bold">
          Où recevoir vos rappels
        </h2>
        <p className={channels.length > 0 ? "text-base" : "rounded-control bg-soon-bg px-3.5 py-3 text-base font-medium text-soon"}>
          {channels.length > 0 ? (
            <>
              Vos rappels arrivent <strong className="font-semibold">{channelsSentence(channels)}</strong>.
            </>
          ) : (
            "Vous ne recevez aucun rappel pour le moment : cochez une case ci-dessous, et ajoutez votre email si besoin."
          )}
        </p>
        <ActionForm action={updateChannelsAction}>
          <ChannelChoices
            emailMasked={emailMasked}
            phoneMasked={phoneMasked}
            whatsappEnabled={whatsappOn}
            notifyByEmail={profile.notifyByEmail}
            notifyByWhatsapp={profile.notifyByWhatsapp}
          />
          <SubmitButton className="self-start" pendingLabel="Enregistrement…">
            Enregistrer mes choix
          </SubmitButton>
        </ActionForm>

        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <h3 className="text-base font-semibold">Mon email</h3>
          {emailMasked ? (
            <p className="flex items-center gap-2 text-base">
              <CircleCheck aria-hidden className="size-5 text-ok" />
              {emailMasked} · vérifié
            </p>
          ) : (
            <p className="text-base text-muted-foreground">Aucune adresse email.</p>
          )}
          <Link href="/parametres/email" className={buttonVariants({ variant: "outline", className: "self-start" })}>
            {emailMasked ? "Changer d'email" : "Ajouter mon email"}
          </Link>
        </div>

        {whatsappOn || phoneMasked ? (
          <div className="flex flex-col gap-2 border-t border-border pt-4">
            <h3 className="text-base font-semibold">Mon numéro WhatsApp</h3>
            {phoneMasked ? (
              <p className="flex items-center gap-2 text-base">
                <CircleCheck aria-hidden className="size-5 text-ok" />
                <span className="font-heading tracking-wide">{phoneMasked}</span> · vérifié
              </p>
            ) : (
              <p className="text-base text-muted-foreground">Aucun numéro relié.</p>
            )}
            {whatsappOn ? (
              <Link href="/parametres/whatsapp" className={buttonVariants({ variant: "outline", className: "self-start" })}>
                {phoneMasked ? "Changer de numéro" : "Relier mon numéro"}
              </Link>
            ) : (
              <p className="text-sm text-muted-foreground">WhatsApp est temporairement indisponible : bientôt de retour.</p>
            )}
          </div>
        ) : null}
      </section>

      {push ? <PushSettings push={push} details={profile.pushDetails} devices={profile.pushDevices} /> : null}

      <section aria-labelledby="rappels" className="flex flex-col gap-4 rounded-card bg-card p-4 ring-1 ring-border">
        <h2 id="rappels" className="font-heading text-lg font-bold">
          Mes rappels
        </h2>
        <ActionForm action={updateRemindersAction}>
          <ReminderFields day={profile.reminderDay} hour={profile.reminderHour} notifications={profile.notifications} />
          <SubmitButton className="self-start" pendingLabel="Enregistrement…">
            Enregistrer
          </SubmitButton>
        </ActionForm>
      </section>

    </>
  );
}
