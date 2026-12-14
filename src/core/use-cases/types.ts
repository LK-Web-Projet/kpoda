/**
 * Cas d'usage : contrats du noyau (documentation/idéé.md, sections 9, 10 et 12.5).
 *
 * Comme pour l'authentification, tout est injecté :
 * - `ServiceStore` : PostgreSQL en production (src/lib/stores/services.ts), mémoire dans les
 *   tests (./memory-store.ts, comportement de référence) ;
 * - `providerContext` : accès réseau des fournisseurs (src/lib/providers/http.ts) ;
 * - `crypto.index` : empreintes (referenceKey, adresse d'un destinataire).
 *
 * Chaque cas d'usage suit le même ordre : validation → contrôle d'autorisation →
 * limite de débit éventuelle → action → événement analytics (track).
 */
import type { Tracker } from "../analytics";
import type { SyncCycleStats } from "../engines/circuit-breaker";
import type { ManualScheduleInput } from "../engines/manual";
import type { DueEventType, DueStatus, EngineResult, EventSnapshot, LocalDue, SettledBy } from "../engines/types";
import type { DueType, Identifiers, ProviderContext, ProviderDefinition } from "../providers/contract";
import type { AuditStore, RateLimitStore } from "../security";

export type Via = "web" | "whatsapp";
export type AccountStatus = "ACTIVE" | "PAUSED" | "INVALID";
export type SyncStatus = "ok" | "unavailable" | "format_error" | "invalid";
/** open_web / open_whatsapp : vérification lancée à l'ouverture de l'app ou de « Mes factures » (bot). */
export type SyncTrigger = "schedule" | "user_web" | "user_whatsapp" | "open_web" | "open_whatsapp" | "admin" | "add";
export type ContactStatus = "PENDING" | "ACTIVE" | "DECLINED" | "STOPPED";

export type AccountRecord = {
  readonly id: string;
  readonly providerCode: string;
  readonly referenceKey: string;
  /** Identifiants saisis, en clair une fois lus (chiffrés en base). */
  readonly identifiers: Identifiers;
  /** Nom complet du titulaire (chiffré en base). Jamais affiché sans le bouton « œil ». */
  readonly holderName: string | null;
  readonly state: Readonly<Record<string, unknown>> | null;
  readonly status: AccountStatus;
  readonly lastSyncedAt: Date | null;
  readonly lastSyncStatus: SyncStatus | null;
  readonly nextSyncAt: Date | null;
  readonly createdAt: Date;
};

export type NewAccount = Pick<AccountRecord, "providerCode" | "referenceKey" | "identifiers" | "status">;

export type AccountPatch = Partial<
  Pick<AccountRecord, "identifiers" | "holderName" | "state" | "status" | "lastSyncedAt" | "lastSyncStatus" | "nextSyncAt">
>;

export type FollowRecord = {
  readonly id: string;
  readonly userId: string;
  readonly serviceAccountId: string;
  /** « Maison Calavi », « Chez maman ». Service partagé : le nom choisi par la personne qui partage. */
  readonly label: string | null;
  /** viewer : service d'une autre personne, en lecture seule (src/core/use-cases/sharing.ts). */
  readonly role: "owner" | "viewer";
  /** D'où vient un service partagé ; null pour ses propres services. */
  readonly shared: FollowOrigin | null;
  /** Tous les messages de ce service coupés. */
  readonly muted: boolean;
  /** Case « Nouvelle facture disponible ». */
  readonly notifyNew: boolean;
  /** Case « Rappel avant la date » (date limite, fin d'abonnement). */
  readonly notifyReminders: boolean;
  readonly createdAt: Date;
};

export type FollowOrigin = {
  readonly shareId: string;
  /** Suivi de la personne qui partage. */
  readonly sourceFollowId: string;
  /** Son prénom, s'il est connu. */
  readonly ownerName: string | null;
};

/** Ce qui peut changer sur un suivi. */
export type FollowPatch = {
  label?: string | null;
  muted?: boolean;
  notifyNew?: boolean;
  notifyReminders?: boolean;
};

export type ScheduleRecord = ManualScheduleInput & { readonly serviceAccountId: string };

export type SyncRunInput = {
  readonly providerCode: string;
  readonly providerVersion: string;
  readonly trigger: SyncTrigger;
  readonly startedAt: Date;
  readonly durationMs: number;
  readonly status: SyncStatus;
  /** Échéances ouvertes après la synchronisation (null si elle a échoué). */
  readonly duesCount: number | null;
  /** Échéances ouvertes avant : sert au disjoncteur (« passé de N à 0 »). */
  readonly openBefore: number | null;
  readonly error: string | null;
};

