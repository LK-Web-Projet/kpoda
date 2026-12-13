/**
 * Sujets d'une demande d'aide, partagés par la page Aide, le bot et la boîte de réception.
 * Module neutre (ni client, ni serveur).
 */

/** Sujets proposés au client (page Aide) : dits avec ses mots. */
export const SUPPORT_CATEGORIES = {
  reference_not_found: "Ma référence n'est pas reconnue",
  bill_not_updated: "Une facture n'est pas à jour",
  false_settled: "Une facture est marquée réglée à tort",
  payment: "Paiement",
  reminders: "Je ne reçois pas mes rappels",
  account: "Mon compte",
  other: "Autre question",
} as const;
export type SupportCategory = keyof typeof SUPPORT_CATEGORIES;

/** Classement fait par l'équipe : les mêmes sujets, plus ceux qu'un client ne nomme pas lui-même. */
export const TICKET_CATEGORIES = {
  reference_not_found: "Référence introuvable",
  bill_not_updated: "Facture pas à jour",
  false_settled: "Réglée à tort",
  payment: "Paiement",
  reminders: "Rappels non reçus",
  account: "Compte",
  personal_data: "Données personnelles",
  bug: "Panne de Kpoda",
  suggestion: "Suggestion",
  other: "Autre",
} as const;
export type TicketCategory = keyof typeof TICKET_CATEGORIES;

export const isTicketCategory = (value: unknown): value is TicketCategory =>
  typeof value === "string" && Object.hasOwn(TICKET_CATEGORIES, value);

/** Longueur des messages : question du client, réponse de l'équipe. */
export const SUPPORT_MESSAGE_MIN = 10;
export const SUPPORT_MESSAGE_MAX = 1000;
export const SUPPORT_REPLY_MAX = 2000;
