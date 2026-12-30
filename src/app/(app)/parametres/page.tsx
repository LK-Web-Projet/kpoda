import { BellRing, CalendarClock, CircleHelp, Download, LockKeyhole, LogOut, Palette, ShieldCheck, Sparkles, UserRound, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SettingsGroup, type SettingsRow } from "@/components/kpoda/settings-page";
import { Button } from "@/components/ui/button";
import { listDevices, maskEmail } from "@/core/auth";
import { formatMonthYear } from "@/core/format/date";
import { channelsSentence, effectiveChannels, getProfile, memberTester } from "@/core/profile";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { logoutAction } from "@/server/actions/auth";
import { authDeps } from "@/server/auth/deps";
import { requireMember } from "@/server/auth/session";
import { pushStateOf } from "@/server/push/state";
import { profileDeps } from "@/server/services/deps";

export const metadata: Metadata = { title: "Réglages" };

type Key = "profil" | "rappels" | "notifications" | "securite";
type Status = Partial<Record<Key, Pick<SettingsRow, "hint" | "warn">>>;

/** Les rubriques ; `status` remplace la phrase d'explication par ce qui est réglé aujourd'hui. */
function groups(status: Status): { title: string; rows: SettingsRow[] }[] {
  return [
    {
      title: "Mon compte",
      rows: [{ href: "/parametres/profil", label: "Mon profil", hint: "Nom, email, téléphone", icon: UserRound, ...status.profil }],
    },
    {
      title: "Mes messages",
      rows: [
        { href: "/parametres/rappels", label: "Rappels", hint: "Où, quand et pourquoi vous prévenir", icon: CalendarClock, ...status.rappels },
        { href: "/parametres/notifications", label: "Notifications", hint: "Sur cet appareil", icon: BellRing, ...status.notifications },
        { href: "/destinataires", label: "Mes proches", hint: "Qui reçoit aussi vos rappels", icon: Users },
      ],
    },
    {
      title: "Application",
      rows: [
        { href: "/parametres/apparence", label: "Apparence", hint: "Clair, sombre ou automatique", icon: Palette },
        { href: "/parametres/application", label: "Installer Kpoda", hint: "Son icône sur votre écran d'accueil", icon: Download },
      ],
    },
    {
      title: "Sécurité et données",
      rows: [
        { href: "/parametres/securite", label: "Sécurité", hint: "Appareils connectés", icon: LockKeyhole, ...status.securite },
        { href: "/parametres/donnees", label: "Mes données", hint: "Vos choix, téléchargement, suppression", icon: ShieldCheck },
      ],
    },
    {
      title: "Besoin d'aide",
      rows: [{ href: "/aide", label: "Aide", hint: "Questions fréquentes, nous contacter", icon: CircleHelp }],
    },
  ];
}

const List = ({ status = {} }: { status?: Status }) => groups(status).map((group) => <SettingsGroup key={group.title} {...group} />);

/**
 * Réglages (documentation/idéé.md, section 12.2) : une rubrique par sujet, chacune sur sa page.
 * La liste s'affiche tout de suite ; l'état de chaque rubrique (« Par email, à 8 h ») arrive ensuite.
 */
export default function Page() {
  return (
    <div className="flex flex-col gap-6 py-2">
      <h1 className="font-heading text-3xl font-bold">Réglages</h1>
      <Suspense fallback={<List />}>
        <CurrentList />
      </Suspense>
      <form action={logoutAction}>
        <Button type="submit" variant="outline" size="lg" className="w-full">
          <LogOut aria-hidden />
          Se déconnecter
        </Button>
      </form>
    </div>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

async function CurrentList() {
  const session = await requireMember();
  const [profile, push, devices] = await Promise.all([
    getProfile(profileDeps(), session.userId),
    pushStateOf(session.sessionId),
    listDevices(authDeps(), session),
  ]);
  const name = [profile.displayName, profile.lastName].filter(Boolean).join(" ");
  const who = [name, profile.email ? maskEmail(profile.email) : null].filter(Boolean).join(" · ");
  const channels = effectiveChannels(profile, isWhatsAppEnabled());
  const tester = memberTester(profile);
  return (
    <>
      {tester ? <TesterCard current={tester === "current"} since={profile.testerSince} /> : null}
      <List
        status={{
          ...(who ? { profil: { hint: who } } : {}),
          rappels:
            channels.length > 0
              ? { hint: `${capital(channelsSentence(channels))}, à ${profile.reminderHour} h` }
              : { hint: "Vous ne recevez aucun rappel pour le moment", warn: true },
          ...(push ? { notifications: { hint: push.registered ? "Activées sur cet appareil" : "Pas encore activées sur cet appareil" } } : {}),
          securite: { hint: devices.length === 1 ? "1 appareil connecté" : `${devices.length} appareils connectés` },
        }}
      />
    </>
  );
}

/** Membre testeur (donné par l'équipe) : merci, ce que ça change, et où donner son avis. */
function TesterCard({ current, since }: { current: boolean; since: Date | null }) {
  const from = since ? ` depuis ${formatMonthYear(since)}` : "";
  return (
    <section aria-label={current ? "Membre testeur" : "Ancien membre testeur"} className="flex items-start gap-3 rounded-card bg-accent p-4 text-accent-foreground ring-1 ring-border">
      <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-control bg-card text-primary">
        <Sparkles className="size-6" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-heading text-lg leading-tight font-bold">{current ? `Membre testeur${from}` : `Ancien membre testeur${from}`}</p>
        <p className="text-sm">
          {current
            ? "Merci d'essayer Kpoda avant tout le monde. Vous voyez aussi les nouveaux fournisseurs en essai."
            : "Merci d'avoir aidé à construire Kpoda."}
        </p>
        {current ? (
          <Link href="/aide#contact" className="self-start text-sm font-semibold text-primary underline underline-offset-4">
            Un souci, une idée ? Écrivez-nous
          </Link>
        ) : null}
      </div>
    </section>
  );
}
