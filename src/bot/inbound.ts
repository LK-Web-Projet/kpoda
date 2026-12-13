/**
 * Traitement des messages WhatsApp entrants (webhook et simulateur de développement).
 *
 * D'abord les messages techniques : connexion au site (étape 3), numéro relié au compte
 * (étape 6), réponse d'un proche à son invitation et « STOP » (étape 7). Tout le reste va
 * au bot (src/core/bot : menu, factures, ajout de service, inscription… ; étape 8).
 *
 * Étape 8, partie 3 : le webhook ENREGISTRE chaque message (contenu chiffré) et répond 200 tout
 * de suite ; le traitement suit juste après (after() de Next.js). Ce qui n'a pas pu être traité
 * (serveur arrêté, délai dépassé) est repris chaque minute par le worker (tâche « handle-inbound »).
 *
 * - idempotent : un même message (identifiant WhatsApp) n'est enregistré et traité qu'une fois ;
 * - minimal : le contenu des messages techniques (connexion, numéro, invitation, STOP) est effacé
 *   une fois traité ; seuls les échanges avec le bot restent (historique pour le conseiller, 12 mois) ;
 * - limité : 30 messages par minute et par numéro.
 */
import "server-only";
import {
  answerPhoneVerification,
  answerWhatsAppLogin,
  receivePhoneVerificationMessage,
  receiveWhatsAppLoginMessage,
} from "@/core/auth";
import { isDomainError, NotFoundError } from "@/core/errors";
import { DETAIL_PAYLOAD_PATTERN, notificationDetail, SUPPORT_REPLY_PAYLOAD_PATTERN } from "@/core/notifications";
import { track } from "@/core/analytics";
import { consume } from "@/core/security";
import { CSAT_PATTERN, rateTicket, SUPPORT_TEXTS, supportReplyText, whatsAppMessageReceived } from "@/core/support";
import { BOT_COPY, type BotInput, type BotReply, handleBotMessage, mainIntentOf, SERVICE_WINDOW_MS } from "@/core/bot";
import { answerContactInvitation, stopContact } from "@/core/use-cases";
import type { InboundMessage } from "@/channels/whatsapp/payload";
import type { WhatsAppSender } from "@/channels/whatsapp/client";
import { Prisma } from "@/generated/prisma/client";
import { phoneIndex } from "@/lib/crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { prismaNotificationStore } from "@/lib/stores/notifications";
import { authDeps } from "@/server/auth/deps";
import { botDeps } from "@/server/bot/deps";
import { serviceDeps } from "@/server/services/deps";
import { noticeCustomerWaiting, supportDeps } from "@/server/support/deps";

const LOGIN_BUTTON = /^wa_login:(oui|non):([a-z0-9]{10,40})$/;
const PHONE_BUTTON = /^phone_verify:(oui|non):([a-z0-9]{10,40})$/;
const INVITE_BUTTON = /^contact_invite:(oui|non):([a-z0-9]{10,40})$/;
/** « STOP », « Arrêt », « stop. » : plus aucun rappel d'aucun compte Kpoda. */
const STOP_WORDS = /^\s*(stop|arr[eê]t|arr[eê]ter)\s*[.!]*\s*$/iu;

