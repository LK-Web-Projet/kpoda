/**
 * Notifications planifiées (WhatsApp, ou email en repli) (documentation/idéé.md, sections 10 et 11) : contrats.
 *
 * Comme le reste du noyau, tout est injecté :
 * - `NotificationStore` : PostgreSQL en production (src/lib/stores/notifications.ts),
 *   mémoire dans les tests (./memory-store.ts, comportement de référence) ;
 * - `sender` : WhatsApp Cloud API, ou la boîte d'envoi du simulateur en développement ;
 * - `emailSender` : Brevo, quand WhatsApp n'est pas possible pour la personne.
 */
import type { PushDelivery, PushMessage } from "../push";
import type { ContactChannel, ContactServices, DueNews, FollowRecord, ServiceDeps } from "../use-cases/types";
import type { SummaryReport } from "./summary-report";
import type { TemplateMessage } from "./templates";

/** Événement d'échéance pas encore traité pour tous ses suiveurs (DueEvent.notifiedAt vide). */
export type PendingEvent = DueNews & {
  /** Personnes déjà traitées pour cet événement (EventDelivery). */
  readonly deliveredTo: readonly string[];
};

/**
 * Canal d'un message : WhatsApp ou email (la personne coche l'un, l'autre ou les deux ;
 * un proche a un numéro, une adresse, ou les deux). « push » : notification sur les appareils où
 * la personne l'a activée, en plus des deux autres ; jamais pour un proche.
 */
export type Channel = ContactChannel | "push";

/** Destinataire : la personne qui suit le service, et ses proches (destinataires acceptés). */
export type RecipientRecord = {
  readonly userId: string;
  /** Compte actif (ni suspendu, ni supprimé). */
  readonly active: boolean;
  readonly displayName: string | null;
  /** Numéro WhatsApp VÉRIFIÉ, en clair une fois lu ; null sinon. */
  readonly phone: string | null;
  /** Adresse email VÉRIFIÉE, en clair une fois lue ; null sinon. */
  readonly email: string | null;
  /** Cases « Recevoir mes rappels par » (Mon profil). */
  readonly notifyByEmail: boolean;
  readonly notifyByWhatsapp: boolean;
  /** Appareils où les notifications sont activées. */
  readonly pushDevices: number;
  /** Détails lisibles écran verrouillé ; false : texte discret. */
  readonly pushDetails: boolean;
  readonly reminderDay: number;
  readonly reminderHour: number;
  readonly timezone: string;
  /** Choix enregistrés ; un type absent vaut « activé ». */
  readonly notifications: Readonly<Partial<Record<string, boolean>>>;
  /**
   * Proches joignables (Contact ACTIVE) : invitation WhatsApp acceptée, ou premier email envoyé ; et les
   * services qu'ils reçoivent. SANS ceux qui ont accepté le partage (prévenus par leur compte) ou l'ont quitté.
   */
  readonly contacts: readonly ({ readonly id: string; readonly channel: ContactChannel; readonly address: string } & ContactServices)[];
};

/**
 * Ce qui a été décidé pour une personne et un événement :
 * - sent : inclus dans un message ;
 * - muted : rappels coupés pour ce service ;
 * - preference : type de message désactivé dans les réglages ;
 * - no_channel : ni numéro WhatsApp, ni email vérifié, ni destinataire joignable ;
 * - stale : trop ancien, ou plus d'actualité (facture réglée entre-temps) ;
 * - self : « J'ai payé » déclaré par la personne elle-même (rien à lui apprendre).
 */
export type DeliveryOutcome = "sent" | "muted" | "preference" | "no_channel" | "stale" | "self";

export type NotificationKind = "freeform" | "template";

export type NewNotification = {
  /** Clé locale, pour relier les traces de livraison à la notification créée. */
  readonly key: string;
  readonly userId: string;
  readonly contactId: string | null;
  readonly channel: Channel;
  /** Type principal : monthly_summary, new_due, due_soon, settled, expiring, invitation. */
  readonly eventType: string;
  readonly kind: NotificationKind;
  readonly template: string | null;
  /** Métadonnées sans donnée personnelle. */
  readonly payload: { readonly eventIds: readonly string[]; readonly dueIds: readonly string[] };
  /** Texte envoyé (chiffré en base). */
  readonly messageText: string;
  /** Unique en base : un résumé par personne et par mois. */
  readonly dedupeKey: string | null;
};

