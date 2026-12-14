/**
 * Service client : contrats du noyau (documentation/back-office.md, section 4).
 * Le noyau ne connaît ni Prisma, ni WhatsApp, ni Brevo : tout est injecté.
 */
import type { Tracker } from "../analytics";
import type { BotButton, BotSessionStore } from "../bot/types";
import type { TemplateMessage } from "../notifications/templates";
import type { AuditStore, RateLimitStore, StaffRole } from "../security";

export const TICKET_STATUSES = ["open", "pending_user", "resolved"] as const;
/** open : l'équipe doit répondre ; pending_user : le client doit répondre ; resolved : terminé. */
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ["high", "normal", "low"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export const isTicketPriority = (value: unknown): value is TicketPriority =>
  typeof value === "string" && (TICKET_PRIORITIES as readonly string[]).includes(value);

export type TicketRow = {
  readonly id: string;
  readonly userId: string | null;
  /** whatsapp, web, email : par où la demande est arrivée. */
  readonly channel: string;
  readonly status: TicketStatus;
  readonly priority: TicketPriority;
  readonly category: string | null;
  readonly subject: string | null;
  readonly firstMessage: string | null;
  readonly assigneeId: string | null;
  readonly assigneeName: string | null;
  readonly createdAt: Date;
  readonly waitingSince: Date | null;
  readonly firstResponseAt: Date | null;
  readonly resolvedAt: Date | null;
  readonly csat: number | null;
  readonly customerName: string | null;
};

/** Coordonnées en clair, pour l'envoi seulement : jamais renvoyées à l'écran. */
export type TicketCustomer = {
  readonly id: string;
  readonly phone: string | null;
  readonly phoneHash: string | null;
  readonly email: string | null;
};

export type TicketPatch = {
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: string;
  assigneeId?: string | null;
  waitingSince?: Date | null;
  slaAlertedAt?: Date | null;
  firstResponseAt?: Date;
  resolvedAt?: Date | null;
  csat?: number | null;
};

export type SupportMessageRow = {
  readonly id: string;
  readonly direction: string;
  readonly author: string;
  readonly staffName: string | null;
  readonly kind: string;
  readonly body: string | null;
  readonly status: string | null;
  readonly createdAt: Date;
};

export type NewSupportMessage = {
  readonly ticketId: string;
  readonly userId: string | null;
  /** Renseignée pour un échange WhatsApp : il apparaît dans la conversation du numéro. */
  readonly phoneHash: string | null;
  readonly direction: "in" | "out";
  readonly author: "user" | "staff" | "bot";
  readonly staffId: string | null;
  readonly kind: string;
  readonly body: string;
  readonly status: string | null;
  readonly createdAt: Date;
};

export type InboxView = "open" | "mine" | "pending" | "resolved";
export type InboxCounts = { readonly open: number; readonly mine: number; readonly pending: number };
export type TicketMetricRow = Pick<TicketRow, "createdAt" | "firstResponseAt" | "resolvedAt" | "csat" | "category">;
export type Assignee = { readonly id: string; readonly name: string; readonly role: StaffRole };
export type CannedResponse = { readonly id: string; readonly title: string; readonly text: string };

export interface SupportStore {
  create(data: { userId: string; channel: "web" | "whatsapp"; category: string; subject: string; firstMessage: string; now: Date }): Promise<string>;
  list(view: InboxView, staffId: string, limit: number): Promise<TicketRow[]>;
  counts(staffId: string): Promise<InboxCounts>;
  metrics(since: Date): Promise<TicketMetricRow[]>;
  find(id: string): Promise<{ ticket: TicketRow; customer: TicketCustomer | null } | null>;
  update(id: string, patch: TicketPatch): Promise<void>;

  /** Échanges de la demande, plus la conversation WhatsApp du numéro (`phoneHash`) ; du plus ancien au plus récent. */
  messages(input: { ticketId: string; phoneHash: string | null; limit: number }): Promise<SupportMessageRow[]>;
  addMessage(data: NewSupportMessage): Promise<string>;
  /** Résultat de l'envoi d'une réponse. */
  markMessage(id: string, result: { status: string; kind?: string; waMessageId?: string }): Promise<void>;
  /** Réponse de l'équipe destinée à ce numéro (bouton « Voir la réponse »). */
  staffReplyFor(messageId: string, phoneHash: string): Promise<string | null>;

  notes(ticketId: string): Promise<Array<{ id: string; staffName: string | null; text: string; createdAt: Date }>>;
  addNote(data: { ticketId: string; staffId: string; text: string; createdAt: Date }): Promise<void>;

  /** Membres actifs de l'équipe. */
  staff(): Promise<Assignee[]>;

  canned(): Promise<CannedResponse[]>;
  saveCanned(data: { id: string | null; title: string; text: string }): Promise<void>;
  deleteCanned(id: string): Promise<void>;

  // ─── Côté client ───
  customerTickets(userId: string, limit: number): Promise<TicketRow[]>;
  /** Dernière demande WhatsApp non terminée de ce compte. */
  openWhatsAppTicket(userId: string): Promise<TicketRow | null>;

  // ─── Surveillance ───
  /** Demandes ouvertes dont le client attend depuis avant `before`, sans alerte déjà envoyée. */
  overdue(before: Date): Promise<Array<{ id: string; waitingSince: Date }>>;
  markAlerted(ids: readonly string[], now: Date): Promise<void>;
}

/** Envois possibles. `whatsapp` vaut null quand WhatsApp est en pause. */
export type SupportSenders = {
  readonly whatsapp: {
    sendText(to: string, body: string): Promise<string | undefined>;
    sendButtons(to: string, body: string, buttons: readonly BotButton[]): Promise<string | undefined>;
    sendTemplate(to: string, template: TemplateMessage): Promise<string | undefined>;
  } | null;
  /** Réponse du service client par email ; `text` : écrit par l'équipe. */
  emailReply(to: string, message: { subject: string; text: string }): Promise<void>;
};

export type SupportDeps = {
  readonly store: SupportStore;
  readonly senders: SupportSenders;
  readonly sessions: Pick<BotSessionStore, "handOver" | "release" | "windowOpen">;
  readonly rateLimits: RateLimitStore;
  readonly audit: AuditStore;
  readonly analytics: Tracker;
  readonly now?: () => Date;
  /** Réponse partie : prévient tout de suite la personne sur ses appareils. Absent : personne. */
  readonly announce?: (news: { kind: "support_reply"; userId: string; ticketId: string }) => void;
};

export const supportNow = (deps: Pick<SupportDeps, "now">): Date => deps.now?.() ?? new Date();