export const BOT_TEXTS = {
  confirm: (device: string | null) =>
    `🔐 *Connexion à Kpoda*\n\nQuelqu'un demande à se connecter à votre compte depuis : *${device ?? "un appareil inconnu"}*.\n\nEst-ce bien vous ?`,
  confirmed: "✅ C'est fait ! Retournez sur Kpoda : vous êtes connecté.",
  refused: "👍 Connexion refusée : personne n'a accès à votre compte.\n\nNe transférez jamais un code Kpoda à quelqu'un d'autre.",
  expired: "⏳ Cette demande de connexion n'est plus valable.\n\nRetournez sur Kpoda et touchez à nouveau « Continuer avec WhatsApp ».",
  blocked: "Cette action n'est pas possible pour le moment. Contactez le service client si besoin.",
  phoneConfirm: (device: string | null) =>
    `📱 *Relier ce numéro à Kpoda*\n\nUne demande a été faite depuis : *${device ?? "un appareil inconnu"}*.\n\nVoulez-vous recevoir sur ce numéro les rappels de vos factures ?`,
  phoneConfirmed: "✅ C'est fait ! Ce numéro est relié à votre compte Kpoda. Vos rappels arriveront ici.\n\nRetournez sur le site pour continuer.",
  phoneRefused: "👍 Demande annulée : ce numéro n'est relié à aucun compte.",
  phoneExpired: "⏳ Cette demande n'est plus valable.\n\nRetournez sur Kpoda et touchez à nouveau « Vérifier sur WhatsApp ».",
  phoneTaken: "Ce numéro est déjà relié à un autre compte Kpoda.\n\nPour vous connecter à ce compte, utilisez « Continuer avec WhatsApp » sur le site.",
  phoneAlready: "✅ Ce numéro est déjà relié à votre compte Kpoda. Retournez sur le site pour continuer.",
  inviteAccepted: "✅ Merci ! Vous recevrez ici les rappels de factures de votre proche.\n\nPour ne plus les recevoir, écrivez STOP à tout moment.",
  inviteDeclined: "👍 C'est noté : vous ne recevrez pas ces rappels.",
  inviteStopped: "Vous avez demandé à ne plus recevoir de rappels Kpoda : cette invitation n'est pas active.",
  inviteUnknown: "Cette invitation n'est plus valable.",
  stopped: "✅ C'est noté : vous ne recevrez plus aucun rappel de factures de la part de vos proches sur Kpoda.\n\nPour suivre vos propres factures, réglez vos messages sur le site, dans Réglages.",
  detailGone: "Ce message n'est plus disponible. Écrivez « menu » pour voir vos factures.",
} as const;

/** Un message entrant tel qu'il est gardé (chiffré) le temps d'être traité. */
const storedInbound = (message: InboundMessage) =>
  JSON.stringify(
    message.kind === "text"
      ? { from: message.from, kind: "text", text: message.text }
      : message.kind === "button"
        ? { from: message.from, kind: "button", buttonId: message.buttonId }
        : { from: message.from, kind: "other", type: message.type },
  );

function readStoredInbound(id: string, waMessageId: string | null, body: string | null): InboundMessage | null {
  if (!body) return null;
  try {
    const v = JSON.parse(body) as { from?: unknown; kind?: unknown; text?: unknown; buttonId?: unknown; type?: unknown };
    if (typeof v.from !== "string" || !/^\+\d{6,15}$/.test(v.from)) return null;
    const msgId = waMessageId ?? id;
    if (v.kind === "text" && typeof v.text === "string") return { kind: "text", id: msgId, from: v.from, text: v.text };
    if (v.kind === "button" && typeof v.buttonId === "string") return { kind: "button", id: msgId, from: v.from, buttonId: v.buttonId };
    return { kind: "other", id: msgId, from: v.from, type: typeof v.type === "string" ? v.type.slice(0, 40) : "other" };
  } catch {
    return null;
  }
}

/** Contenu gardé après traitement : l'échange avec le bot, sans le numéro (déjà dans phoneHash). */
const keptBody = (message: InboundMessage) =>
  JSON.stringify(message.kind === "text" ? { text: message.text } : message.kind === "button" ? { buttonId: message.buttonId } : { type: message.type });

/** Réponses du bot : gardées (chiffrées) avec leur identifiant WhatsApp (accusés), pour l'historique du conseiller. */
async function recordOutbound(phoneHash: string, kind: string, body: string, providerMessageId: string | undefined): Promise<void> {
  await db.message.create({
    data: { waMessageId: providerMessageId ?? null, phoneHash, direction: "out", author: "bot", kind, body, status: "sent" },
  });
}

/** Envoie les réponses du bot, dans l'ordre ; renvoie l'identifiant WhatsApp de chacune. */
async function sendReplies(sender: WhatsAppSender, to: string, replies: readonly BotReply[]): Promise<Array<string | undefined>> {
  const ids: Array<string | undefined> = [];
  for (const reply of replies) {
    if (reply.kind === "text") ids.push(await sender.sendText(to, reply.body));
    else if (reply.kind === "buttons") ids.push(await sender.sendButtons(to, reply.body, reply.buttons));
    else ids.push(await sender.sendList(to, reply.body, reply.button, reply.rows));
  }
  return ids;
}

/**
 * Enregistre un message entrant (contenu chiffré). Renvoie l'identifiant de la ligne, ou null s'il
 * était déjà enregistré (WhatsApp renvoie parfois deux fois le même message).
 */
