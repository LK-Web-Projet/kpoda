/**
 * Modèles de messages WhatsApp (« templates ») à faire valider par Meta (pipeline, étape 8, partie 3).
 *
 * Hors de la fenêtre de 24 h (la personne n'a pas écrit au bot depuis plus d'un jour), WhatsApp
 * n'accepte que des modèles validés. Le rappel part alors en deux temps :
 *   1. le modèle « rappel_kpoda » : une phrase courte, sans montant ni référence, et un bouton ;
 *   2. un toucher sur [Voir le message] rouvre la fenêtre : le texte complet est envoyé par le bot.
 *
 * Les textes ci-dessous sont EXACTEMENT ceux à soumettre dans le WhatsApp Manager
 * (documentation/whatsapp-meta.md). Une variable ne doit contenir ni retour à la ligne ni tabulation.
 */

export type TemplateMessage = {
  /** Nom du modèle chez Meta. */
  readonly name: string;
  readonly language: "fr";
  /** Valeurs de {{1}}, {{2}}… */
  readonly params: readonly string[];
  /** Boutons « réponse rapide » : le `payload` revient au webhook quand la personne touche le bouton. */
  readonly quickReplies: readonly { readonly payload: string; readonly title: string }[];
  /** Texte tel que la personne le verra (simulateur de développement, journal). */
  readonly preview: string;
};

export const TEMPLATE_NAMES = {
  reminder: "rappel_kpoda",
  invitation: "invitation_destinataire",
  support: "reponse_support",
} as const;

/** Textes à soumettre à Meta (catégorie « Utilitaire », langue « Français »). */
export const TEMPLATE_DEFINITIONS = {
  [TEMPLATE_NAMES.reminder]: {
    category: "UTILITY",
    body: "Bonjour 👋 Kpoda a un message pour vous : {{1}}.\n\nTouchez « Voir le message » pour le lire.",
    example: ["une facture arrive bientôt à échéance"],
    buttons: ["Voir le message"],
  },
  [TEMPLATE_NAMES.invitation]: {
    category: "UTILITY",
    body:
      "Bonjour 👋 {{1}} vous a ajouté sur Kpoda pour recevoir les rappels de ses factures (électricité, eau, loyer…).\n\n" +
      "Kpoda ne vous demandera jamais d'argent ni de code.\n\nAcceptez-vous de recevoir ces rappels ?",
    example: ["Awa"],
    buttons: ["Accepter", "Refuser"],
  },
  [TEMPLATE_NAMES.support]: {
    category: "UTILITY",
    body: "Bonjour 👋 Le service client de Kpoda a répondu à votre demande.\n\nTouchez « Voir la réponse » pour la lire.",
    example: [],
    buttons: ["Voir la réponse"],
  },
} as const;

/** Identifiant du bouton « Voir le message » : renvoie le texte complet de la notification. */
export const DETAIL_PAYLOAD = (notificationId: string) => `bot:detail:${notificationId}`;
export const DETAIL_PAYLOAD_PATTERN = /^bot:detail:([A-Za-z0-9_-]{1,64})$/;

/** Identifiant du bouton « Voir la réponse » : renvoie le texte complet de la réponse du service client. */
export const SUPPORT_REPLY_PAYLOAD = (messageId: string) => `support:reponse:${messageId}`;
export const SUPPORT_REPLY_PAYLOAD_PATTERN = /^support:reponse:([A-Za-z0-9_-]{1,64})$/;

const REMINDER_PHRASES: Readonly<Record<string, string>> = {
  monthly_summary: "votre résumé des factures du mois",
  new_due: "une nouvelle facture est arrivée",
  due_soon: "une facture arrive bientôt à échéance",
  due_today: "une facture arrive à échéance aujourd'hui",
  overdue: "une facture a dépassé sa date limite",
  settled: "une facture est réglée",
  expiring: "un abonnement arrive à son terme",
};

/** Une variable de modèle : une ligne, sans espaces multiples, 60 caractères au plus. */
export function templateParam(value: string): string {
  return value.replace(/[\t\r\n]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 60);
}

function render(body: string, params: readonly string[]): string {
  return body.replace(/\{\{(\d)\}\}/g, (_m, i: string) => params[Number(i) - 1] ?? "");
}

export function reminderTemplate(input: { notificationId: string; eventType: string; ownerName: string | null; toContact: boolean }): TemplateMessage {
  const phrase = REMINDER_PHRASES[input.eventType] ?? "un rappel de factures";
  const param = templateParam(input.toContact ? `${phrase} (factures de ${input.ownerName ?? "votre proche"})` : phrase);
  const definition = TEMPLATE_DEFINITIONS[TEMPLATE_NAMES.reminder];
  return {
    name: TEMPLATE_NAMES.reminder,
    language: "fr",
    params: [param],
    quickReplies: [{ payload: DETAIL_PAYLOAD(input.notificationId), title: definition.buttons[0] }],
    preview: render(definition.body, [param]),
  };
}

/** Réponse du service client hors de la fenêtre de 24 h. */
export function supportReplyTemplate(messageId: string): TemplateMessage {
  const definition = TEMPLATE_DEFINITIONS[TEMPLATE_NAMES.support];
  return {
    name: TEMPLATE_NAMES.support,
    language: "fr",
    params: [],
    quickReplies: [{ payload: SUPPORT_REPLY_PAYLOAD(messageId), title: definition.buttons[0] }],
    preview: definition.body,
  };
}

export function invitationTemplate(input: { contactId: string; inviterName: string | null }): TemplateMessage {
  const param = templateParam(input.inviterName ?? "Un de vos proches");
  const definition = TEMPLATE_DEFINITIONS[TEMPLATE_NAMES.invitation];
  return {
    name: TEMPLATE_NAMES.invitation,
    language: "fr",
    params: [param],
    quickReplies: [
      { payload: `contact_invite:oui:${input.contactId}`, title: definition.buttons[0] },
      { payload: `contact_invite:non:${input.contactId}`, title: definition.buttons[1] },
    ],
    preview: render(definition.body, [param]),
  };
}
