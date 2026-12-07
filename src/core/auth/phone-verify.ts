/**
 * Relier un numéro WhatsApp à un compte déjà connecté (inscription, étape 1 ; Réglages).
 * documentation/idéé.md, sections 11.2 et 12.1.
 *
 * Même principe que la connexion par WhatsApp : la personne envoie au bot un message prérempli
 * contenant un code (gratuit, et le numéro est prouvé par WhatsApp lui-même, rien à recopier).
 *
 * Déroulé :
 * 1. le site crée une demande liée au COMPTE connecté : code lisible dans le message ;
 * 2. le bot reçoit le message depuis le numéro N et y rattache N ;
 * 3. le bot demande confirmation, avec l'appareil qui a lancé la demande :
 *    « Relier ce numéro à votre compte Kpoda ? [Oui, c'est moi] [Non] ».
 *    Sans cette étape, quelqu'un pourrait faire envoyer SON code à une victime et recevoir
 *    ensuite, par erreur, les connexions WhatsApp de cette victime sur son propre compte ;
 * 4. le numéro est enregistré (vérifié) ; la page web, qui interroge l'état, avance seule.
 *
 * Un numéro déjà rattaché à un autre compte est refusé : un numéro = un compte.
 */
import { AuthError } from "../errors";
import { assertNotBlocked, enforce, recordAudit } from "../security";
import { extractWaLoginCode, formatWaCode } from "./whatsapp-login";
import { type AuthDeps, DuplicateAccountError, nowOf } from "./types";

export const PHONE_VERIFY_TTL_MS = 10 * 60 * 1000;
const CODE_CONTEXT = "phone_verify";

/** Texte prérempli dans WhatsApp. */
export function phoneVerifyMessage(code: string): string {
  return `Bonjour Kpoda ! Je relie mon numéro à mon compte. Code : ${formatWaCode(code)}`;
}

export type StartedPhoneVerification = {
  readonly code: string;
  readonly message: string;
  readonly expiresAt: Date;
};

export async function startPhoneVerification(
  deps: AuthDeps,
  input: { userId: string; device: string | null },
): Promise<StartedPhoneVerification> {
  const now = nowOf(deps);
  const user = await deps.store.findUser(input.userId);
  if (!user || user.deletedAt || user.status !== "active") throw new AuthError("inactive_account", "Compte introuvable.");
  await enforce(deps.rateLimits, [["phoneVerifyStartPerUserHour", input.userId]], now);

  const code = deps.crypto.readableCode();
  const expiresAt = new Date(now.getTime() + PHONE_VERIFY_TTL_MS);
  await deps.store.createToken({
    kind: "phone_verify",
    channel: "whatsapp",
    codeHash: deps.crypto.codeHash(code, CODE_CONTEXT),
    userId: input.userId,
    device: input.device,
    expiresAt,
  });
  return { code, message: phoneVerifyMessage(code), expiresAt };
}

/** Ce que le bot doit répondre au message reçu. */
export type PhoneVerifyInbound =
  /** Aucune demande de ce type pour ce code : le message suit son chemin (connexion, bot…). */
  | { readonly kind: "not_found" }
  | { readonly kind: "blocked" }
  /** Le numéro appartient déjà à un autre compte Kpoda. */
  | { readonly kind: "taken" }
  /** Le numéro est déjà celui de ce compte. */
  | { readonly kind: "already" }
  | { readonly kind: "confirm"; readonly tokenId: string; readonly device: string | null };

/** Étape 2 : un message arrive au bot depuis `phone` (E.164, fourni par WhatsApp). */
export async function receivePhoneVerificationMessage(
  deps: AuthDeps,
  input: { phone: string; text: string },
): Promise<PhoneVerifyInbound> {
  const code = extractWaLoginCode(input.text);
  if (!code) return { kind: "not_found" };

  const now = nowOf(deps);
  const token = await deps.store.findOpenPhoneVerifyByCode(deps.crypto.codeHash(code, CODE_CONTEXT), now);
  if (!token || !token.userId) return { kind: "not_found" };

  const phoneHash = deps.crypto.index("phone", input.phone);
  try {
    await assertNotBlocked(deps.blocklist, [["phone", phoneHash]], now);
  } catch {
    return { kind: "blocked" };
  }
  const owner = await deps.store.findUserIdByPhoneHash(phoneHash);
  if (owner === token.userId) {
    await deps.store.consumeToken(token.id, now);
    return { kind: "already" };
  }
  if (owner) return { kind: "taken" };

  const attached = await deps.store.attachPhoneVerifySender(token.id, { targetHash: phoneHash, target: input.phone }, now);
  if (!attached) return { kind: "not_found" };
  return { kind: "confirm", tokenId: token.id, device: token.device };
}

export type PhoneVerifyDecision = { readonly kind: "confirmed" | "refused" | "expired" | "taken" };

/** Étape 3 : réponse du titulaire au bouton « Oui, c'est moi » / « Non ». */
export async function answerPhoneVerification(
  deps: AuthDeps,
  input: { phone: string; tokenId: string; accept: boolean },
): Promise<PhoneVerifyDecision> {
  const now = nowOf(deps);
  const token = await deps.store.findToken(input.tokenId);
  const phoneHash = deps.crypto.index("phone", input.phone);
  if (
    !token ||
    token.kind !== "phone_verify" ||
    !token.userId ||
    token.usedAt !== null ||
    token.expiresAt.getTime() <= now.getTime() ||
    // Seul le numéro qui a envoyé le code peut répondre.
    token.targetHash !== phoneHash
  ) {
    return { kind: "expired" };
  }
  if (!(await deps.store.consumeToken(token.id, now))) return { kind: "expired" };

  if (!input.accept) {
    await recordAudit(deps.audit, {
      action: "security.login_refused",
      actorType: "system",
      targetType: "auth_token",
      targetId: token.id,
      metadata: { method: "phone_verify", reason: "refused_by_owner" },
    });
    return { kind: "refused" };
  }

  try {
    await deps.store.setVerifiedPhone(token.userId, { value: input.phone, hash: phoneHash }, now);
    // Le numéro devient aussi un moyen de connexion (« Continuer avec WhatsApp »).
    await deps.store.upsertIdentity(token.userId, "whatsapp", phoneHash, now);
  } catch (error) {
    if (error instanceof DuplicateAccountError) return { kind: "taken" };
    throw error;
  }
  await recordAudit(deps.audit, {
    action: "phone.change",
    actorType: "user",
    actorId: token.userId,
    targetType: "user",
    targetId: token.userId,
    metadata: { via: "whatsapp_message" },
  });
  return { kind: "confirmed" };
}

export type PhoneVerifyStatus = { readonly messageReceived: boolean; readonly expired: boolean };

/** Pour l'écran d'attente : le message est-il arrivé ? la demande a-t-elle expiré ? */
export async function phoneVerificationStatus(deps: AuthDeps, userId: string): Promise<PhoneVerifyStatus> {
  const token = await deps.store.findLatestPhoneVerify(userId);
  const now = nowOf(deps);
  if (!token) return { messageReceived: false, expired: true };
  const open = token.usedAt === null && token.expiresAt.getTime() > now.getTime();
  return { messageReceived: token.targetHash !== null, expired: !open };
}