export async function recordInbound(message: InboundMessage): Promise<string | null> {
  try {
    const row = await db.message.create({
      data: {
        waMessageId: message.id,
        phoneHash: phoneIndex(message.from),
        direction: "in",
        author: "user",
        kind: message.kind === "button" ? "button_reply" : message.kind === "text" ? "text" : message.type.slice(0, 40),
        body: storedInbound(message),
      },
      select: { id: true },
    });
    return row.id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
    throw error;
  }
}

/**
 * Traite un message enregistré, une seule fois : la ligne est d'abord « réservée » (processedAt),
 * si bien que le traitement juste après le webhook et la reprise du worker ne se doublent jamais.
 */
export async function processInbound(id: string, sender: WhatsAppSender): Promise<void> {
  const claimed = await db.message.updateMany({ where: { id, direction: "in", processedAt: null }, data: { processedAt: new Date() } });
  if (claimed.count === 0) return;
  const row = await db.message.findUnique({ where: { id }, select: { waMessageId: true, body: true } });
  const message = row ? readStoredInbound(id, row.waMessageId, row.body) : null;
  if (!message) {
    await db.message.update({ where: { id }, data: { body: null, intent: "unreadable" } });
    return;
  }
  let outcome: InboundOutcome = { intent: null, keep: false };
  try {
    outcome = await handleInboundMessage(message, sender);
  } finally {
    // updateMany : la ligne a pu disparaître entre-temps (compte supprimé depuis le bot).
    await db.message.updateMany({
      where: { id },
      data: {
        intent: outcome.intent,
        body: outcome.keep ? keptBody(message) : null,
        ...(outcome.ticket ? { ticketId: outcome.ticket.id, userId: outcome.ticket.userId } : {}),
      },
    });
  }
}

type InboundOutcome = {
  readonly intent: string | null;
  readonly keep: boolean;
  /** Demande d'aide à laquelle ce message répond (conversation tenue par un conseiller). */
  readonly ticket?: { readonly id: string; readonly userId: string };
};

/**
 * Traite un message déjà lu. Renvoie l'intention reconnue (analytics) et s'il faut garder son
 * contenu (échange avec le bot ou un conseiller : oui ; connexion, numéro, invitation, STOP : non).
 */
