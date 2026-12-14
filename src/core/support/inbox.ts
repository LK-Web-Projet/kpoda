/**
 * Boîte de réception du service client (documentation/back-office.md, 4.2 et 4.3).
 *
 * - Répondre : par le canal de la demande. WhatsApp dans la fenêtre de 24 h ; au-delà, un modèle
 *   validé par Meta avec [Voir la réponse] ; sinon l'email vérifié ; à défaut, la réponse
 *   attend le client sur la page Aide. Si un envoi échoue, le suivant est essayé.
 * - Répondre sur WhatsApp met le bot en pause (48 h au plus) : la suite de la conversation
 *   arrive ici. Résoudre rend la main au bot et demande au client s'il est satisfait.
 * - Chaque ouverture, réponse, note et changement est journalisé, sans son contenu.
 * - Le numéro et l'adresse du client ne quittent jamais ce module (la fiche les montre masqués).
 */
import { track } from "../analytics";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { supportReplyTemplate } from "../notifications/templates";
import { can, consume, enforce, recordAudit } from "../security";
import { assertCan, type StaffActor } from "../staff/team";
import type { StaffRequestContext } from "../staff/types";
import { isTicketCategory, SUPPORT_REPLY_MAX, TICKET_CATEGORIES, type TicketCategory } from "./categories";
import { cleanMessage, readableMessage, type ReadableMessage, storedText } from "./messages";
import { SUPPORT_TEXTS } from "./texts";
import {
  type Assignee,
  type CannedResponse,
  type InboxCounts,
  type InboxView,
  isTicketPriority,
  type SupportDeps,
  type SupportMessageRow,
  supportNow,
  type TicketCustomer,
  type TicketMetricRow,
  type TicketPatch,
  type TicketPriority,
  type TicketRow,
} from "./types";

type Context = Pick<StaffRequestContext, "ipHash">;

/** Après une réponse de l'équipe, le bot se tait au plus 48 h (comme après « Parler à un conseiller »). */
export const STAFF_HANDOVER_MS = 48 * 3600_000;
const METRICS_WINDOW_MS = 30 * 24 * 3600_000;
export const INBOX_LIMIT = 100;
export const CONVERSATION_LIMIT = 60;

// ─── Liste ───

export type InboxItem = Omit<TicketRow, "firstMessage"> & { readonly preview: string };

export type InboxMetrics = {
  readonly received: number;
  /** Médianes, en minutes (null : aucune donnée). */
  readonly firstResponseMinutes: number | null;
  readonly resolutionMinutes: number | null;
  /** Part de clients satisfaits parmi ceux qui ont répondu, en %. */
  readonly satisfaction: number | null;
  readonly ratings: number;
  /** Sujets les plus fréquents d'abord : une hausse signale un problème à corriger. */
  readonly categories: ReadonlyArray<{ readonly category: TicketCategory; readonly count: number }>;
};

export type Inbox = { readonly items: readonly InboxItem[]; readonly counts: InboxCounts; readonly metrics: InboxMetrics };

const PRIORITY_RANK: Record<TicketPriority, number> = { high: 0, normal: 1, low: 2 };
const PREVIEW_MAX = 140;

function preview(text: string | null): string {
  const line = (text ?? "").replace(/\s+/g, " ").trim();
  return line.length <= PREVIEW_MAX ? line : `${line.slice(0, PREVIEW_MAX - 1)}…`;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2);
}

const minutesBetween = (from: Date, to: Date) => Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));

export function inboxMetrics(rows: readonly TicketMetricRow[]): InboxMetrics {
  const rated = rows.filter((r) => r.csat !== null);
  const byCategory = new Map<TicketCategory, number>();
  for (const row of rows) {
    const category = isTicketCategory(row.category) ? row.category : "other";
    byCategory.set(category, (byCategory.get(category) ?? 0) + 1);
  }
  return {
    received: rows.length,
    firstResponseMinutes: median(rows.flatMap((r) => (r.firstResponseAt ? [minutesBetween(r.createdAt, r.firstResponseAt)] : []))),
    resolutionMinutes: median(rows.flatMap((r) => (r.resolvedAt ? [minutesBetween(r.createdAt, r.resolvedAt)] : []))),
    satisfaction: rated.length > 0 ? Math.round((100 * rated.filter((r) => (r.csat ?? 0) >= 4).length) / rated.length) : null,
    ratings: rated.length,
    categories: [...byCategory].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
  };
}

