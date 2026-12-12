/**
 * Côté client du service client : ouvrir une demande, suivre la réponse sur la page Aide,
 * répondre, dire si l'on est satisfait. Chacun n'atteint que ses propres demandes.
 */
import { track } from "../analytics";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { enforce } from "../security";
import { SUPPORT_CATEGORIES, SUPPORT_MESSAGE_MAX, SUPPORT_MESSAGE_MIN, type SupportCategory } from "./categories";
import { cleanMessage, readableMessage, storedText } from "./messages";
import { type SupportDeps, supportNow, type TicketRow, type TicketStatus } from "./types";

type CustomerDeps = Pick<SupportDeps, "store" | "rateLimits" | "analytics" | "now">;

/** Demandes montrées sur la page Aide, et échanges montrés pour chacune. */
const CUSTOMER_TICKETS = 5;
const CUSTOMER_MESSAGES = 30;

/** Ouvre une demande depuis la page Aide (le bot a son propre parcours : src/core/bot/account-flows.ts). */
export async function openTicketFromSite(deps: CustomerDeps, input: { userId: string; category: string; message: string }): Promise<string> {
  const now = supportNow(deps);
  if (!Object.hasOwn(SUPPORT_CATEGORIES, input.category)) throw new ValidationError("Choisissez le sujet de votre demande.", "category");
  const category = input.category as SupportCategory;
  const message = cleanMessage(input.message);
  if (message.length < SUPPORT_MESSAGE_MIN) {
    throw new ValidationError(`Décrivez votre demande en quelques mots (${SUPPORT_MESSAGE_MIN} caractères au moins).`, "message");
  }
  if (message.length > SUPPORT_MESSAGE_MAX) throw new ValidationError(`${SUPPORT_MESSAGE_MAX} caractères au plus.`, "message");
  await enforce(deps.rateLimits, [["supportTicketPerUserDay", input.userId]], now);
  const id = await deps.store.create({ userId: input.userId, channel: "web", category, subject: SUPPORT_CATEGORIES[category], firstMessage: message, now });
  await track(deps.analytics, "support.contacted", { category, via: "web" }, { source: "web", userId: input.userId, now });
  return id;
}

export type CustomerTicket = {
  readonly id: string;
  readonly subject: string;
  readonly status: TicketStatus;
  readonly createdAt: Date;
  readonly csat: number | null;
  /** Question posée, puis échanges avec l'équipe (jamais les notes internes, ni les envois en échec). */
  readonly messages: ReadonlyArray<{ readonly id: string; readonly from: "me" | "team"; readonly text: string; readonly createdAt: Date }>;
};

export async function myTickets(deps: Pick<SupportDeps, "store">, userId: string): Promise<CustomerTicket[]> {
  const tickets = await deps.store.customerTickets(userId, CUSTOMER_TICKETS);
  return Promise.all(
    tickets.map(async (ticket) => {
      const rows = await deps.store.messages({ ticketId: ticket.id, phoneHash: null, limit: CUSTOMER_MESSAGES });
      const question = ticket.firstMessage ? [{ id: `${ticket.id}-question`, from: "me" as const, text: ticket.firstMessage, createdAt: ticket.createdAt }] : [];
      const exchanges = rows
        .filter((m) => (m.author === "staff" || m.author === "user") && m.status !== "failed" && m.status !== "queued")
        .map((m) => ({
          id: m.id,
          from: m.author === "user" ? ("me" as const) : ("team" as const),
          text: readableMessage(m.kind, m.body).text,
          createdAt: m.createdAt,
        }));
      return {
        id: ticket.id,
        subject: ticket.subject ?? "Votre demande",
        status: ticket.status,
        createdAt: ticket.createdAt,
        csat: ticket.csat,
        messages: [...question, ...exchanges],
      };
    }),
  );
}

async function ownTicket(deps: Pick<SupportDeps, "store">, userId: string, ticketId: string): Promise<TicketRow> {
  const found = await deps.store.find(ticketId);
  if (!found || found.ticket.userId !== userId) throw new NotFoundError(`demande ${ticketId}`);
  return found.ticket;
}

/** Le client attend de nouveau : la demande revient dans « À traiter » (et se rouvre si elle était terminée). */
async function markWaiting(deps: Pick<SupportDeps, "store">, ticket: TicketRow, now: Date): Promise<void> {
  if (ticket.status === "open" && ticket.waitingSince) return;
  await deps.store.update(ticket.id, { status: "open", waitingSince: now, slaAlertedAt: null, resolvedAt: null });
}

/** Suite donnée par le client sur la page Aide. */
export async function replyFromSite(deps: CustomerDeps, input: { userId: string; ticketId: string; message: string }): Promise<void> {
  const now = supportNow(deps);
  const message = cleanMessage(input.message);
  if (message.length < 2) throw new ValidationError("Écrivez votre message.", "message");
  if (message.length > SUPPORT_MESSAGE_MAX) throw new ValidationError(`${SUPPORT_MESSAGE_MAX} caractères au plus.`, "message");
  const ticket = await ownTicket(deps, input.userId, input.ticketId);
  await enforce(deps.rateLimits, [["supportReplyPerUserHour", input.userId]], now);
  await deps.store.addMessage({
    ticketId: ticket.id,
    userId: input.userId,
    phoneHash: null,
    direction: "in",
    author: "user",
    staffId: null,
    kind: "web",
    body: storedText(message),
    status: null,
    createdAt: now,
  });
  await markWaiting(deps, ticket, now);
}

/**
 * Message WhatsApp reçu pendant que l'équipe a la main : rattaché à la demande en cours.
 * Renvoie son identifiant, ou null s'il n'y en a pas.
 */
export async function whatsAppMessageReceived(deps: Pick<SupportDeps, "store" | "now">, userId: string): Promise<string | null> {
  const ticket = await deps.store.openWhatsAppTicket(userId);
  if (!ticket) return null;
  await markWaiting(deps, ticket, supportNow(deps));
  return ticket.id;
}

/** 👍 / 👎 une fois la demande résolue (bouton WhatsApp ou page Aide). La personne peut changer d'avis. */
export async function rateTicket(deps: Pick<SupportDeps, "store">, input: { userId: string; ticketId: string; satisfied: boolean }): Promise<void> {
  const ticket = await ownTicket(deps, input.userId, input.ticketId);
  if (ticket.status !== "resolved") throw new ConflictError("Cette demande est encore en cours.", `demande ${ticket.id} non résolue`);
  await deps.store.update(ticket.id, { csat: input.satisfied ? 5 : 1 });
}

/** [Voir la réponse] : texte d'une réponse envoyée hors fenêtre de 24 h, pour son seul destinataire. */
export async function supportReplyText(deps: Pick<SupportDeps, "store">, input: { messageId: string; phoneHash: string }): Promise<string | null> {
  const body = await deps.store.staffReplyFor(input.messageId, input.phoneHash);
  return body ? readableMessage("text", body).text : null;
}
