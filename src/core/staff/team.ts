/**
 * Gestion de l'équipe (permission team.manage, SUPER_ADMIN) et journal d'audit (audit.read).
 * documentation/back-office.md : tout est journalisé ; les actions sensibles exigent un motif.
 *
 * Garde-fous :
 * - on ne change ni son propre rôle, ni son propre accès (un autre super administrateur s'en charge) ;
 * - il reste toujours au moins un super administrateur actif ;
 * - désactiver un membre ou réinitialiser sa double authentification ferme ses sessions.
 */
import { z } from "zod";
import { normalizeEmail } from "../auth/identity";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { type AuditAction, AUDIT_ACTIONS, can, isStaffRole, type Permission, recordAudit, type StaffRole } from "../security";
import { type AuditFilter, type AuditRow, DuplicateStaffError, type StaffDeps, type StaffRecord, type StaffRequestContext } from "./types";

/** Le membre connecté qui agit (issu de la session). */
export type StaffActor = Pick<StaffRecord, "id" | "role">;

export function assertCan(actor: StaffActor, permission: Permission): void {
  if (!can(actor.role, permission)) throw new ForbiddenError(`${actor.role} sans ${permission}`);
}

/** Ce que l'écran de l'équipe affiche : jamais la clé de double authentification. */
export type StaffView = {
  readonly id: string;
  readonly workEmail: string;
  readonly name: string;
  readonly role: StaffRole;
  readonly active: boolean;
  readonly mfaEnabled: boolean;
  readonly lastLoginAt: Date | null;
  readonly createdAt: Date;
};

export function toStaffView(staff: StaffRecord): StaffView {
  return {
    id: staff.id,
    workEmail: staff.workEmail,
    name: staff.name,
    role: staff.role,
    active: staff.active,
    mfaEnabled: staff.mfaSecret !== null,
    lastLoginAt: staff.lastLoginAt,
    createdAt: staff.createdAt,
  };
}

export async function listStaff(deps: Pick<StaffDeps, "staff">, actor: StaffActor): Promise<StaffView[]> {
  assertCan(actor, "team.manage");
  const all = await deps.staff.list();
  return all
    .map(toStaffView)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "fr"));
}

const nameSchema = z.string().trim().min(2, "Le prénom est trop court.").max(60, "Le prénom est trop long.");
const reasonSchema = z
  .string()
  .trim()
  .min(5, "Expliquez en quelques mots pourquoi (au moins 5 caractères).")
  .max(500, "Le motif est trop long.");

function parse<T>(schema: z.ZodType<T>, value: unknown, field: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ValidationError(result.error.issues[0]?.message ?? "Valeur invalide.", field);
  return result.data;
}

function parseRole(value: string): StaffRole {
  if (!isStaffRole(value)) throw new ValidationError("Rôle inconnu.", "role");
  return value;
}

export type NewStaffInput = { readonly workEmail: string; readonly name: string; readonly role: string };

function parseNewStaff(input: NewStaffInput): { workEmail: string; name: string; role: StaffRole } {
  const workEmail = normalizeEmail(input.workEmail);
  if (!workEmail) throw new ValidationError("Cette adresse email ne semble pas valide.", "workEmail");
  return { workEmail, name: parse(nameSchema, input.name, "name"), role: parseRole(input.role) };
}

async function insertStaff(deps: Pick<StaffDeps, "staff" | "now">, data: { workEmail: string; name: string; role: StaffRole }) {
  try {
    return await deps.staff.create(data, deps.now?.() ?? new Date());
  } catch (error) {
    if (error instanceof DuplicateStaffError) {
      throw new ConflictError("Cette adresse appartient déjà à un membre de l'équipe.", "staff en double");
    }
    throw error;
  }
}

