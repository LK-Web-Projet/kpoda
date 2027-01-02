/**
 * Journal d'audit (documentation/securite.md, section 5.3 ; back-office.md).
 * Ajout seul : la base refuse toute modification ou suppression (déclencheur SQL).
 *
 * Chaque action est déclarée ici, avec la règle qui s'y applique :
 * les actions sensibles de l'équipe exigent un motif écrit.
 */
import { z } from "zod";
import { ValidationError } from "../errors";

export const AUDIT_ACTIONS = {
  // Équipe
  "user.search": { actor: "staff", reasonRequired: false },
  "user.view": { actor: "staff", reasonRequired: false },
  "user.reveal_phone": { actor: "staff", reasonRequired: true },
  "user.reveal_email": { actor: "staff", reasonRequired: true },
  "user.reveal_reference": { actor: "staff", reasonRequired: true },
  "user.sync_forced": { actor: "staff", reasonRequired: false },
  "user.sessions_revoked": { actor: "staff", reasonRequired: true },
  "user.unblock": { actor: "staff", reasonRequired: true },
  "user.reactivate": { actor: "staff", reasonRequired: true },
  "user.impersonate": { actor: "staff", reasonRequired: true },
  "user.update": { actor: "staff", reasonRequired: true },
  "user.suspend": { actor: "staff", reasonRequired: true },
  "user.tester_add": { actor: "staff", reasonRequired: false },
  "user.tester_remove": { actor: "staff", reasonRequired: false },
  // Demandes de droits traitées par l'équipe : la cible est le client.
  "data.request_open": { actor: "staff", reasonRequired: true },
  "data.request_close": { actor: "staff", reasonRequired: true },
  "data.export": { actor: "staff", reasonRequired: true },
  "data.delete": { actor: "staff", reasonRequired: true },
  // Service client : la cible est la demande ; jamais de contenu dans le journal.
  "ticket.view": { actor: "staff", reasonRequired: false },
  "ticket.reply": { actor: "staff", reasonRequired: false },
  "ticket.update": { actor: "staff", reasonRequired: false },
  "ticket.note": { actor: "staff", reasonRequired: false },
  "support.canned_update": { actor: "staff", reasonRequired: false },
  // Exploitation : fournisseurs, tâches, rappels, réglages.
  "provider.update": { actor: "staff", reasonRequired: false },
  "provider.breaker_reset": { actor: "staff", reasonRequired: true },
  "provider.test": { actor: "staff", reasonRequired: true },
  "job.run": { actor: "staff", reasonRequired: false },
  "job.retry": { actor: "staff", reasonRequired: false },
  "job.cancel": { actor: "staff", reasonRequired: false },
  "notification.resend": { actor: "staff", reasonRequired: false },
  "setting.update": { actor: "staff", reasonRequired: false },
  "staff.login": { actor: "staff", reasonRequired: false },
  "staff.logout": { actor: "staff", reasonRequired: false },
  "staff.mfa_enrolled": { actor: "staff", reasonRequired: false },
  // Gestion de l'équipe (SUPER_ADMIN) : la cible est un membre de l'équipe.
  "staff.create": { actor: "staff", reasonRequired: false },
  "staff.update": { actor: "staff", reasonRequired: false },
  "staff.deactivate": { actor: "staff", reasonRequired: true },
  "staff.reactivate": { actor: "staff", reasonRequired: true },
  "staff.mfa_reset": { actor: "staff", reasonRequired: true },
  // Utilisateurs
  "auth.login": { actor: "user", reasonRequired: false },
  "auth.logout": { actor: "user", reasonRequired: false },
  "auth.session_revoked": { actor: "user", reasonRequired: false },
  "auth.site_link_used": { actor: "user", reasonRequired: false },
  "phone.change": { actor: "user", reasonRequired: false },
  "email.change": { actor: "user", reasonRequired: false },
  "contact.add": { actor: "user", reasonRequired: false },
  "contact.services": { actor: "user", reasonRequired: false },
  "contact.access": { actor: "user", reasonRequired: false },
  "contact.remove": { actor: "user", reasonRequired: false },
  // Partage de services : la personne est le proche qui répond ; la cible est le partage.
  "share.accept": { actor: "user", reasonRequired: false },
  "share.decline": { actor: "user", reasonRequired: false },
  "share.leave": { actor: "user", reasonRequired: false },
  "account.delete": { actor: "user", reasonRequired: false },
  "consent.update": { actor: "user", reasonRequired: false },
  "data.export_self": { actor: "user", reasonRequired: false },
  // Système (sécurité)
  "security.rate_limited": { actor: "system", reasonRequired: false },
  "security.blocked": { actor: "system", reasonRequired: false },
  "security.webhook_signature_invalid": { actor: "system", reasonRequired: false },
  "security.otp_failed": { actor: "system", reasonRequired: false },
  "security.login_refused": { actor: "system", reasonRequired: false },
  "security.alert": { actor: "system", reasonRequired: false },
  // Console du serveur (pnpm kpoda) : premier super administrateur, secours de double authentification.
  "staff.console": { actor: "system", reasonRequired: false },
} as const satisfies Record<string, { actor: "staff" | "user" | "system"; reasonRequired: boolean }>;

export type AuditAction = keyof typeof AUDIT_ACTIONS;

export type AuditEntry = {
  readonly action: AuditAction;
  readonly actorType: "staff" | "user" | "system";
  readonly actorId?: string | null;
  readonly targetType?: string | null;
  readonly targetId?: string | null;
  readonly reason?: string | null;
  /** Empreinte de l'IP (jamais l'IP en clair). */
  readonly ipHash?: string | null;
  /** Détails non personnels uniquement (pas de numéro, pas de référence complète). */
  readonly metadata?: Record<string, unknown> | null;
};

export interface AuditStore {
  append(entry: AuditEntry): Promise<void>;
}

const entrySchema = z.object({
  action: z.enum(Object.keys(AUDIT_ACTIONS) as [AuditAction, ...AuditAction[]]),
  actorType: z.enum(["staff", "user", "system"]),
  actorId: z.string().min(1).max(64).nullish(),
  targetType: z.string().min(1).max(64).nullish(),
  targetId: z.string().min(1).max(64).nullish(),
  reason: z.string().trim().max(500).nullish(),
  ipHash: z.string().max(128).nullish(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
});

/** Valide puis enregistre une entrée. Lève ValidationError si la règle de l'action n'est pas respectée. */
export async function recordAudit(store: AuditStore, entry: AuditEntry): Promise<void> {
  const parsed = entrySchema.safeParse(entry);
  if (!parsed.success) throw new ValidationError("Entrée d'audit invalide.", parsed.error.issues[0]?.path.join("."));

  const rule = AUDIT_ACTIONS[entry.action];
  if (entry.actorType !== rule.actor) {
    throw new ValidationError(`L'action « ${entry.action} » est réservée à : ${rule.actor}.`, "actorType");
  }
  if (rule.actor !== "system" && !entry.actorId) {
    throw new ValidationError("Auteur de l'action manquant.", "actorId");
  }
  if (rule.reasonRequired && (entry.reason?.trim().length ?? 0) < 5) {
    throw new ValidationError(`Un motif est obligatoire pour « ${entry.action} ».`, "reason");
  }
  await store.append(parsed.data as AuditEntry);
}