/** Moyens d'envoyer un message à un proche. */
export type ContactChannel = "whatsapp" | "email";

/**
 * Façons de désigner un proche. `account` : une personne qui partage déjà ses services avec moi, et à
 * qui je partage les miens en retour. L'adresse est alors l'identifiant de son compte : son email et
 * son numéro ne me sont jamais montrés, et rien ne lui est envoyé hors de son compte.
 */
export type ContactKind = ContactChannel | "account";

export type ContactRecord = {
  readonly id: string;
  readonly userId: string;
  readonly channel: ContactKind;
  /**
   * Un proche peut avoir un email ET un numéro : une ligne par moyen, reliées par personId
   * (l'id de la première ligne). null : la ligne est seule (son id sert de clé).
   */
  readonly personId: string | null;
  /** Numéro E.164, adresse email normalisée ou identifiant de compte, en clair une fois lu (chiffré en base). */
  readonly address: string;
  readonly addressHash: string;
  readonly label: string | null;
  readonly status: ContactStatus;
  readonly consentAt: Date | null;
  /** Sa réponse à lui : invitation WhatsApp acceptée ou refusée, STOP, « Ne plus recevoir ». null : aucune. */
  readonly answeredAt: Date | null;
  readonly createdAt: Date;
  /** Peut aussi voir ces services dans son propre compte, après son accord. */
  readonly appAccess: boolean;
} & ContactServices;

/** Clé du proche auquel appartient une ligne. */
export const personKey = (c: Pick<ContactRecord, "id" | "personId">) => c.personId ?? c.id;

export type ShareStatus = "accepted" | "declined" | "left";

/** Réponse d'un proche qui a un compte : une seule par proche (contactId = personKey). */
export type ShareRecord = {
  readonly id: string;
  readonly ownerId: string;
  readonly ownerName: string | null;
  readonly viewerId: string;
  readonly contactId: string;
  readonly status: ShareStatus;
  readonly answeredAt: Date;
};

export class DuplicateShareError extends Error {
  override readonly name = "DuplicateShareError";
}

/** Cette personne est déjà dans les proches (double clic, deux onglets) : la base n'en garde qu'une. */
export class DuplicateContactError extends Error {
  override readonly name = "DuplicateContactError";
}

/** Services dont un proche reçoit les rappels (le même choix sur toutes ses lignes). */
export type ContactServices = {
  /** Tous, y compris ceux ajoutés plus tard. */
  readonly allServices: boolean;
  /** Sinon, seulement ces suivis (Follow.id) ; vide quand allServices est vrai. */
  readonly followIds: readonly string[];
};

/** Ce proche reçoit-il les rappels de ce service ? */
export const contactReceives = (contact: ContactServices, followId: string) => contact.allServices || contact.followIds.includes(followId);

export type DueEventRecord = {
  readonly id: string;
  readonly type: DueEventType;
  readonly before: EventSnapshot | null;
  readonly after: EventSnapshot | null;
  readonly occurredAt: Date;
};

/** Événement avec l'état ACTUEL de son échéance (cloche, messages). */
export type DueNews = {
  readonly id: string;
  readonly type: DueEventType;
  readonly occurredAt: Date;
  readonly after: EventSnapshot | null;
  readonly due: {
    readonly id: string;
    readonly serviceAccountId: string;
    readonly type: DueType;
    readonly status: DueStatus;
    readonly title: string | null;
    readonly amount: number | null;
    readonly balance: number | null;
    readonly dueDate: Date | null;
    readonly settledBy: SettledBy | null;
  };
};

export type SupportReplyNews = { readonly ticketId: string; readonly subject: string | null; readonly at: Date };

/**
 * Ce qu'une personne vient de faire et qui en concerne une autre, sur le site ou dans le bot
 * (src/core/notifications/alerts.ts décide qui prévenir, et comment).
 */
export type PersonNews =
  /** Proche ajouté (`added`), ou accès dans l'app ouvert. personId = personKey. */
  | { readonly kind: "contact"; readonly ownerId: string; readonly personId: string; readonly added: boolean }
  /** Le proche a accepté le partage dans son compte, ou les rappels sur WhatsApp. */
  | { readonly kind: "accepted"; readonly ownerId: string; readonly personId: string; readonly what: "share" | "reminders" }
  | { readonly kind: "support_reply"; readonly userId: string; readonly ticketId: string };

