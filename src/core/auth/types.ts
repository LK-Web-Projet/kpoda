/**
 * Authentification : contrats du noyau (documentation/securite.md, section 4.1 ; idéé.md, D15).
 *
 * Le noyau ne connaît ni Prisma, ni Next.js, ni les clés : tout est injecté.
 * - `AuthStore` : lecture et écriture des comptes, preuves et sessions (PostgreSQL en
 *   production, mémoire dans les tests) ;
 * - `AuthCrypto` : empreintes, codes et jetons (clés de l'environnement en production).
 */
import type { AuditStore, BlocklistStore, BlocklistWriter, RateLimitStore } from "../security";

export type AuthMethod = "google" | "email" | "whatsapp";
/** phone_verify : relier un numéro WhatsApp à un compte déjà connecté (message prérempli) ;
 * email_verify : ajouter ou changer l'adresse email d'un compte déjà connecté (code à 6 chiffres) ;
 * site_link : lien de connexion au site envoyé par le bot (« Ouvrir le site ») ;
 * staff_code / staff_mfa : connexion de l'équipe au back-office (code par email, puis double authentification). */
export const TOKEN_KINDS = ["login_code", "wa_login", "phone_verify", "email_verify", "site_link", "data_export", "staff_code", "staff_mfa"] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];
export type TokenChannel = "email" | "whatsapp";
export type IndexDomain = "email" | "phone" | "google" | "ip";

export interface AuthCrypto {
  /** Empreinte de recherche (HMAC) d'une valeur déjà normalisée. */
  index(domain: IndexDomain, value: string): string;
  /** Empreinte d'un code, liée à son contexte (un code ne vaut que pour sa cible). */
  codeHash(code: string, context: string): string;
  codeMatches(code: string, expectedHash: string, context: string): boolean;
  /** Empreinte SHA-256 d'un jeton aléatoire (session, secret de navigateur). */
  tokenHash(token: string): string;
  /** Jeton aléatoire d'au moins 256 bits. */
  randomToken(): string;
  /** Code à 6 chiffres. */
  numericCode(): string;
  /** Code lisible de 8 caractères sans ambiguïté (pas de 0/O, 1/I/L), pour un message WhatsApp. */
  readableCode(): string;
}

export type AuthTokenRecord = {
  readonly id: string;
  readonly kind: TokenKind;
  readonly channel: TokenChannel;
  readonly targetHash: string | null;
  /** Adresse ou numéro, en clair une fois lu (chiffré en base). */
  readonly target: string | null;
  readonly codeHash: string;
  readonly browserHash: string | null;
  readonly device: string | null;
  readonly userId: string | null;
  readonly confirmedAt: Date | null;
  readonly attempts: number;
  readonly expiresAt: Date;
  readonly usedAt: Date | null;
};

export type NewAuthToken = Pick<AuthTokenRecord, "kind" | "channel" | "codeHash" | "expiresAt"> &
  Partial<Pick<AuthTokenRecord, "targetHash" | "target" | "browserHash" | "device" | "userId">>;

export type AccountUser = {
  readonly id: string;
  readonly status: string;
  readonly displayName: string | null;
  readonly deletedAt: Date | null;
};

export type NewUser = {
  readonly signupChannel: "web" | "whatsapp";
  readonly displayName?: string | null;
  readonly email?: { readonly value: string; readonly hash: string; readonly verifiedAt: Date };
  readonly phone?: { readonly value: string; readonly hash: string; readonly verifiedAt: Date };
};

export type SessionRecord = {
  readonly id: string;
  readonly userId: string;
  readonly method: string | null;
  readonly device: string | null;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  readonly createdAt: Date;
};

export type NewSession = {
  readonly now: Date;
  readonly tokenHash: string;
  readonly userId: string;
  readonly method: AuthMethod;
  readonly device: string | null;
  readonly ipHash: string | null;
  readonly expiresAt: Date;
};

export type AuthIdentityRecord = {
  readonly userId: string;
  readonly method: AuthMethod;
  readonly subjectHash: string;
  lastUsedAt: Date;
};

/** Levée par le stockage quand deux créations simultanées visent le même compte (contrainte d'unicité). */
export class DuplicateAccountError extends Error {
  override readonly name = "DuplicateAccountError";
}