export async function getInbox(deps: SupportDeps, actor: StaffActor, input: { view: InboxView }): Promise<Inbox> {
  assertCan(actor, "support.inbox");
  const [rows, counts, metricRows] = await Promise.all([
    deps.store.list(input.view, actor.id, INBOX_LIMIT),
    deps.store.counts(actor.id),
    deps.store.metrics(new Date(supportNow(deps).getTime() - METRICS_WINDOW_MS)),
  ]);
  const items = rows.map(({ firstMessage, ...row }) => ({ ...row, preview: preview(firstMessage) }));
  // À traiter : urgentes d'abord, puis celles qui attendent depuis le plus longtemps.
  if (input.view === "open" || input.view === "mine") {
    const waiting = (t: InboxItem) => (t.waitingSince ?? t.createdAt).getTime();
    items.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || waiting(a) - waiting(b));
  }
  return { items, counts, metrics: inboxMetrics(metricRows) };
}

// ─── Une demande ───

/** Par où partira la réponse. `site` : le client la lira sur la page Aide. */
export type ReplyRoute = "whatsapp" | "whatsapp_template" | "email" | "site";

export type ConversationMessage = ReadableMessage & Omit<SupportMessageRow, "body">;

export type TicketView = {
  readonly ticket: TicketRow;
  readonly messages: readonly ConversationMessage[];
  readonly notes: ReadonlyArray<{ id: string; staffName: string | null; text: string; createdAt: Date }>;
  /** Null : plus personne à qui répondre (compte supprimé). */
  readonly route: ReplyRoute | null;
  readonly assignees: readonly Assignee[];
  readonly canned: readonly CannedResponse[];
};

async function requireTicket(deps: Pick<SupportDeps, "store">, id: string) {
  const found = await deps.store.find(id);
  if (!found) throw new NotFoundError(`demande ${id}`);
  return found;
}

/** Moyens de répondre, du meilleur au moins bon. `site` seulement s'il n'y en a aucun autre. */
async function replyRoutes(deps: SupportDeps, ticket: TicketRow, customer: TicketCustomer | null, now: Date): Promise<ReplyRoute[]> {
  if (!customer) return [];
  const email: ReplyRoute[] = customer.email ? ["email"] : [];
  let whatsapp: ReplyRoute[] = [];
  if (deps.senders.whatsapp && customer.phone && customer.phoneHash) {
    whatsapp = (await deps.sessions.windowOpen(customer.phoneHash, now)) ? ["whatsapp"] : ["whatsapp_template"];
  }
  const routes = ticket.channel === "whatsapp" ? [...whatsapp, ...email] : [...email, ...whatsapp];
  return routes.length > 0 ? routes : ["site"];
}

async function auditTicket(
  deps: SupportDeps,
  actor: StaffActor,
  action: "ticket.view" | "ticket.reply" | "ticket.update" | "ticket.note",
  ticketId: string,
  context: Context,
  metadata: Record<string, unknown> | null = null,
): Promise<void> {
  await recordAudit(deps.audit, { action, actorType: "staff", actorId: actor.id, targetType: "ticket", targetId: ticketId, ipHash: context.ipHash, metadata });
}

const supportStaff = async (deps: Pick<SupportDeps, "store">) => (await deps.store.staff()).filter((s) => can(s.role, "support.inbox"));

export async function getTicket(deps: SupportDeps, actor: StaffActor, input: { ticketId: string }, context: Context): Promise<TicketView> {
  assertCan(actor, "support.inbox");
  const { ticket, customer } = await requireTicket(deps, input.ticketId);
  await auditTicket(deps, actor, "ticket.view", ticket.id, context);
  const [messages, notes, routes, assignees, canned] = await Promise.all([
    deps.store.messages({
      ticketId: ticket.id,
      phoneHash: ticket.channel === "whatsapp" ? (customer?.phoneHash ?? null) : null,
      limit: CONVERSATION_LIMIT,
    }),
    deps.store.notes(ticket.id),
    replyRoutes(deps, ticket, customer, supportNow(deps)),
    supportStaff(deps),
    deps.store.canned(),
  ]);
  return {
    ticket,
    messages: messages.map(({ body, ...message }) => ({ ...message, ...readableMessage(message.kind, body) })),
    notes,
    route: routes[0] ?? null,
    assignees,
    canned,
  };
}

// ─── Répondre ───

function parseText(value: string, max: number, field: string, empty: string): string {
  const text = cleanMessage(value);
  if (text.length < 2) throw new ValidationError(empty, field);
  if (text.length > max) throw new ValidationError(`${max} caractères au plus.`, field);
  return text;
}

