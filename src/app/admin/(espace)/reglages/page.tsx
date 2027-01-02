import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Chip } from "@/components/kpoda/admin/customer-bits";
import { formatAdminDateTime } from "@/components/kpoda/admin/format";
import { ReasonField } from "@/components/kpoda/admin/ops-bits";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { Input } from "@/components/ui/input";
import { getSettings, type SettingChange, type SettingKey } from "@/core/ops";
import { can } from "@/core/security";
import { isWhatsAppEnabled } from "@/lib/whatsapp-pause";
import { installCampaignAction, updateSettingAction } from "@/server/actions/admin-ops";
import { settingsDeps } from "@/server/ops/deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Réglages" };

type SwitchSetting = {
  key: "reminders.paused" | "sync.paused" | "signups.open";
  title: string;
  help: string;
  /** Valeur en fonctionnement normal. */
  normal: boolean;
  states: { normal: string; stopped: string };
  actions: { stop: string; resume: string };
};

const SWITCHES: readonly SwitchSetting[] = [
  {
    key: "reminders.paused",
    title: "Rappels",
    help: "En pause : aucun rappel ni invitation ne part, par email ou WhatsApp. À la reprise, ceux de plus de 3 jours ne sont pas envoyés.",
    normal: false,
    states: { normal: "Actifs", stopped: "En pause" },
    actions: { stop: "Mettre en pause", resume: "Reprendre les envois" },
  },
  {
    key: "sync.paused",
    title: "Vérifications automatiques",
    help: "En pause : le worker n'interroge plus aucun fournisseur. Un client peut toujours actualiser lui-même. Pour un seul fournisseur, passez par sa page.",
    normal: false,
    states: { normal: "Actives", stopped: "En pause" },
    actions: { stop: "Mettre en pause", resume: "Reprendre les vérifications" },
  },
  {
    key: "signups.open",
    title: "Inscriptions",
    help: "Fermées : aucun nouveau compte n'est créé, sur le site comme sur WhatsApp. Les clients existants se connectent normalement.",
    normal: true,
    states: { normal: "Ouvertes", stopped: "Fermées" },
    actions: { stop: "Fermer les inscriptions", resume: "Rouvrir les inscriptions" },
  },
];