export async function createStaff(
  deps: Pick<StaffDeps, "staff" | "audit" | "now">,
  actor: StaffActor,
  input: NewStaffInput,
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<StaffView> {
  assertCan(actor, "team.manage");
  const created = await insertStaff(deps, parseNewStaff(input));
  await recordAudit(deps.audit, {
    action: "staff.create",
    actorType: "staff",
    actorId: actor.id,
    targetType: "staff",
    targetId: created.id,
    ipHash: context.ipHash,
    metadata: { role: created.role },
  });
  return toStaffView(created);
}

async function findTarget(deps: Pick<StaffDeps, "staff">, staffId: string): Promise<StaffRecord> {
  const target = await deps.staff.find(staffId);
  if (!target) throw new NotFoundError(`staff ${staffId}`);
  return target;
}

/** Vrai si retirer `target` de la liste des super administrateurs actifs n'en laisserait aucun. */
async function isLastSuperAdmin(deps: Pick<StaffDeps, "staff">, target: StaffRecord): Promise<boolean> {
  return target.active && target.role === "SUPER_ADMIN" && (await deps.staff.countActiveSuperAdmins()) <= 1;
}

const LAST_SUPER_ADMIN = "Il doit toujours rester au moins un super administrateur actif.";

export async function updateStaff(
  deps: Pick<StaffDeps, "staff" | "audit">,
  actor: StaffActor,
  input: { staffId: string; name?: string; role?: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<StaffView> {
  assertCan(actor, "team.manage");
  const target = await findTarget(deps, input.staffId);
  const name = input.name === undefined ? undefined : parse(nameSchema, input.name, "name");
  const role = input.role === undefined ? undefined : parseRole(input.role);

  const roleChanges = role !== undefined && role !== target.role;
  if (roleChanges && target.id === actor.id) {
    throw new ForbiddenError("changement de son propre rôle");
  }
  if (roleChanges && role !== "SUPER_ADMIN" && (await isLastSuperAdmin(deps, target))) {
    throw new ConflictError(LAST_SUPER_ADMIN, "dernier super administrateur");
  }
  const nameChanges = name !== undefined && name !== target.name;
  if (!roleChanges && !nameChanges) return toStaffView(target);

  await deps.staff.update(target.id, { ...(nameChanges ? { name } : {}), ...(roleChanges ? { role } : {}) });
  await recordAudit(deps.audit, {
    action: "staff.update",
    actorType: "staff",
    actorId: actor.id,
    targetType: "staff",
    targetId: target.id,
    ipHash: context.ipHash,
    metadata: { ...(roleChanges ? { from: target.role, to: role } : {}), ...(nameChanges ? { name: true } : {}) },
  });
  return toStaffView({ ...target, ...(nameChanges ? { name } : {}), ...(roleChanges ? { role } : {}) } as StaffRecord);
}

export async function setStaffActive(
  deps: Pick<StaffDeps, "staff" | "audit">,
  actor: StaffActor,
  input: { staffId: string; active: boolean; reason: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<{ closedSessions: number }> {
  assertCan(actor, "team.manage");
  const reason = parse(reasonSchema, input.reason, "reason");
  if (input.staffId === actor.id) throw new ForbiddenError("modification de son propre accès");
  const target = await findTarget(deps, input.staffId);
  if (target.active === input.active) return { closedSessions: 0 };
  if (!input.active && (await isLastSuperAdmin(deps, target))) {
    throw new ConflictError(LAST_SUPER_ADMIN, "dernier super administrateur");
  }

  await deps.staff.update(target.id, { active: input.active });
  const closedSessions = input.active ? 0 : await deps.staff.deleteSessionsOf(target.id);
  await recordAudit(deps.audit, {
    action: input.active ? "staff.reactivate" : "staff.deactivate",
    actorType: "staff",
    actorId: actor.id,
    targetType: "staff",
    targetId: target.id,
    reason,
    ipHash: context.ipHash,
    metadata: input.active ? null : { closedSessions },
  });
  return { closedSessions };
}

/**
 * Téléphone perdu ou changé : la clé est oubliée, les sessions fermées ; le membre enregistrera
 * une nouvelle clé à sa prochaine connexion (après le code reçu par email).
 */
export async function resetStaffMfa(
  deps: Pick<StaffDeps, "staff" | "audit">,
  actor: StaffActor,
  input: { staffId: string; reason: string },
  context: Pick<StaffRequestContext, "ipHash">,
): Promise<{ closedSessions: number }> {
  assertCan(actor, "team.manage");
  const reason = parse(reasonSchema, input.reason, "reason");
  if (input.staffId === actor.id) throw new ForbiddenError("réinitialisation de sa propre double authentification");
  const target = await findTarget(deps, input.staffId);

  await deps.staff.update(target.id, { mfaSecret: null });
  await deps.staff.resetMfaStep(target.id);
  const closedSessions = await deps.staff.deleteSessionsOf(target.id);
  await recordAudit(deps.audit, {
    action: "staff.mfa_reset",
    actorType: "staff",
    actorId: actor.id,
    targetType: "staff",
    targetId: target.id,
    reason,
    ipHash: context.ipHash,
    metadata: { closedSessions },
  });
  return { closedSessions };
}

// ─── Console du serveur (pnpm kpoda) : hors back-office, accès au serveur requis ───

/** Premier super administrateur (ou tout membre) créé depuis la console. */
export async function createStaffFromConsole(
  deps: Pick<StaffDeps, "staff" | "audit" | "now">,
  input: NewStaffInput,
): Promise<StaffView> {
  const created = await insertStaff(deps, parseNewStaff(input));
  await recordAudit(deps.audit, {
    action: "staff.console",
    actorType: "system",
    targetType: "staff",
    targetId: created.id,
    metadata: { op: "create", role: created.role },
  });
  return toStaffView(created);
}

/** Secours : le seul super administrateur a perdu son téléphone. */
export async function resetStaffMfaFromConsole(
  deps: Pick<StaffDeps, "staff" | "audit">,
  workEmail: string,
): Promise<StaffView> {
  const email = normalizeEmail(workEmail);
  const target = email ? await deps.staff.findByEmail(email) : null;
  if (!target) throw new NotFoundError("membre de l'équipe");
  await deps.staff.update(target.id, { mfaSecret: null });
  await deps.staff.resetMfaStep(target.id);
  const closedSessions = await deps.staff.deleteSessionsOf(target.id);
  await recordAudit(deps.audit, {
    action: "staff.console",
    actorType: "system",
    targetType: "staff",
    targetId: target.id,
    metadata: { op: "mfa_reset", closedSessions },
  });
  return toStaffView({ ...target, mfaSecret: null });
}

// ─── Journal d'audit ───

export const AUDIT_PAGE_SIZE = 50;

export type AuditQuery = {
  readonly action?: string | null;
  readonly actorType?: string | null;
  readonly actorId?: string | null;
  readonly targetId?: string | null;
  readonly before?: Date | null;
};

export type AuditPage = {
  readonly rows: AuditRow[];
  readonly nextBefore: Date | null;
  /** Prénom des membres de l'équipe cités (auteurs ou cibles), pour un journal lisible. */
  readonly staffNames: Readonly<Record<string, string>>;
};

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Lecture du journal, du plus récent au plus ancien, page par page. */
export async function listAudit(deps: Pick<StaffDeps, "staff">, actor: StaffActor, query: AuditQuery): Promise<AuditPage> {
  assertCan(actor, "audit.read");
  const action = query.action && query.action in AUDIT_ACTIONS ? (query.action as AuditAction) : null;
  const actorType =
    query.actorType === "staff" || query.actorType === "user" || query.actorType === "system" ? query.actorType : null;
  const cleanId = (value: string | null | undefined) => (value && ID_PATTERN.test(value.trim()) ? value.trim() : null);
  const filter: AuditFilter = {
    action,
    actorType,
    actorId: cleanId(query.actorId),
    targetId: cleanId(query.targetId),
    before: query.before && !Number.isNaN(query.before.getTime()) ? query.before : null,
    limit: AUDIT_PAGE_SIZE + 1,
  };
  const rows = await deps.staff.listAudit(filter);
  const page = rows.slice(0, AUDIT_PAGE_SIZE);
  const staffNames: Record<string, string> = {};
  if (page.some((row) => row.actorType === "staff" || row.targetType === "staff")) {
    for (const member of await deps.staff.list()) staffNames[member.id] = member.name;
  }
  return { rows: page, nextBefore: rows.length > AUDIT_PAGE_SIZE ? (page.at(-1)?.createdAt ?? null) : null, staffNames };
}

/** Libellés lisibles des actions du journal. */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  "user.search": "Recherche de client",
  "user.view": "Fiche client consultée",
  "user.reveal_phone": "Numéro client affiché",
  "user.reveal_email": "Adresse client affichée",
  "user.reveal_reference": "Référence de service affichée",
  "user.sync_forced": "Vérification forcée",
  "user.sessions_revoked": "Client déconnecté partout",
  "user.unblock": "Client débloqué",
  "user.reactivate": "Compte client réactivé",
  "user.impersonate": "Assistance sur un compte",
  "user.update": "Compte client modifié",
  "user.suspend": "Compte client suspendu",
  "user.tester_add": "Client passé en membre testeur",
  "user.tester_remove": "Membre testeur repassé en client",
  "data.request_open": "Demande de droits enregistrée",
  "data.request_close": "Demande de droits terminée",
  "data.export": "Données envoyées à un client",
  "data.delete": "Compte supprimé à la demande du client",
  "ticket.view": "Demande d'aide consultée",
  "ticket.reply": "Réponse à un client",
  "ticket.update": "Demande d'aide modifiée",
  "ticket.note": "Note interne ajoutée",
  "support.canned_update": "Réponses types modifiées",
  "provider.update": "Fournisseur modifié",
  "provider.breaker_reset": "Disjoncteur réarmé",
  "provider.test": "Référence essayée",
  "job.run": "Tâche lancée",
  "job.retry": "Tâche relancée",
  "job.cancel": "Tâche annulée",
  "notification.resend": "Rappel renvoyé",
  "setting.update": "Réglage modifié",
  "staff.login": "Connexion de l'équipe",
  "staff.logout": "Déconnexion de l'équipe",
  "staff.mfa_enrolled": "Double authentification activée",
  "staff.create": "Membre ajouté",
  "staff.update": "Membre modifié",
  "staff.deactivate": "Membre désactivé",
  "staff.reactivate": "Membre réactivé",
  "staff.mfa_reset": "Double authentification réinitialisée",
  "staff.console": "Action depuis la console",
  "auth.login": "Connexion client",
  "auth.logout": "Déconnexion client",
  "auth.session_revoked": "Appareil déconnecté",
  "auth.site_link_used": "Lien « Ouvrir le site » utilisé",
  "phone.change": "Numéro changé",
  "email.change": "Adresse email changée",
  "contact.add": "Destinataire ajouté",
  "contact.services": "Services d'un destinataire modifiés",
  "contact.access": "Accès d'un destinataire dans l'app modifié",
  "contact.remove": "Destinataire retiré",
  "share.accept": "Partage accepté",
  "share.decline": "Partage refusé",
  "share.leave": "Partage quitté",
  "account.delete": "Compte supprimé",
  "consent.update": "Consentement modifié",
  "data.export_self": "Export de ses données",
  "security.rate_limited": "Limite de débit atteinte",
  "security.blocked": "Blocage temporaire",
  "security.webhook_signature_invalid": "Signature de webhook invalide",
  "security.otp_failed": "Code faux",
  "security.login_refused": "Connexion refusée",
  "security.alert": "Alerte de sécurité",
};