async function send(
  deps: SupportDeps,
  route: ReplyRoute,
  customer: TicketCustomer,
  message: { id: string; subject: string; text: string },
  now: Date,
): Promise<string | undefined> {
  const { whatsapp, emailReply } = deps.senders;
  switch (route) {
    case "whatsapp":
      return whatsapp!.sendText(customer.phone!, message.text);
    case "whatsapp_template":
      // Modèle payant : même plafond par compte que les rappels.
      if (!(await consume(deps.rateLimits, "waTemplatePerUserDay", customer.id, now)).allowed) throw new Error("plafond de modèles WhatsApp atteint");
      return whatsapp!.sendTemplate(customer.phone!, supportReplyTemplate(message.id));
    case "email":
      await emailReply(customer.email!, { subject: message.subject, text: message.text });
      return undefined;
    case "site":
      return undefined;
  }
}

const MESSAGE_KIND: Record<ReplyRoute, string> = { whatsapp: "text", whatsapp_template: "template", email: "email", site: "web" };
const isWhatsApp = (route: ReplyRoute) => route === "whatsapp" || route === "whatsapp_template";

export async function replyToTicket(
  deps: SupportDeps,
  actor: StaffActor,
  input: { ticketId: string; text: string },
  context: Context,
): Promise<{ via: ReplyRoute }> {
  assertCan(actor, "support.inbox");
  const now = supportNow(deps);
  const text = parseText(input.text, SUPPORT_REPLY_MAX, "text", "Écrivez votre réponse.");
  const { ticket, customer } = await requireTicket(deps, input.ticketId);
  const routes = await replyRoutes(deps, ticket, customer, now);
  if (!customer || routes.length === 0) {
    throw new ConflictError("Ce compte a été supprimé : il n'y a plus personne à qui répondre.", `demande ${ticket.id} sans client`);
  }
  await enforce(deps.rateLimits, [["staffReplyPerStaffHour", actor.id]], now);

  // Enregistrée d'abord : une réponse qui n'est pas partie reste visible, marquée « Échec ».
  const messageId = await deps.store.addMessage({
    ticketId: ticket.id,
    userId: customer.id,
    phoneHash: routes.some(isWhatsApp) ? customer.phoneHash : null,
    direction: "out",
    author: "staff",
    staffId: actor.id,
    kind: MESSAGE_KIND[routes[0]!],
    body: storedText(text),
    status: "queued",
    createdAt: now,
  });

  let via: ReplyRoute | null = null;
  for (const route of routes) {
    let waMessageId: string | undefined;
    try {
      waMessageId = await send(deps, route, customer, { id: messageId, subject: ticket.subject ?? "Votre demande", text }, now);
    } catch {
      continue; // canal en panne ou refusé : on essaie le suivant
    }
    // Hors du try : une panne de la base après l'envoi ne doit pas renvoyer la réponse par un autre canal.
    await deps.store.markMessage(messageId, { status: "sent", kind: MESSAGE_KIND[route], ...(waMessageId ? { waMessageId } : {}) });
    via = route;
    break;
  }
  if (!via) {
    await deps.store.markMessage(messageId, { status: "failed" });
    await auditTicket(deps, actor, "ticket.reply", ticket.id, context, { sent: false });
    throw new ConflictError("Votre réponse n'est pas partie : l'envoi a été refusé. Réessayez dans un instant.", `envoi refusé, demande ${ticket.id}`);
  }

  await deps.store.update(ticket.id, {
    status: "pending_user",
    waitingSince: null,
    slaAlertedAt: null,
    resolvedAt: null,
    ...(ticket.firstResponseAt ? {} : { firstResponseAt: now }),
    ...(ticket.assigneeId ? {} : { assigneeId: actor.id }),
  });
  // La suite de la conversation WhatsApp arrive ici, pas au bot.
  if (isWhatsApp(via)) await deps.sessions.handOver(customer.phoneHash!, new Date(now.getTime() + STAFF_HANDOVER_MS));
  await auditTicket(deps, actor, "ticket.reply", ticket.id, context, { sent: true, via });
  // En plus du message : la notification ouvre la page Aide, où se lit toute la conversation.
  deps.announce?.({ kind: "support_reply", userId: customer.id, ticketId: ticket.id });
  return { via };
}

// ─── Résoudre, rouvrir ───

export const csatPayload = (answer: "oui" | "non", ticketId: string) => `support:csat:${answer}:${ticketId}`;
export const CSAT_PATTERN = /^support:csat:(oui|non):([a-z0-9]{10,40})$/;