export type PaymentLinkRecord = {
  /** Empreinte du jeton : le jeton lui-même n'est jamais stocké. */
  readonly tokenHash: string;
  readonly serviceAccountId: string;
  readonly dueId: string | null;
  readonly createdAt: Date;
  readonly expiresAt: Date;
};

export class DuplicateFollowError extends Error {
  override readonly name = "DuplicateFollowError";
}

export interface ServiceStore {
  // ── Catalogue ──
  /** Le fournisseur est-il proposé à cette personne ? (ACTIVE ; BETA pour les testeurs ; jamais DISABLED) */
  isProviderOpenTo(providerCode: string, userId: string): Promise<boolean>;

  // ── Comptes de service ──
  findAccountByKey(providerCode: string, referenceKey: string): Promise<AccountRecord | null>;
  /** Crée le compte ; s'il vient d'être créé par une autre requête, renvoie celui-là. */
  createAccount(data: NewAccount, now: Date): Promise<AccountRecord>;
  getAccount(id: string): Promise<AccountRecord | null>;
  updateAccount(id: string, patch: AccountPatch): Promise<void>;

  // ── Suivis ──
  /** Le suivi, à soi OU partagé (role) : à ne lire que par requireFollow / requireReadableFollow. */
  getFollow(id: string): Promise<FollowRecord | null>;
  /** Comment la personne suit ce compte : à elle, ou partagé avec elle (role). */
  findFollowOf(userId: string, accountId: string): Promise<FollowRecord | null>;
  /** SES services seulement (jamais ceux partagés avec elle). */
  listFollows(userId: string): Promise<FollowRecord[]>;
  /** Services d'autres personnes, partagés avec elle en lecture seule. */
  listSharedFollows(userId: string): Promise<FollowRecord[]>;
  /** DuplicateFollowError si la personne suit déjà ce compte. */
  createFollow(
    data: Pick<FollowRecord, "userId" | "serviceAccountId" | "label" | "role">,
    now: Date,
  ): Promise<FollowRecord>;
  updateFollow(id: string, patch: FollowPatch): Promise<FollowRecord>;
  deleteFollow(id: string): Promise<void>;
  countFollowers(accountId: string): Promise<number>;

  // ── Partage avec un proche qui a un compte (sharing.ts) ──
  /** Email et numéro VÉRIFIÉS de la personne, en clair. */
  verifiedAddresses(userId: string): Promise<{ readonly email: string | null; readonly phone: string | null }>;
  displayNameOf(userId: string): Promise<string | null>;
  /** Compte ACTIF dont c'est l'email ou le numéro vérifié. */
  findUserIdByAddress(channel: ContactChannel, address: string): Promise<string | null>;
  listSharesGiven(ownerId: string): Promise<ShareRecord[]>;
  /** Du plus ancien au plus récent. */
  listSharesReceived(viewerId: string): Promise<ShareRecord[]>;
  /** DuplicateShareError si ce proche a déjà répondu. */
  createShare(data: Pick<ShareRecord, "ownerId" | "viewerId" | "contactId" | "status">, now: Date): Promise<ShareRecord>;
  setShareStatus(id: string, status: ShareStatus, now: Date): Promise<void>;
  /** Supprime la réponse, et les suivis partagés qui en viennent. */
  deleteShare(id: string): Promise<void>;
  /** EN UNE TRANSACTION : retire puis crée des suivis partagés (un compte déjà suivi est ignoré). */
  replaceSharedFollows(
    viewerId: string,
    plan: {
      readonly remove: readonly string[];
      readonly create: ReadonlyArray<{ serviceAccountId: string; shareId: string; sourceFollowId: string; muted: boolean }>;
    },
    now: Date,
  ): Promise<void>;

  // ── Échéances ──
  listDues(accountId: string): Promise<LocalDue[]>;
  getDue(id: string): Promise<(LocalDue & { readonly serviceAccountId: string; readonly periodEnd: Date | null }) | null>;
  /** Chronologie d'une échéance, de la plus ancienne à la plus récente. */
  listDueEvents(dueId: string): Promise<DueEventRecord[]>;
  /** Événements de ces comptes depuis `since`, du plus récent au plus ancien. */
  listNews(accountIds: readonly string[], since: Date, limit: number): Promise<DueNews[]>;