/** Réglages système : chaque changement est journalisé, et suivi partout en 30 secondes. */
export default async function Page() {
  const { staff } = await requireStaff("settings.manage");
  const { values, changes } = await getSettings(settingsDeps(), { id: staff.id, role: staff.role });
  const campaign = values["install.campaign"];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Réglages</h1>
        <p className="text-base text-muted-foreground">Pris en compte par le site et le worker en 30 secondes, sans rien redéployer.</p>
      </header>

      {SWITCHES.map((item) => {
        const running = values[item.key] === item.normal;
        return (
          <Setting
            key={item.key}
            title={item.title}
            help={item.help}
            change={changes[item.key]}
            chip={<Chip tone={running ? "ok" : "late"}>{running ? item.states.normal : item.states.stopped}</Chip>}
          >
            <ActionForm action={updateSettingAction} hidden={{ key: item.key, value: String(running ? !item.normal : item.normal) }}>
              {running ? <ReasonField id={`motif-${item.key}`} /> : null}
              <SubmitButton size="sm" variant={running ? "destructive" : "default"} className="self-start" pendingLabel="Enregistrement…">
                {running ? item.actions.stop : item.actions.resume}
              </SubmitButton>
            </ActionForm>
          </Setting>
        );
      })}

      <Setting
        title="Message aux clients"
        help="Affiché en haut de l'espace client (panne d'un fournisseur, maintenance prévue…). Laissez vide pour ne rien afficher."
        change={changes["site.notice"]}
        chip={values["site.notice"] ? <Chip tone="soon">Affiché</Chip> : null}
      >
        <ValueForm settingKey="site.notice" value={values["site.notice"]} label="Texte" maxLength={200} />
      </Setting>

      {can(staff.role, "announcements.send") ? (
        <Setting
          title="Inviter à installer l'application"
          help="Chaque client qui n'a pas encore installé Kpoda sur son appareil voit une fenêtre à sa prochaine ouverture : le bouton « Installer » (Android, ordinateur) ou les étapes en images (iPhone). Une seule fois par appareil ; il peut passer et continuer. Relancer plus tard la repropose à ceux qui ne l'ont toujours pas installée."
          change={changes["install.campaign"]}
          chip={campaign > 0 ? <Chip tone="ok">Lancée le {formatAdminDateTime(new Date(campaign))}</Chip> : <Chip tone="neutral">Pas lancée</Chip>}
        >
          <div className="flex flex-wrap gap-2">
            <ActionForm action={installCampaignAction} hidden={{ launch: "true" }}>
              <SubmitButton size="sm" className="self-start" pendingLabel="Lancement…">
                {campaign > 0 ? "Relancer l'invitation" : "Lancer l'invitation"}
              </SubmitButton>
            </ActionForm>
            {campaign > 0 ? (
              <ActionForm action={installCampaignAction} hidden={{ launch: "false" }}>
                <SubmitButton size="sm" variant="outline" className="self-start" pendingLabel="Arrêt…">
                  Arrêter
                </SubmitButton>
              </ActionForm>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            Qui l&apos;a installée : <Link href="/admin/visites" className="font-semibold text-primary underline-offset-4 hover:underline">Visites → Application installée</Link>.
          </p>
        </Setting>
      ) : null}

      <Setting
        title="Disjoncteur des messages « réglée »"
        help="Si trop de comptes d'un fournisseur passent d'un coup à « rien à payer », les messages « réglée » sont retenus et l'équipe est prévenue."
        change={changes["breaker.threshold"] ?? changes["breaker.min_accounts"]}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <ValueForm settingKey="breaker.threshold" value={values["breaker.threshold"]} label="Part des comptes (%)" min={10} max={90} />
          <ValueForm settingKey="breaker.min_accounts" value={values["breaker.min_accounts"]} label="À partir de (comptes vérifiés)" min={3} max={1000} />
        </div>
      </Setting>

      <Setting
        title="Prix d'un modèle WhatsApp"
        help="En FCFA, selon le tarif « Utilitaire » de Meta pour le Bénin. Sert seulement à estimer le coût ; 0 : pas d'estimation."
        change={changes["whatsapp.template_price"]}
      >
        <ValueForm settingKey="whatsapp.template_price" value={values["whatsapp.template_price"]} label="Prix (FCFA)" min={0} max={1000} />
      </Setting>

      <Setting
        title="WhatsApp"
        help="Se règle dans les variables du serveur (WHATSAPP_ENABLED), puis redéploiement. Désactivé : les rappels partent par email."
        chip={isWhatsAppEnabled() ? <Chip tone="ok">Activé</Chip> : <Chip tone="neutral">Désactivé</Chip>}
      />
    </div>
  );
}

function Setting({ title, help, chip, change, children }: { title: string; help: string; chip?: ReactNode; change?: SettingChange; children?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-card p-4">
      <h2 className="flex flex-wrap items-center gap-2 font-heading text-lg font-bold">
        {title}
        {chip}
      </h2>
      <p className="text-[0.9375rem] text-muted-foreground">{help}</p>
      {children}
      {change ? (
        <p className="text-sm text-muted-foreground">
          Modifié le {formatAdminDateTime(change.updatedAt)}
          {change.staffName ? ` par ${change.staffName}` : ""}.
        </p>
      ) : null}
    </section>
  );
}

function ValueForm({
  settingKey,
  value,
  label,
  ...limits
}: {
  settingKey: SettingKey;
  value: string | number;
  label: string;
  min?: number;
  max?: number;
  maxLength?: number;
}) {
  const id = `reglage-${settingKey}`;
  const numeric = typeof value === "number";
  return (
    <ActionForm action={updateSettingAction} hidden={{ key: settingKey }}>
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
        <Input id={id} name="value" type={numeric ? "number" : "text"} required={numeric} defaultValue={value} autoComplete="off" className="h-10" {...limits} />
      </div>
      <SubmitButton size="sm" variant="secondary" className="self-start" pendingLabel="Enregistrement…">
        Enregistrer
      </SubmitButton>
    </ActionForm>
  );
}