export type DeliveryInput = {
  readonly dueEventId: string;
  readonly userId: string;
  readonly outcome: DeliveryOutcome;
  readonly notificationKey: string | null;
};

/** Notification à (r)envoyer : le numéro ou l'adresse est relu au moment de l'envoi. */
export type UnsentNotification = {
  readonly id: string;
  readonly userId: string;
  readonly contactId: string | null;
  readonly channel: Channel;
  readonly eventType: string;
  readonly template: string | null;
  /**
   * Numéro (WhatsApp), adresse (email) ou identifiant de la personne (push) ; null s'il n'est plus joignable (compte supprimé, STOP…),
   * ou si le message parle d'un service que ce destinataire ne suit ou ne reçoit plus.
   */
  readonly to: string | null;
  /** Prénom de la personne : objet de l'email envoyé à un proche (« Rappel des factures de … »). */
  readonly ownerName: string | null;
  /** Choix ACTUEL de la personne pour l'écran verrouillé (push). */
  readonly pushDetails: boolean;
  readonly messageText: string;
  readonly attempts: number;
  readonly createdAt: Date;
};

export type InvitationToSend = {
  readonly contactId: string;
  /** WhatsApp : message [Accepter] [Refuser] ; email : premier email (qui vous a ajouté, lien « Ne plus recevoir »). */
  readonly channel: ContactChannel;
  readonly address: string;
  readonly inviterName: string | null;
};

export class DuplicateDeliveryError extends Error {
  override readonly name = "DuplicateDeliveryError";
}

export interface NotificationStore {
  /** Événements dont DueEvent.notifiedAt est vide, du plus ancien au plus récent. */
  listPendingEvents(limit: number): Promise<PendingEvent[]>;
  /** Suivis de ces comptes. */
  listFollowers(accountIds: readonly string[]): Promise<FollowRecord[]>;
  getRecipients(userIds: readonly string[]): Promise<RecipientRecord[]>;
  /**
   * Personnes dont le jour du résumé fait partie de `days`, qui ont un numéro vérifié et
   * n'ont pas encore reçu le résumé du mois (`dedupeKey` se terminant par `:monthKey`).
   */
  listSummaryCandidates(input: { days: readonly number[]; monthKey: string }): Promise<string[]>;
  /**
   * EN UNE TRANSACTION : crée les notifications (statut « queued ») et les traces de livraison.
   * DuplicateDeliveryError si une trace (événement, personne) ou une clé de déduplication existe
   * déjà : rien n'est alors enregistré, et rien ne sera envoyé deux fois.
   * Renvoie l'identifiant créé pour chaque clé locale.
   */
  recordDispatch(
    input: { notifications: readonly NewNotification[]; deliveries: readonly DeliveryInput[] },
    now: Date,
  ): Promise<ReadonlyMap<string, string>>;
  markEventsNotified(eventIds: readonly string[], now: Date): Promise<void>;
  /** Notifications en attente (queued) ou en échec, créées après `since`, essayées moins de `maxAttempts` fois. */
  listUnsent(input: { since: Date; maxAttempts: number; createdBefore: Date }): Promise<UnsentNotification[]>;
  /**
   * Résultat d'un envoi ; le nombre de tentatives augmente de 1.
   * `providerMessageId` : identifiant WhatsApp (accusés de réception et de lecture) ;
   * `template` : modèle utilisé (envoi hors de la fenêtre de 24 h).
   */
  markNotification(
    id: string,
    result: { status: "sent" | "failed"; error: string | null; providerMessageId?: string | null; template?: string | null },
    now: Date,
  ): Promise<void>;
  /** Notification par son identifiant WhatsApp (accusés de réception et de lecture). */
  findByProviderMessageId(providerMessageId: string): Promise<{ id: string; userId: string; eventType: string; status: string; sentAt: Date | null } | null>;
  /** Nouveau statut d'un message WhatsApp envoyé (jamais de retour en arrière : décidé par le noyau). */
  setDeliveryStatus(id: string, status: DeliveryStatus, error: string | null): Promise<void>;
  /**
   * Notification pour « Voir le message » : son texte, et l'adresse ACTUELLE de son destinataire
   * (numéro du compte, ou du proche ; null s'il n'est plus joignable, ou ne reçoit plus ce service).
   */
  findForDetail(id: string): Promise<{ id: string; userId: string; contactId: string | null; channel: Channel; eventType: string; messageText: string; to: string | null } | null>;

