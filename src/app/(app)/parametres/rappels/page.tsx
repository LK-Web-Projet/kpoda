import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChannelChoices } from "@/components/kpoda/channel-choices";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { ReminderFields } from "@/components/kpoda/settings-fields";
import { SettingsCard, SettingsPage } from "@/components/kpoda/settings-page";
import { Skeleton } from "@/components/ui/skeleton";
import { maskEmail } from "@/core/auth";
import { maskPhone } from "@/core/format";
import { channelsSentence, effectiveChannels, getProfile } from "@/core/profile";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { updateChannelsAction, updateRemindersAction } from "@/server/actions/account";
import { requireMember } from "@/server/auth/session";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Rappels" };

/** Où les rappels arrivent, quel jour, à quelle heure, et pour quels événements. */
export default function Page() {
  return (
    <SettingsPage title="Rappels" intro="Choisissez où, quand et pourquoi Kpoda vous prévient.">
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-card" />}>
        <Reminders />
      </Suspense>
    </SettingsPage>
  );
}

async function Reminders() {
  const session = await requireMember();
  const profile = await getProfile(profileDeps(), session.userId);
  const whatsappOn = isWhatsAppEnabled();
  const channels = effectiveChannels(profile, whatsappOn);
  return (
    <>
      <SettingsCard id="ou" title="Où les recevoir">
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
            emailMasked={profile.email ? maskEmail(profile.email) : null}
            phoneMasked={profile.phoneVerified && profile.phone ? maskPhone(profile.phone) : null}
            whatsappEnabled={whatsappOn}
            notifyByEmail={profile.notifyByEmail}
            notifyByWhatsapp={profile.notifyByWhatsapp}
            phoneHref="/parametres/whatsapp"
          />
          <SubmitButton className="self-start" pendingLabel="Enregistrement…">
            Enregistrer
          </SubmitButton>
        </ActionForm>
        <p className="border-t border-border pt-4 text-base">
          Aussi sur l&apos;écran de votre téléphone :{" "}
          <Link href="/parametres/notifications" className="font-semibold text-primary underline-offset-4 hover:underline">
            Notifications
          </Link>
        </p>
      </SettingsCard>

      <SettingsCard id="quand" title="Quand et pourquoi vous prévenir">
        <ActionForm action={updateRemindersAction}>
          <ReminderFields day={profile.reminderDay} hour={profile.reminderHour} notifications={profile.notifications} />
          <SubmitButton className="self-start" pendingLabel="Enregistrement…">
            Enregistrer
          </SubmitButton>
        </ActionForm>
        <p className="border-t border-border pt-4 text-base text-muted-foreground">
          Pour couper les rappels d&apos;un seul service, ouvrez-le dans{" "}
          <Link href="/services" className="font-semibold text-primary underline-offset-4 hover:underline">
            Services
          </Link>
          .
        </p>
      </SettingsCard>
    </>
  );
}
