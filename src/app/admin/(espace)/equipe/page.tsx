import type { Metadata } from "next";
import type { ReactNode } from "react";
import { adminSelect, formatAdminDateTime } from "@/components/kpoda/admin/format";
import { ActionForm, SubmitButton } from "@/components/kpoda/forms";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { STAFF_ROLE_DESCRIPTIONS, STAFF_ROLE_LABELS, STAFF_ROLES } from "@/core/security";
import { listStaff, type StaffView } from "@/core/staff";
import { cn } from "@/lib/utils";
import { createStaffAction, resetStaffMfaAction, setStaffActiveAction, updateStaffRoleAction } from "@/server/actions/staff";
import { staffDeps } from "@/server/staff/deps";
import { requireStaff } from "@/server/staff/session";

export const metadata: Metadata = { title: "Back-office · Équipe" };

/**
 * Équipe (SUPER_ADMIN) : membres, rôles, accès, double authentification.
 * Les actions sensibles demandent un motif, conservé dans le journal d'audit.
 */
export default async function Page() {
  const { staff: me } = await requireStaff("team.manage");
  const members = await listStaff(staffDeps(), me);
  const activeCount = members.filter((m) => m.active).length;
  const plural = activeCount > 1 ? "s" : "";

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-extrabold">Équipe</h1>
        <p className="text-base text-muted-foreground">
          {activeCount} membre{plural} actif{plural}. Chaque connexion demande un code par email puis
          l&apos;application d&apos;authentification.
        </p>
      </header>

      <ul className="flex flex-col gap-3">
        {members.map((member) => (
          <li key={member.id}>
            <MemberCard member={member} isMe={member.id === me.id} />
          </li>
        ))}
      </ul>

      <section aria-labelledby="ajout-titre" className="flex flex-col gap-4 rounded-card border border-border bg-card p-5">
        <h2 id="ajout-titre" className="font-heading text-xl font-bold">
          Ajouter un membre
        </h2>
        <ActionForm action={createStaffAction} className="gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nouveau-nom">Prénom</Label>
              <Input id="nouveau-nom" name="name" required minLength={2} maxLength={60} autoComplete="off" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nouveau-email">Adresse professionnelle</Label>
              <Input id="nouveau-email" name="workEmail" type="email" required autoComplete="off" />
            </div>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold">Rôle</legend>
            {STAFF_ROLES.map((role) => (
              <label key={role} className="flex items-start gap-3 rounded-control border border-border p-3 has-checked:border-primary has-checked:bg-accent/40">
                <input type="radio" name="role" value={role} required defaultChecked={role === "SUPPORT"} className="mt-1 size-4 accent-primary" />
                <span className="flex flex-col">
                  <span className="font-semibold">{STAFF_ROLE_LABELS[role]}</span>
                  <span className="text-sm text-muted-foreground">{STAFF_ROLE_DESCRIPTIONS[role]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <SubmitButton pendingLabel="Ajout…" className="self-start">
            Ajouter
          </SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}

function MemberCard({ member, isMe }: { member: StaffView; isMe: boolean }) {
  return (
    <article className={cn("flex flex-col gap-3 rounded-card border border-border bg-card p-4", !member.active && "opacity-75")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col">
          <p className="font-heading text-lg font-bold">
            {member.name}
            {isMe ? <span className="ml-2 text-sm font-medium text-muted-foreground">(vous)</span> : null}
          </p>
          <p className="text-sm break-all text-muted-foreground">{member.workEmail}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Chip tone="neutral">{STAFF_ROLE_LABELS[member.role]}</Chip>
          {member.active ? <Chip tone="ok">Actif</Chip> : <Chip tone="late">Désactivé</Chip>}
          {member.mfaEnabled ? <Chip tone="ok">Double authentification</Chip> : <Chip tone="soon">2FA à activer</Chip>}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        {member.lastLoginAt ? `Dernière connexion : ${formatAdminDateTime(member.lastLoginAt)}` : "Jamais connecté"} · Ajouté le{" "}
        {formatAdminDateTime(member.createdAt)}
      </p>

      {isMe ? null : (
        <details className="group rounded-control border border-border">
          <summary className="flex min-h-10 cursor-pointer items-center px-3 text-[0.9375rem] font-semibold text-primary">
            Gérer {member.name}
          </summary>
          <div className="flex flex-col gap-5 border-t border-border p-3">
            <ActionForm action={updateStaffRoleAction} hidden={{ staffId: member.id }}>
              <Label htmlFor={`role-${member.id}`}>Rôle</Label>
              <div className="flex flex-wrap gap-2">
                <select id={`role-${member.id}`} name="role" defaultValue={member.role} className={cn(adminSelect, "w-auto min-w-52")}>
                  {STAFF_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {STAFF_ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
                <SubmitButton size="sm" variant="secondary" pendingLabel="Enregistrement…">
                  Changer le rôle
                </SubmitButton>
              </div>
            </ActionForm>

            <ActionForm action={setStaffActiveAction} hidden={{ staffId: member.id, active: member.active ? "0" : "1" }}>
              <Label htmlFor={`motif-acces-${member.id}`}>
                {member.active ? "Retirer l'accès (ferme ses sessions)" : "Rétablir l'accès"}
              </Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id={`motif-acces-${member.id}`}
                  name="reason"
                  required
                  minLength={5}
                  maxLength={500}
                  placeholder="Motif (conservé dans le journal)"
                  className="h-10 max-w-md flex-1"
                />
                <SubmitButton size="sm" variant={member.active ? "destructive" : "secondary"} pendingLabel="Enregistrement…">
                  {member.active ? "Retirer l'accès" : "Rétablir"}
                </SubmitButton>
              </div>
            </ActionForm>

            {member.mfaEnabled ? (
              <ActionForm action={resetStaffMfaAction} hidden={{ staffId: member.id }}>
                <Label htmlFor={`motif-2fa-${member.id}`}>Réinitialiser la double authentification (téléphone perdu ou changé)</Label>
                <div className="flex flex-wrap gap-2">
                  <Input
                    id={`motif-2fa-${member.id}`}
                    name="reason"
                    required
                    minLength={5}
                    maxLength={500}
                    placeholder="Motif (conservé dans le journal)"
                    className="h-10 max-w-md flex-1"
                  />
                  <SubmitButton size="sm" variant="destructive" pendingLabel="Réinitialisation…">
                    Réinitialiser
                  </SubmitButton>
                </div>
              </ActionForm>
            ) : null}
          </div>
        </details>
      )}
    </article>
  );
}

const CHIP_TONES = {
  neutral: "bg-muted text-foreground",
  ok: "bg-ok-bg text-ok",
  soon: "bg-soon-bg text-soon",
  late: "bg-late-bg text-late",
} as const;

function Chip({ tone, children }: { tone: keyof typeof CHIP_TONES; children: ReactNode }) {
  return <span className={cn("rounded-full px-2.5 py-0.5 text-sm font-semibold", CHIP_TONES[tone])}>{children}</span>;
}
