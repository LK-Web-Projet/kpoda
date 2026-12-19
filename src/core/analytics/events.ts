/**
 * Plan de suivi typé (documentation/donnees-et-ia.md, section 5.1).
 *
 * Seuls les événements déclarés ici, avec des propriétés valides, sont enregistrés :
 * les données restent propres et exploitables. Les propriétés ne contiennent JAMAIS de donnée
 * personnelle (numéro, nom, référence d'abonné) : la personne n'apparaît que sous son
 * pseudonyme (subjectId). Ajouter un événement = une ligne ici, rien d'autre.
 *
 * Schémas STRICTS : une propriété non déclarée est refusée (et non retirée en silence),
 * pour qu'une donnée personnelle ajoutée par erreur soit vue dès les tests.
 */
import { z } from "zod";

const via = z.enum(["web", "whatsapp"]);
const provider = z.string().regex(/^[A-Z][A-Z0-9_]{1,19}$/);
const kind = z.enum(["BILLS", "SUBSCRIPTION", "PREPAID", "MANUAL"]);
const syncOutcome = z.enum(["ok", "unavailable", "format_error", "invalid", "cached"]);
const amount = z.number().int().min(0).nullable();

export const ANALYTICS_EVENTS = {
  // Comptes
  "user.signed_up": z.strictObject({ channel: via, method: z.enum(["google", "email", "whatsapp"]) }),
  "user.onboarded": z.strictObject({
    phoneVerified: z.boolean(),
    services: z.number().int().min(0),
    reminderDay: z.number().int().min(1).max(28),
    reminderHour: z.number().int().min(0).max(23),
    profileAnswers: z.number().int().min(0).max(3),
  }),
  "settings.updated": z.strictObject({ section: z.enum(["reminders", "profile", "consents", "channels", "email", "push"]), via }),
  "support.contacted": z.strictObject({ category: z.string().max(40), via }),
  "support.ticket_closed": z.strictObject({ category: z.string().max(40), minutesToResolve: z.number().int().min(0) }),
  "support.rated": z.strictObject({ satisfied: z.boolean(), via }),
  "account.deleted": z.strictObject({ services: z.number().int().min(0), days: z.number().int().min(0) }),

  // Services
  "service.previewed": z.strictObject({ provider, outcome: syncOutcome, dues: z.number().int().min(0) }),
  "service.added": z.strictObject({ provider, kind, via, shared: z.boolean(), dues: z.number().int().min(0) }),
  "service.refreshed": z.strictObject({ provider, via, outcome: syncOutcome }),
  "service.updated": z.strictObject({ provider, renamed: z.boolean(), muted: z.boolean().nullable() }),
  "service.removed": z.strictObject({ provider, via, lastFollower: z.boolean() }),
  "service.holder_revealed": z.strictObject({ provider }),
  "summary.viewed": z.strictObject({ via, services: z.number().int().min(0), openDues: z.number().int().min(0) }),
  /** « M'envoyer mon résumé » : résumé envoyé tout de suite, à la demande de la personne. */
  "summary.requested": z.strictObject({ channel: z.enum(["email"]), openDues: z.number().int().min(0) }),
  /** Calendrier des échéances (site ou bot) : écart en mois avec le mois en cours. */
  "calendar.viewed": z.strictObject({ via, offset: z.number().int().min(-12).max(12) }),
  /** Fichier pour l'agenda du téléphone : nombre de dates mises dedans. */
  "calendar.exported": z.strictObject({ via, events: z.number().int().min(0) }),
  /** Page « Mes dépenses » ou récap d'un service : période choisie, filtre sur un service ou non. */
  "spending.viewed": z.strictObject({
    via,
    /** page : « Mes dépenses » ; service : récap sur la page d'un service. */
    place: z.enum(["page", "service"]),
    period: z.enum(["3m", "6m", "12m", "year"]),
    filtered: z.boolean(),
    services: z.number().int().min(0),
  }),

  // Synchronisation (tâche de fond)
  "sync.completed": z.strictObject({
    provider,
    trigger: z.enum(["schedule", "user_web", "user_whatsapp", "open_web", "open_whatsapp", "admin", "add"]),
    outcome: syncOutcome,
    durationMs: z.number().int().min(0),
    dues: z.number().int().min(0).nullable(),
  }),

  // Échéances
  "due.appeared": z.strictObject({ provider, amount, daysToDue: z.number().int().nullable() }),
  "due.partially_paid": z.strictObject({ provider, paid: amount }),
  "due.settled": z.strictObject({ provider, amount, daysLate: z.number().int().nullable(), by: z.enum(["api", "user"]) }),
  "due.reopened": z.strictObject({ provider }),
  "due.created": z.strictObject({ provider, amount, frequency: z.enum(["once", "monthly", "quarterly", "yearly"]) }),

  // Destinataires
  "contact.invited": z.strictObject({ via, channels: z.array(z.enum(["whatsapp", "email", "account"])).min(1).max(2) }),
  "contact.services_changed": z.strictObject({ via, all: z.boolean(), count: z.number().int().min(0).max(100) }),
  "contact.access_changed": z.strictObject({ via, open: z.boolean() }),
  "share.answered": z.strictObject({ via, accepted: z.boolean(), services: z.number().int().min(0).max(100) }),
  "share.left": z.strictObject({ via }),
  "contact.answered": z.strictObject({ accepted: z.boolean() }),
  "contact.stopped": z.strictObject({}),
  "contact.removed": z.strictObject({ status: z.enum(["PENDING", "ACTIVE", "DECLINED", "STOPPED"]) }),

  // Rappels et bot (étapes 7 et 8)
  "reminder.sent": z.strictObject({ type: z.string().max(40), channel: z.enum(["whatsapp", "email", "push"]).optional(), template: z.string().max(60).optional() }),
  "reminder.read": z.strictObject({ type: z.string().max(40), minutesToRead: z.number().int().min(0) }),
  "pay_link.clicked": z.strictObject({ provider, from: via }),
  "bot.intent": z.strictObject({ intent: z.string().max(40), via: z.enum(["button", "keyword", "fallback"]) }),
  "bot.not_understood": z.strictObject({ length: z.number().int().min(0) }),
} as const satisfies Record<string, z.ZodType>;

export type AnalyticsEventName = keyof typeof ANALYTICS_EVENTS;
export type AnalyticsProps<N extends AnalyticsEventName> = z.input<(typeof ANALYTICS_EVENTS)[N]>;