async function handleInboundMessage(message: InboundMessage, sender: WhatsAppSender): Promise<InboundOutcome> {
  const deps = authDeps();
  const phoneHash = phoneIndex(message.from);
  const detailButton = message.kind === "button" ? DETAIL_PAYLOAD_PATTERN.exec(message.buttonId) : null;
  const loginButton = message.kind === "button" ? LOGIN_BUTTON.exec(message.buttonId) : null;
  const phoneButton = message.kind === "button" ? PHONE_BUTTON.exec(message.buttonId) : null;
  const inviteButton = message.kind === "button" ? INVITE_BUTTON.exec(message.buttonId) : null;
  const replyButton = message.kind === "button" ? SUPPORT_REPLY_PAYLOAD_PATTERN.exec(message.buttonId) : null;
  const csatButton = message.kind === "button" ? CSAT_PATTERN.exec(message.buttonId) : null;
  const stop = message.kind === "text" && STOP_WORDS.test(message.text);
  // Pour le bot : un vocal, une photo… sont lus comme un message vide (réponse : aide + menu).
  const botInput: BotInput =
    message.kind === "button" ? { kind: "choice", id: message.buttonId } : { kind: "text", text: message.kind === "text" ? message.text : "" };
  const intent = detailButton
    ? "reminder_detail"
    : loginButton
      ? "login_answer"
      : phoneButton
        ? "phone_answer"
        : inviteButton
          ? "invite_answer"
          : replyButton
            ? "support_reply"
            : csatButton
              ? "support_rating"
              : stop
                ? "stop"
                : (mainIntentOf(botInput)?.intent ?? (message.kind === "button" ? "bot_choice" : message.kind === "text" ? "text" : null));

  const technical = { intent, keep: false };
  const limit = await consume(deps.rateLimits, "botMessagesPerPhoneMinute", phoneHash);
  if (!limit.allowed) return { intent: "rate_limited", keep: false };
  // Tout message reçu rouvre la fenêtre de 24 h de WhatsApp : les rappels peuvent partir en texte libre.
  await botDeps().sessions.openWindow(phoneHash, new Date(Date.now() + SERVICE_WINDOW_MS));

  // [Voir le message] d'un rappel envoyé hors fenêtre de 24 h : le texte complet, à son seul destinataire.
  if (detailButton) {
    const text = await notificationDetail({ store: prismaNotificationStore(db) }, { notificationId: detailButton[1] ?? "", phone: message.from });
    // Le texte est déjà gardé (chiffré) dans la notification : rien de plus n'est enregistré.
    await sender.sendText(message.from, text ?? BOT_TEXTS.detailGone);
    return technical;
  }

  // [Voir la réponse] du service client, envoyée hors fenêtre de 24 h.
  if (replyButton) {
    const text = await supportReplyText(supportDeps(), { messageId: replyButton[1] ?? "", phoneHash });
    await sender.sendText(message.from, text ?? SUPPORT_TEXTS.csatGone);
    return technical;
  }

  // 👍 / 👎 après une demande résolue.
  if (csatButton) {
    const satisfied = csatButton[1] === "oui";
    const user = await botDeps().users.findByPhone(message.from);
    let reply: string = SUPPORT_TEXTS.csatGone;
    if (user) {
      try {
        await rateTicket(supportDeps(), { userId: user.id, ticketId: csatButton[2] ?? "", satisfied });
        await track(serviceDeps().analytics, "support.rated", { satisfied, via: "whatsapp" }, { source: "whatsapp", userId: user.id, now: new Date() });
        reply = satisfied ? SUPPORT_TEXTS.csatThanks : SUPPORT_TEXTS.csatSorry;
      } catch (error) {
        // Demande d'un autre compte, ou rouverte entre-temps : même réponse.
        if (!isDomainError(error)) throw error;
      }
    }
    await sender.sendText(message.from, reply);
    return technical;
  }

  if (loginButton) {
    const [, answer, tokenId] = loginButton;
    const result = await answerWhatsAppLogin(deps, { phone: message.from, tokenId: tokenId ?? "", accept: answer === "oui" });
    await sender.sendText(message.from, BOT_TEXTS[result.kind]);
    return technical;
  }

  if (phoneButton) {
    const [, answer, tokenId] = phoneButton;
    const result = await answerPhoneVerification(deps, { phone: message.from, tokenId: tokenId ?? "", accept: answer === "oui" });
    const texts = { confirmed: BOT_TEXTS.phoneConfirmed, refused: BOT_TEXTS.phoneRefused, expired: BOT_TEXTS.phoneExpired, taken: BOT_TEXTS.phoneTaken };
    await sender.sendText(message.from, texts[result.kind]);
    return technical;
  }

  if (inviteButton) {
    const [, answer, contactId] = inviteButton;
    try {
      const { status } = await answerContactInvitation(serviceDeps(), { contactId: contactId ?? "", senderPhone: message.from, accept: answer === "oui" });
      const texts = { ACTIVE: BOT_TEXTS.inviteAccepted, DECLINED: BOT_TEXTS.inviteDeclined, STOPPED: BOT_TEXTS.inviteStopped, PENDING: BOT_TEXTS.inviteUnknown };
      await sender.sendText(message.from, texts[status]);
    } catch (error) {
      // Invitation retirée, ou adressée à un autre numéro : même réponse.
      if (!(error instanceof NotFoundError)) throw error;
      await sender.sendText(message.from, BOT_TEXTS.inviteUnknown);
    }
    return technical;
  }

  if (stop) {
    await stopContact(serviceDeps(), { senderPhone: message.from });
    await sender.sendText(message.from, BOT_TEXTS.stopped);
    return technical;
  }

  if (message.kind === "text") {
    // Relier son numéro (compte déjà connecté sur le site) : codes distincts de ceux de connexion.
    const phone = await receivePhoneVerificationMessage(deps, { phone: message.from, text: message.text });
    switch (phone.kind) {
      case "confirm":
        await sender.sendButtons(message.from, BOT_TEXTS.phoneConfirm(phone.device), [
          { id: `phone_verify:oui:${phone.tokenId}`, title: "Oui, c'est moi" },
          { id: `phone_verify:non:${phone.tokenId}`, title: "Non" },
        ]);
        return { intent: "login", keep: false };
      case "taken":
        await sender.sendText(message.from, BOT_TEXTS.phoneTaken);
        return { intent: "login", keep: false };
      case "already":
        await sender.sendText(message.from, BOT_TEXTS.phoneAlready);
        return { intent: "login", keep: false };
      case "blocked":
        await sender.sendText(message.from, BOT_TEXTS.blocked);
        return { intent: "login", keep: false };
      case "not_found":
        break;
    }

    const result = await receiveWhatsAppLoginMessage(deps, { phone: message.from, text: message.text });
    switch (result.kind) {
      case "confirm":
        await sender.sendButtons(message.from, BOT_TEXTS.confirm(result.device), [
          { id: `wa_login:oui:${result.tokenId}`, title: "Oui, c'est moi" },
          { id: `wa_login:non:${result.tokenId}`, title: "Non" },
        ]);
        return { intent: "login", keep: false };
      case "expired":
        await sender.sendText(message.from, BOT_TEXTS.expired);
        return { intent: "login", keep: false };
      case "blocked":
        await sender.sendText(message.from, BOT_TEXTS.blocked);
        return { intent: "login", keep: false };
      case "not_login":
        break;
    }
  }

  let replies: BotReply[];
  try {
    replies = await handleBotMessage(botDeps(), { phone: message.from, phoneHash, message: botInput });
  } catch (error) {
    await sender.sendText(message.from, BOT_COPY.sessionError);
    throw error;
  }
  const ids = await sendReplies(sender, message.from, replies);
  // Historique gardé seulement pour un compte qui existe encore : rien pour un numéro qui a refusé
  // l'inscription (« rien n'est enregistré »), ni pour un compte qui vient d'être supprimé.
  const account = await botDeps().users.findByPhone(message.from);
  const hasAccount = account !== null;
  // Aucune réponse du bot : un conseiller a la main. Le message rejoint la demande en cours.
  if (replies.length === 0 && account) {
    const ticketId = await whatsAppMessageReceived(supportDeps(), account.id);
    if (ticketId) {
      await noticeCustomerWaiting(new Date());
      return { intent: "to_advisor", keep: true, ticket: { id: ticketId, userId: account.id } };
    }
  }
  if (hasAccount) {
    for (const [i, reply] of replies.entries()) {
      await recordOutbound(phoneHash, reply.kind === "text" ? "text" : "interactive", JSON.stringify(reply), ids[i]);
    }
  }
  return { intent, keep: hasAccount };
}