  // ── Cloche ──
  /** Dernière ouverture des notifications ; null : jamais. */
  inboxSeenAt(userId: string): Promise<Date | null>;
  /** N'avance que vers l'avant. */
  markInboxSeen(userId: string, at: Date): Promise<void>;
  /** Dernière réponse du service client à chacune de ses demandes, depuis `since`. */
  listSupportReplies(userId: string, since: Date): Promise<SupportReplyNews[]>;
  /**
   * Applique un résultat de moteur EN UNE TRANSACTION : créations, mises à jour, événements
   * (un événement dont la dedupeKey existe déjà est ignoré), et en même temps la mise à jour
   * du compte, de l'échéancier et le journal de synchronisation.
   */
  applyChanges(
    accountId: string,
    result: EngineResult,
    extra: {
      account?: AccountPatch;
      syncRun?: SyncRunInput;
      schedule?: { nextDueDate: Date; endsAt?: Date | null };
    },
    now: Date,
  ): Promise<{ eventsCreated: number }>;
  /** Pour le disjoncteur : synchronisations réussies d'un fournisseur depuis `since`. */
  syncStats(providerCode: string, since: Date): Promise<SyncCycleStats>;

  // ── Liens de paiement (/p/[jeton]) ──
  createPaymentLink(data: Omit<PaymentLinkRecord, "createdAt">, now: Date): Promise<void>;
  findPaymentLink(tokenHash: string): Promise<PaymentLinkRecord | null>;

  // ── Échéancier des services manuels ──
  createSchedule(data: ScheduleRecord): Promise<void>;
  getSchedule(accountId: string): Promise<ScheduleRecord | null>;

  // ── Destinataires ──
  listContacts(userId: string): Promise<ContactRecord[]>;
  getContact(id: string): Promise<ContactRecord | null>;
  findContact(userId: string, channel: ContactKind, addressHash: string): Promise<ContactRecord | null>;
  /** DuplicateContactError si ce proche existe déjà. */
  createContact(
    data: Pick<ContactRecord, "userId" | "channel" | "personId" | "address" | "addressHash" | "label" | "allServices" | "followIds" | "appAccess">,
    now: Date,
  ): Promise<ContactRecord>;
  /** Remplace, EN UNE TRANSACTION, le choix des services de ces lignes. */
  setContactServices(ids: readonly string[], services: ContactServices): Promise<void>;
  setContactAccess(ids: readonly string[], appAccess: boolean): Promise<void>;
  /** Toutes les lignes adressées à ce numéro ou à cette adresse (tous comptes confondus ; l'empreinte dépend du moyen). */
  listContactsByAddress(addressHash: string): Promise<ContactRecord[]>;
  /** `answeredAt` : date de la réponse du proche ; null quand le changement ne vient pas d'une réponse de sa part. */
  setContactStatus(ids: readonly string[], status: ContactStatus, dates: { consentAt: Date | null; answeredAt: Date | null }): Promise<void>;
  deleteContact(id: string): Promise<void>;
}

export type ServiceLimits = {
  readonly maxServicesPerUser: number;
  readonly maxContactsPerUser: number;
};

// Proches : 2 pour l'instant (décision du 2026-12-06).
export const DEFAULT_LIMITS: ServiceLimits = { maxServicesPerUser: 20, maxContactsPerUser: 2 };

export type ServiceDeps = {
  readonly store: ServiceStore;
  readonly crypto: {
    /** Empreinte HMAC d'une valeur normalisée, séparée par domaine. */
    index(domain: `reference:${string}` | `contact:${string}`, value: string): string;
    /** Jeton aléatoire (lien de paiement), d'au moins 128 bits, utilisable dans une adresse. */
    randomToken(): string;
    /** Empreinte SHA-256 d'un jeton : seule elle est stockée. */
    tokenHash(token: string): string;
  };
  readonly rateLimits: RateLimitStore;
  readonly audit: AuditStore;
  readonly analytics: Tracker;
  /** Accès réseau d'un fournisseur (limité en débit et en durée). */
  readonly providerContext: (providerCode: string) => ProviderContext;
  /** Registre des fournisseurs (remplaçable dans les tests). */
  readonly findProvider: (code: string) => ProviderDefinition | undefined;
  readonly now: () => Date;
  /** Prévient tout de suite la personne concernée. Ne bloque ni ne fait jamais échouer l'action. Absent : personne. */
  readonly announce?: (news: PersonNews) => void;
  readonly limits?: ServiceLimits;
  /** Réglage du disjoncteur « réglée » (back-office) ; absent : valeurs par défaut. */
  readonly breakerRule?: (providerCode: string) => Promise<{
    readonly threshold: number;
    readonly minAccounts: number;
    /** Réarmé par l'équipe à cette date : seul ce qui suit est compté. */
    readonly resetAt: Date | null;
  }>;
  /** Indicatifs autorisés pour les destinataires (ex. ["229"]). */
  readonly allowedCallingCodes: readonly string[];
};
