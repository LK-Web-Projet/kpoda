/**
 * Équipe du back-office : contrats du noyau (documentation/back-office.md ; securite.md, 4.2).
 * Comptes séparés des comptes clients (StaffUser), tout est injecté comme pour les clients.
 */
import type { AuthCrypto, AuthStore } from "../auth/types";
import type { AuditAction, AuditStore, BlocklistStore, BlocklistWriter, RateLimitStore, StaffRole } from "../security";

export type StaffRecord = {
  readonly id: string;
  /** Adresse professionnelle, en minuscules. */
  readonly workEmail: string;
  readonly name: string;
  readonly role: StaffRole;
  /** Secret TOTP en clair une fois lu (chiffré en base) ; null tant que la double authentification n'est pas activée. */
  readonly mfaSecret: string | null;
  readonly active: boolean;
  readonly lastLoginAt: Date | null;
  readonly createdAt: Date;
};

export type StaffPatch = Partial<{
  name: string;
  role: StaffRole;
  active: boolean;
  mfaSecret: string | null;
  lastLoginAt: Date;
}>;

export type StaffSessionRecord = {
  readonly id: string;
  readonly staffId: string;
  readonly expiresAt: Date;
};

export type AuditRow = {
  readonly id: string;
  readonly actorType: string;
  readonly actorId: string | null;
  readonly action: string;
  readonly targetType: string | null;
  readonly targetId: string | null;
  readonly reason: string | null;
  readonly metadata: unknown;
  readonly createdAt: Date;
};

export type AuditFilter = {
  readonly action?: AuditAction | null;
  readonly actorType?: "staff" | "user" | "system" | null;
  readonly actorId?: string | null;
  readonly targetId?: string | null;
  /** Pagination : entrées strictement plus anciennes que cette date. */
  readonly before?: Date | null;
  readonly limit: number;
};

/** Levée par le stockage quand l'adresse professionnelle existe déjà. */
export class DuplicateStaffError extends Error {
  override readonly name = "DuplicateStaffError";
}

export interface StaffStore {
  findByEmail(workEmail: string): Promise<StaffRecord | null>;
  find(id: string): Promise<StaffRecord | null>;
  list(): Promise<StaffRecord[]>;
  /** DuplicateStaffError si l'adresse existe déjà. */
  create(data: { workEmail: string; name: string; role: StaffRole }, now: Date): Promise<StaffRecord>;
  update(id: string, patch: StaffPatch): Promise<void>;
  /**
   * Anti-rejeu TOTP : enregistre le pas `step` seulement s'il est plus récent que le dernier
   * accepté pour ce membre (opération atomique). Faux si le code a déjà servi.
   */
  claimMfaStep(id: string, step: number): Promise<boolean>;
  /** Oublie le dernier pas (nouvelle double authentification). */
  resetMfaStep(id: string): Promise<void>;
  countActiveSuperAdmins(): Promise<number>;

  createSession(data: { tokenHash: string; staffId: string; ipHash: string | null; expiresAt: Date }, now: Date): Promise<StaffSessionRecord>;
  findSession(tokenHash: string): Promise<StaffSessionRecord | null>;
  deleteSession(id: string): Promise<void>;
  /** Déconnecte toutes les sessions d'un membre ; renvoie leur nombre. */
  deleteSessionsOf(staffId: string): Promise<number>;

  listAudit(filter: AuditFilter): Promise<AuditRow[]>;
}

/** Double authentification TOTP (implémentation : src/lib/crypto/totp.ts). */
export interface StaffTotp {
  newSecret(): string;
  /** Pas du code accepté, ou null. */
  verify(secret: string, code: string, now: Date): number | null;
  uri(secret: string, account: string): string;
}

export type StaffDeps = {
  readonly staff: StaffStore;
  /** Preuves de connexion (codes, étape de double authentification) : la même table que les clients. */
  readonly tokens: Pick<AuthStore, "createToken" | "findToken" | "recordFailedAttempt" | "consumeToken" | "revokeOpenTokens">;
  readonly crypto: Pick<AuthCrypto, "index" | "codeHash" | "codeMatches" | "tokenHash" | "randomToken" | "numericCode">;
  readonly totp: StaffTotp;
  readonly rateLimits: RateLimitStore;
  readonly blocklist: BlocklistStore & BlocklistWriter;
  readonly audit: AuditStore;
  readonly now?: () => Date;
};

export const staffNow = (deps: Pick<StaffDeps, "now">): Date => deps.now?.() ?? new Date();

export type StaffRequestContext = { readonly ipHash: string | null; readonly device: string | null };
