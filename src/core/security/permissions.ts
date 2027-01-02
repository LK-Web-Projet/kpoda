/**
 * Rôles de l'équipe et permissions du back-office (documentation/back-office.md, section 2).
 * Moindre privilège : chaque rôle ne reçoit que ce dont il a besoin. Matrice testée
 * automatiquement (tests/core/staff.test.ts) : toute permission ajoutée doit y être pensée.
 *
 * Une permission dit QUI peut faire QUOI ; chaque cas d'usage la vérifie lui-même
 * (l'interface ne fait que masquer ce qui n'est pas permis).
 */

export const STAFF_ROLES = ["SUPER_ADMIN", "ADMIN", "SUPPORT", "ANALYST", "FINANCE"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  SUPER_ADMIN: "Super-administrateur",
  ADMIN: "Administrateur",
  SUPPORT: "Service client",
  ANALYST: "Analyste",
  FINANCE: "Finance",
};

export const STAFF_ROLE_DESCRIPTIONS: Record<StaffRole, string> = {
  SUPER_ADMIN: "Tout, y compris l'équipe et les exports de données.",
  ADMIN: "Exploitation : fournisseurs, files, notifications, réglages, utilisateurs.",
  SUPPORT: "Boîte de réception et fiche client (numéro masqué par défaut).",
  ANALYST: "Tableaux de bord pseudonymisés, jamais de donnée nominative.",
  FINANCE: "Facturation (à venir).",
};

const ALL: readonly StaffRole[] = STAFF_ROLES;
const OPS: readonly StaffRole[] = ["SUPER_ADMIN", "ADMIN"];
const OPS_AND_SUPPORT: readonly StaffRole[] = ["SUPER_ADMIN", "ADMIN", "SUPPORT"];

export const PERMISSIONS = {
  /** Vue d'ensemble (chiffres agrégés, aucune donnée nominative). */
  "dashboard.view": ALL,
  /** Rechercher une personne, ouvrir sa fiche (numéro masqué). */
  "users.read": OPS_AND_SUPPORT,
  /** Parcourir la liste complète des clients (masquée, page par page) : un fichier client, donc réservé. */
  "users.list": ["SUPER_ADMIN"],
  /** Afficher un numéro ou une adresse en entier : motif obligatoire, tracé. */
  "users.reveal": OPS_AND_SUPPORT,
  /** Dépannage : forcer une vérification, déconnecter les sessions, débloquer. */
  "users.assist": OPS_AND_SUPPORT,
  /** Suspendre ou réactiver un compte. */
  "users.suspend": OPS,
  /** Passer un client en membre testeur (il voit les fournisseurs en essai), ou le repasser en client. */
  "users.tester": OPS,
  /** Traiter les demandes d'export et de suppression. */
  "data.requests": OPS,
  /** Exports de données en masse, jeux de données. */
  "data.bulk_export": ["SUPER_ADMIN"],
  /** Boîte de réception du support. */
  "support.inbox": OPS_AND_SUPPORT,
  /** Réponses types : créer, modifier. */
  "support.canned": OPS,
  /** Fournisseurs : santé, journal des synchronisations (lecture). */
  "providers.read": OPS_AND_SUPPORT,
  /** Fournisseurs : statut, réglages, réarmer un disjoncteur. */
  "providers.manage": OPS,
  "notifications.read": OPS,
  /** Annonces à un segment (coûte, touche beaucoup de monde). */
  "announcements.send": ["SUPER_ADMIN"],
  /** Files et tâches planifiées : relancer, annuler. */
  "jobs.manage": OPS,
  /** Réglages système, fonctions activées progressivement. */
  "settings.manage": OPS,
  /** Tableaux de bord analytics (pseudonymisés). */
  "analytics.read": ["SUPER_ADMIN", "ADMIN", "ANALYST"],
  /** Journal d'audit. */
  "audit.read": OPS,
  /** Identités bloquées, alertes de sécurité. */
  "security.manage": OPS,
  /** Équipe : comptes, rôles, double authentification. */
  "team.manage": ["SUPER_ADMIN"],
} as const satisfies Record<string, readonly StaffRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: StaffRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly StaffRole[]).includes(role);
}

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}
