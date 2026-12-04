/**
 * Traitement des messages WhatsApp entrants (webhook et simulateur de développement).
 *
 * Pour l'instant, seule la connexion au site est prise en charge (étape 3) ; le reste du bot
 * arrive avec l'étape WhatsApp de la pipeline (file pg-boss, flux de conversation).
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
import { consume } from "@/core/security";
import type { InboundMessage } from "@/channels/whatsapp/payload";
import type { WhatsAppSender } from "@/channels/whatsapp/client";
import { Prisma } from "@/generated/prisma/client";
import { phoneIndex } from "@/lib/crypto";
import { db } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { logger } from "@/lib/logger";
import { authDeps } from "@/server/auth/deps";

const LOGIN_BUTTON = /^wa_login:(oui|non):([a-z0-9]{10,40})$/;
const PHONE_BUTTON = /^phone_verify:(oui|non):([a-z0-9]{10,40})$/;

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
  unknown: (siteUrl: string) =>
    `Bonjour 👋 Je suis l'assistant Kpoda.\n\nPour l'instant, je sers à vous connecter au site : ${siteUrl}`,
} as const;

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
  const intent = loginButton ? "login_answer" : phoneButton ? "phone_answer" : message.kind === "text" ? "text" : null;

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

  await sender.sendText(message.from, BOT_TEXTS.unknown(getConfig().appUrl));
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
