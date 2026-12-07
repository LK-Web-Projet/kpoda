/**
 * Bot WhatsApp : contrats du noyau (documentation/idéé.md, section 11.4).
 *
 * Le noyau ne connaît ni WhatsApp, ni Prisma : il reçoit un message déjà lu (texte ou choix),
 * et renvoie les réponses à envoyer. Tout le reste est injecté (comptes, mémoire de la
 * conversation, cas d'usage des services, lien de connexion au site).
 */
import type { ProviderDefinition } from "../providers/contract";
import type { ServiceDeps } from "../use-cases/types";

/** Ce que la personne a envoyé : un texte libre, ou le choix d'un bouton ou d'une ligne de liste. */
export type BotInput = { readonly kind: "text"; readonly text: string } | { readonly kind: "choice"; readonly id: string };

export type BotButton = { readonly id: string; readonly title: string };
export type BotListRow = { readonly id: string; readonly title: string; readonly description?: string };

/** Réponses possibles (limites de WhatsApp : 3 boutons de 20 caractères ; 10 lignes de 24 caractères). */
export type BotReply =
  | { readonly kind: "text"; readonly body: string }
  | { readonly kind: "buttons"; readonly body: string; readonly buttons: readonly BotButton[] }
  | { readonly kind: "list"; readonly body: string; readonly button: string; readonly rows: readonly BotListRow[] };

/** Réponses à moitié remplies d'un parcours (ajout d'un service). Chiffré en base. */
export type BotDraft = {
  readonly providerCode?: string;
  readonly fields?: Readonly<Record<string, string>>;
  readonly fieldIndex?: number;
  readonly label?: string | null;
  readonly amount?: number | null;
  /** « AAAA-MM-JJ » */
  readonly firstDueDate?: string;
};

/**
 * Étape en cours de la conversation :
 * - idle : rien en cours ;
 * - signup:terms / signup:name : inscription par WhatsApp ;
 * - terms : conditions à accepter à nouveau (nouvelle version) ;
 * - add:* : ajout d'un service.
 */
export type BotState =
  | "idle"
  | "signup:terms"
  | "signup:name"
  | "terms"
  | "add:provider"
  | "add:field"
  | "add:confirm"
  | "add:label"
  | "add:amount"
  | "add:date"
  | "add:frequency";

export type BotSession = {
  readonly state: BotState;
  readonly draft: BotDraft;
  /** Conversation reprise par un conseiller (étape 9) : le bot se tait. */
  readonly mode: "bot" | "human";
  readonly expiresAt: Date;
};

export interface BotSessionStore {
  get(phoneHash: string): Promise<BotSession | null>;
  /** Enregistre l'étape ; `windowEndsAt` : fin de la fenêtre de 24 h ouverte par ce message. */
  save(phoneHash: string, session: Omit<BotSession, "mode">, windowEndsAt: Date): Promise<void>;
}

export type BotUser = {
  readonly id: string;
  readonly displayName: string | null;
  /** Compte utilisable (ni bloqué, ni supprimé). */
  readonly active: boolean;
};

/** Comptes : le numéro qui écrit est prouvé par le fait même qu'il écrit (WhatsApp l'authentifie). */
export interface BotUsers {
  findByPhone(phone: string): Promise<BotUser | null>;
  /** Crée le compte de ce numéro (inscription par WhatsApp) ; renvoie le compte existant s'il y en a un. */
  createFromWhatsApp(phone: string): Promise<{ userId: string; created: boolean }>;
  hasAcceptedTerms(userId: string): Promise<boolean>;
  /** Conditions et confidentialité acceptées depuis WhatsApp (IA : non, à régler dans « Mes données »). */
  acceptTerms(userId: string): Promise<void>;
  /** Prénom nettoyé ; ValidationError s'il est trop long. */
  setDisplayName(userId: string, name: string): Promise<void>;
}

export type BotDeps = {
  readonly services: ServiceDeps;
  readonly sessions: BotSessionStore;
  readonly users: BotUsers;
  /** Fournisseurs du registre, dans l'ordre d'affichage (filtrés ensuite par compte). */
  readonly providers: () => readonly ProviderDefinition[];
  /** Lien de connexion au site, à usage unique et de courte durée. */
  readonly siteLink: (userId: string) => Promise<string>;
  readonly appUrl: string;
  readonly now: () => Date;
};