/** Traite des messages enregistrés, dans l'ordre ; une erreur sur l'un n'empêche pas les suivants. */
export async function processInboundIds(ids: readonly string[], sender: WhatsAppSender): Promise<void> {
  for (const id of ids) {
    try {
      await processInbound(id, sender);
    } catch (error) {
      logger.error("Message WhatsApp entrant non traité", { messageId: id, error: error instanceof Error ? error.message : String(error) });
    }
  }
}

/** Enregistre des messages (doublons ignorés) ; renvoie les identifiants des lignes créées, dans l'ordre. */
export async function recordInboundMessages(messages: readonly InboundMessage[]): Promise<string[]> {
  const ids: string[] = [];
  for (const message of messages) {
    const id = await recordInbound(message);
    if (id) ids.push(id);
  }
  return ids;
}

/** Enregistre puis traite tout de suite (simulateur de développement). */
export async function handleInboundMessages(messages: readonly InboundMessage[], sender: WhatsAppSender): Promise<void> {
  await processInboundIds(await recordInboundMessages(messages), sender);
}

/** Délai avant reprise par le worker : le traitement normal (après le webhook) a eu le temps de finir. */
export const INBOUND_RESCUE_AFTER_MS = 60_000;
/** Au-delà d'une heure, une réponse n'a plus de sens : le message est classé sans réponse. */
export const INBOUND_GIVE_UP_AFTER_MS = 3_600_000;

/** Tâche « handle-inbound » (worker) : reprend les messages restés sans traitement. */
export async function processPendingInbound(sender: WhatsAppSender, now: Date): Promise<{ processed: number; abandoned: number }> {
  const abandoned = await db.message.updateMany({
    where: { direction: "in", processedAt: null, createdAt: { lt: new Date(now.getTime() - INBOUND_GIVE_UP_AFTER_MS) } },
    data: { processedAt: now, intent: "expired", body: null },
  });
  const pending = await db.message.findMany({
    where: { direction: "in", processedAt: null, createdAt: { lt: new Date(now.getTime() - INBOUND_RESCUE_AFTER_MS) } },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: { id: true },
  });
  await processInboundIds(
    pending.map((p) => p.id),
    sender,
  );
  return { processed: pending.length, abandoned: abandoned.count };
}