/** Terminée : le bot reprend la main, et le client dit s'il est satisfait (WhatsApp : seulement dans la fenêtre de 24 h). */
export async function resolveTicket(deps: SupportDeps, actor: StaffActor, input: { ticketId: string }, context: Context): Promise<{ asked: boolean }> {
  assertCan(actor, "support.inbox");
  const now = supportNow(deps);
  const { ticket, customer } = await requireTicket(deps, input.ticketId);
  if (ticket.status === "resolved") return { asked: false };

  await deps.store.update(ticket.id, {
    status: "resolved",
    resolvedAt: now,
    waitingSince: null,
    ...(ticket.assigneeId ? {} : { assigneeId: actor.id }),
  });
  // Une demande du site a pu recevoir une réponse par WhatsApp : la main est rendue dans tous les cas.
  if (customer?.phoneHash) await deps.sessions.release(customer.phoneHash);
  const asked = customer && ticket.channel === "whatsapp" ? await askSatisfaction(deps, ticket, customer, now) : false;

  await auditTicket(deps, actor, "ticket.update", ticket.id, context, { status: "resolved" });
  await track(
    deps.analytics,
    "support.ticket_closed",
    { category: isTicketCategory(ticket.category) ? ticket.category : "other", minutesToResolve: minutesBetween(ticket.createdAt, now) },
    { source: "admin", userId: customer?.id ?? null, now },
  );
  return { asked };
}

async function askSatisfaction(deps: SupportDeps, ticket: TicketRow, customer: TicketCustomer, now: Date): Promise<boolean> {
  const { whatsapp } = deps.senders;
  if (!whatsapp || !customer.phone || !customer.phoneHash || !(await deps.sessions.windowOpen(customer.phoneHash, now))) return false;
  let waMessageId: string | undefined;
  try {
    waMessageId = await whatsapp.sendButtons(customer.phone, SUPPORT_TEXTS.csatQuestion, [
      { id: csatPayload("oui", ticket.id), title: "👍 Oui" },
      { id: csatPayload("non", ticket.id), title: "👎 Non" },
    ]);
  } catch {
    return false; // la demande est résolue même si la question n'est pas partie
  }
  const id = await deps.store.addMessage({
    ticketId: ticket.id,
    userId: customer.id,
    phoneHash: customer.phoneHash,
    direction: "out",
    author: "bot",
    staffId: null,
    kind: "interactive",
    body: storedText(SUPPORT_TEXTS.csatQuestion),
    status: "sent",
    createdAt: now,
  });
  if (waMessageId) await deps.store.markMessage(id, { status: "sent", waMessageId });
  return true;
}

export async function reopenTicket(deps: SupportDeps, actor: StaffActor, input: { ticketId: string }, context: Context): Promise<void> {
  assertCan(actor, "support.inbox");
  const { ticket } = await requireTicket(deps, input.ticketId);
  if (ticket.status !== "resolved") return;
  await deps.store.update(ticket.id, { status: "open", resolvedAt: null, waitingSince: supportNow(deps), slaAlertedAt: null });
  await auditTicket(deps, actor, "ticket.update", ticket.id, context, { status: "open" });
}

// ─── Classer, attribuer, annoter ───

export async function updateTicket(
  deps: SupportDeps,
  actor: StaffActor,
  input: { ticketId: string; category?: string; priority?: string; assigneeId?: string | null },
  context: Context,
): Promise<void> {
  assertCan(actor, "support.inbox");
  const { ticket } = await requireTicket(deps, input.ticketId);
  const patch: TicketPatch = {};
  if (input.category !== undefined && input.category !== ticket.category) {
    if (!isTicketCategory(input.category)) throw new ValidationError("Sujet inconnu.", "category");
    patch.category = input.category;
  }
  if (input.priority !== undefined && input.priority !== ticket.priority) {
    if (!isTicketPriority(input.priority)) throw new ValidationError("Priorité inconnue.", "priority");
    patch.priority = input.priority;
  }
  if (input.assigneeId !== undefined && input.assigneeId !== ticket.assigneeId) {
    if (input.assigneeId !== null && !(await supportStaff(deps)).some((s) => s.id === input.assigneeId)) {
      throw new ValidationError("Cette personne ne peut pas traiter les demandes.", "assigneeId");
    }
    patch.assigneeId = input.assigneeId;
  }
  if (Object.keys(patch).length === 0) return;
  await deps.store.update(ticket.id, patch);
  await auditTicket(deps, actor, "ticket.update", ticket.id, context, { ...patch });
}

export async function addTicketNote(deps: SupportDeps, actor: StaffActor, input: { ticketId: string; text: string }, context: Context): Promise<void> {
  assertCan(actor, "support.inbox");
  const text = parseText(input.text, SUPPORT_REPLY_MAX, "text", "Écrivez votre note.");
  const { ticket } = await requireTicket(deps, input.ticketId);
  await deps.store.addNote({ ticketId: ticket.id, staffId: actor.id, text, createdAt: supportNow(deps) });
  await auditTicket(deps, actor, "ticket.note", ticket.id, context);
}

/** Libellé d'un sujet, pour l'écran. */
export const categoryLabel = (category: string | null): string => (isTicketCategory(category) ? TICKET_CATEGORIES[category] : TICKET_CATEGORIES.other);