  /**
   * Destinataires invités (PENDING) depuis `createdAfter`, à qui l'invitation n'a pas encore été envoyée.
   * Sans ceux qui ont déjà accepté ou quitté le partage depuis leur compte.
   */
  listInvitationsToSend(input: { limit: number; createdAfter: Date; channels: readonly ContactChannel[] }): Promise<InvitationToSend[]>;
  /** Invitation envoyée. `activate` (email) : le proche est joignable dès ce premier email. */
  markInvited(contactId: string, now: Date, options?: { activate?: boolean }): Promise<void>;
}

/** Statuts renvoyés par WhatsApp pour un message envoyé, du moins au plus avancé. */
export type DeliveryStatus = "sent" | "delivered" | "read" | "failed";

/**
 * Envoi d'un message ; une erreur = échec (réessayé plus tard).
 * Renvoie l'identifiant WhatsApp du message quand il est connu (accusés de lecture).
 */
export interface MessageSender {
  sendText(to: string, body: string): Promise<string | undefined>;
  sendButtons(to: string, body: string, buttons: readonly { readonly id: string; readonly title: string }[]): Promise<string | undefined>;
  /** Modèle validé par Meta : seul envoi permis hors de la fenêtre de 24 h. Absent : texte libre. */
  sendTemplate?(to: string, template: TemplateMessage): Promise<string | undefined>;
}

/** Envoi d'un rappel par email ; une erreur = échec (réessayé plus tard). */
export interface EmailNotificationSender {
  /** `text` est le texte du message WhatsApp (*gras*, liens) : l'adaptateur le met en forme. */
  sendNotification(
    to: string,
    message: {
      readonly subject: string;
      readonly text: string;
      /** Emails aux proches : lien « Ne plus recevoir » (en-têtes List-Unsubscribe, désinscription en un clic). */
      readonly unsubscribeUrl?: string;
    },
  ): Promise<void>;
  /** Résumé détaillé à la demande : mis en page soignée (services, factures, total). Absent : texte simple. */
  sendSummaryReport?(to: string, message: { readonly subject: string; readonly report: SummaryReport }): Promise<void>;
}

export type NotificationDeps = {
  readonly store: NotificationStore;
  /** Comptes, échéances, liens de paiement, analytics, horloge. */
  readonly services: ServiceDeps;
  /** WhatsApp (ou le simulateur en développement). */
  readonly sender: MessageSender;
  /** false : WhatsApp mis en pause (WHATSAPP_ENABLED=false) ; rien ne part sur WhatsApp. Par défaut : true. */
  readonly whatsappEnabled?: boolean;
  /**
   * Fenêtre de 24 h ouverte avec ce numéro (il a écrit au bot depuis moins d'un jour) : texte libre permis.
   * Fermée : modèle validé (rappel_kpoda, invitation_destinataire). Absent : toujours ouverte (tests).
   */
  readonly whatsappWindowOpen?: (phone: string, now: Date) => Promise<boolean>;
  /** Email (personne et proches). Absent : pas d'email. */
  readonly emailSender?: EmailNotificationSender | null;
  /** Notifications sur les appareils de la personne (src/core/push). Absent : aucune. */
  readonly push?: (userId: string, message: PushMessage, now: Date) => Promise<PushDelivery>;
  /** Adresse du site, sans « / » final (liens dans les messages). */
  readonly appUrl: string;
};