export interface AuthStore {
  // ── Preuves de connexion ──
  createToken(data: NewAuthToken): Promise<AuthTokenRecord>;
  findToken(id: string): Promise<AuthTokenRecord | null>;
  /** wa_login encore ouvert (ni utilisé, ni expiré, aucun numéro rattaché) pour cette empreinte de code. */
  findOpenWaLoginByCode(codeHash: string, now: Date): Promise<AuthTokenRecord | null>;
  findWaLoginByBrowser(browserHash: string): Promise<AuthTokenRecord | null>;
  /** Ajoute un essai raté ; renvoie le nombre d'essais après l'ajout. */
  recordFailedAttempt(id: string): Promise<number>;
  /** Consomme le jeton s'il ne l'était pas encore : vrai seulement pour l'appel qui l'a consommé. */
  consumeToken(id: string, now: Date): Promise<boolean>;
  /** Un nouveau code remplace les précédents de la même cible. */
  revokeOpenTokens(kind: TokenKind, targetHash: string, now: Date): Promise<void>;
  /** wa_login : rattache le numéro qui a envoyé le message (une seule fois). */
  attachWaSender(id: string, sender: { targetHash: string; target: string }, now: Date): Promise<boolean>;
  /** wa_login : confirmé par le titulaire du numéro (une seule fois). */
  confirmWaLogin(id: string, userId: string, now: Date): Promise<boolean>;
  /** phone_verify encore ouvert (ni utilisé, ni expiré, aucun numéro rattaché) pour cette empreinte de code. */
  findOpenPhoneVerifyByCode(codeHash: string, now: Date): Promise<AuthTokenRecord | null>;
  /** Dernière demande phone_verify de ce compte (pour l'écran d'attente). */
  findLatestPhoneVerify(userId: string): Promise<AuthTokenRecord | null>;
  /** phone_verify : rattache le numéro qui a envoyé le message (une seule fois). */
  attachPhoneVerifySender(id: string, sender: { targetHash: string; target: string }, now: Date): Promise<boolean>;

  // ── Comptes ──
  findUser(userId: string): Promise<AccountUser | null>;
  findUserIdByIdentity(method: AuthMethod, subjectHash: string): Promise<string | null>;
  findUserIdByEmailHash(emailHash: string): Promise<string | null>;
  findUserIdByPhoneHash(phoneHash: string): Promise<string | null>;
  /** Lève DuplicateAccountError si l'email ou le numéro appartient déjà à un compte. */
  createUser(data: NewUser): Promise<string>;
  markEmailVerified(userId: string, now: Date): Promise<void>;
  markPhoneVerified(userId: string, now: Date): Promise<void>;
  /**
   * Numéro prouvé rattaché à un compte existant (remplace l'ancien, qui ne permet plus de se
   * connecter). DuplicateAccountError s'il appartient à un autre compte.
   */
  setVerifiedPhone(userId: string, phone: { value: string; hash: string }, now: Date): Promise<void>;
  /**
   * Adresse prouvée rattachée à un compte existant (remplace l'ancienne, qui ne permet plus de se
   * connecter). DuplicateAccountError si elle appartient à un autre compte.
   */
  setVerifiedEmail(userId: string, email: { value: string; hash: string }, now: Date): Promise<void>;
  upsertIdentity(userId: string, method: AuthMethod, subjectHash: string, now: Date): Promise<void>;

  // ── Sessions ──
  createSession(data: NewSession): Promise<SessionRecord>;
  findSessionByTokenHash(tokenHash: string): Promise<{ session: SessionRecord; user: AccountUser } | null>;
  extendSession(id: string, lastSeenAt: Date, expiresAt: Date): Promise<void>;
  deleteSession(id: string): Promise<void>;
  /** Supprime la session `sessionId` seulement si elle appartient à `userId`. */
  deleteUserSession(userId: string, sessionId: string): Promise<boolean>;
  listSessions(userId: string, now: Date): Promise<SessionRecord[]>;
}

export type AuthDeps = {
  readonly store: AuthStore;
  readonly crypto: AuthCrypto;
  readonly rateLimits: RateLimitStore;
  readonly blocklist: BlocklistStore & BlocklistWriter;
  readonly audit: AuditStore;
  /** Inscriptions ouvertes ? (réglage du back-office ; absent : oui) */
  readonly signupsOpen?: () => Promise<boolean>;
  /** Compte créé depuis le site (mesure d'usage). Le bot compte lui-même les siens. */
  readonly onWebSignUp?: (account: { readonly userId: string; readonly method: AuthMethod }) => Promise<void>;
  /** Horloge injectable (tests). */
  readonly now?: () => Date;
};

export const nowOf = (deps: Pick<AuthDeps, "now">): Date => deps.now?.() ?? new Date();
