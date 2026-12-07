/**
 * Traitement des messages WhatsApp entrants (webhook et simulateur de développement).
 *
 * D'abord les messages techniques : connexion au site (étape 3), numéro relié au compte
 * (étape 6), réponse d'un proche à son invitation et « STOP » (étape 7). Tout le reste va
 * au bot (src/core/bot : menu, factures, ajout de service, inscription… ; étape 8).
 *
 * - idempotent : un même message (identifiant WhatsApp) n'est traité qu'une fois ;
 * - minimal : le contenu des messages de connexion n'est pas conservé ;
 * - limité : 30 messages par minute et par numéro.
 */
import "server-only";
import {
  answerPhoneVerification,
  answerWhatsAppLogin,
  receivePhoneVerificationMessage,
  receiveWhatsAppLoginMessage,
} from "@/core/auth";
import { NotFoundError } from "@/core/errors";
import { consume } from "@/core/security";
import { BOT_COPY, type BotInput, type BotReply, handleBotMessage, mainIntentOf } from "@/core/bot";
import { answerContactInvitation, stopContact } from "@/core/use-cases";
import type { InboundMessage } from "@/channels/whatsapp/payload";
import type { WhatsAppSender } from "@/channels/whatsapp/client";
import { Prisma } from "@/generated/prisma/client";
import { phoneIndex } from "@/lib/crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { authDeps } from "@/server/auth/deps";
import { botDeps } from "@/server/bot/deps";
import { serviceDeps } from "@/server/services/deps";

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
} as const;

/** Envoie les réponses du bot, dans l'ordre. */
async function sendReplies(sender: WhatsAppSender, to: string, replies: readonly BotReply[]): Promise<void> {
  for (const reply of replies) {
    if (reply.kind === "text") await sender.sendText(to, reply.body);
    else if (reply.kind === "buttons") await sender.sendButtons(to, reply.body, reply.buttons);
    else await sender.sendList(to, reply.body, reply.button, reply.rows);
  }
}

/** Enregistre le message entrant ; faux s'il a déjà été traité (WhatsApp renvoie parfois deux fois). */
async function recordOnce(message: InboundMessage, phoneHash: string, intent: string | null): Promise<boolean> {
  try {
    await db.message.create({
      data: {
        waMessageId: message.id,
        phoneHash,
        direction: "in",
        author: "user",
        kind: message.kind === "button" ? "button_reply" : message.kind === "text" ? "text" : message.type,
        intent,
      },
    });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
}

export async function handleInboundMessage(message: InboundMessage, sender: WhatsAppSender): Promise<void> {
  const deps = authDeps();
  const phoneHash = phoneIndex(message.from);
  const loginButton = message.kind === "button" ? LOGIN_BUTTON.exec(message.buttonId) : null;
  const phoneButton = message.kind === "button" ? PHONE_BUTTON.exec(message.buttonId) : null;
  const inviteButton = message.kind === "button" ? INVITE_BUTTON.exec(message.buttonId) : null;
  const stop = message.kind === "text" && STOP_WORDS.test(message.text);
  // Pour le bot : un vocal, une photo… sont lus comme un message vide (réponse : aide + menu).
  const botInput: BotInput =
    message.kind === "button" ? { kind: "choice", id: message.buttonId } : { kind: "text", text: message.kind === "text" ? message.text : "" };
  const intent = loginButton
    ? "login_answer"
    : phoneButton
      ? "phone_answer"
      : inviteButton
        ? "invite_answer"
        : stop
          ? "stop"
          : (mainIntentOf(botInput)?.intent ?? (message.kind === "button" ? "bot_choice" : message.kind === "text" ? "text" : null));

  if (!(await recordOnce(message, phoneHash, intent))) return;
  const limit = await consume(deps.rateLimits, "botMessagesPerPhoneMinute", phoneHash);
  if (!limit.allowed) return;

  if (loginButton) {
    const [, answer, tokenId] = loginButton;
    const result = await answerWhatsAppLogin(deps, { phone: message.from, tokenId: tokenId ?? "", accept: answer === "oui" });
    await sender.sendText(message.from, BOT_TEXTS[result.kind]);
    return;
  }

  if (phoneButton) {
    const [, answer, tokenId] = phoneButton;
    const result = await answerPhoneVerification(deps, { phone: message.from, tokenId: tokenId ?? "", accept: answer === "oui" });
    const texts = { confirmed: BOT_TEXTS.phoneConfirmed, refused: BOT_TEXTS.phoneRefused, expired: BOT_TEXTS.phoneExpired, taken: BOT_TEXTS.phoneTaken };
    await sender.sendText(message.from, texts[result.kind]);
    return;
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
    return;
  }

  if (stop) {
    await stopContact(serviceDeps(), { senderPhone: message.from });
    await sender.sendText(message.from, BOT_TEXTS.stopped);
    return;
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
        return;
      case "taken":
        await sender.sendText(message.from, BOT_TEXTS.phoneTaken);
        return;
      case "already":
        await sender.sendText(message.from, BOT_TEXTS.phoneAlready);
        return;
      case "blocked":
        await sender.sendText(message.from, BOT_TEXTS.blocked);
        return;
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
        return;
      case "expired":
        await sender.sendText(message.from, BOT_TEXTS.expired);
        return;
      case "blocked":
        await sender.sendText(message.from, BOT_TEXTS.blocked);
        return;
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
  await sendReplies(sender, message.from, replies);
}

/** Traite une liste de messages ; une erreur sur l'un n'empêche pas les suivants. */
export async function handleInboundMessages(messages: readonly InboundMessage[], sender: WhatsAppSender): Promise<void> {
  for (const message of messages) {
    try {
      await handleInboundMessage(message, sender);
    } catch (error) {
      logger.error("Message WhatsApp entrant non traité", {
        messageId: message.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
