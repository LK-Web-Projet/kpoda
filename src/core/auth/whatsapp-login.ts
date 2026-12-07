/**
 * Connexion par WhatsApp : la personne envoie au bot un message prérempli contenant un code
 * (gratuit pour Kpoda : c'est elle qui écrit). documentation/idéé.md, section 12.1.
 *
 * Déroulé :
 * 1. le site crée une demande : code lisible (dans le message) + secret gardé en cookie
 *    par CE navigateur ;
 * 2. le bot reçoit le message depuis le numéro N et y rattache N ;
 * 3. le bot demande confirmation, avec l'appareil qui a lancé la connexion :
 *    « Vous connectez-vous sur Kpoda depuis Chrome · Android ? [Oui, c'est moi] [Non] ».
 *    Cette étape déjoue l'hameçonnage où quelqu'un ferait envoyer SON code à une victime ;
 * 4. le navigateur qui détient le secret (et lui seul) ouvre la session, une seule fois.
 */
import { assertNotBlocked, enforce, recordAudit } from "../security";
import { accountForVerifiedPhone } from "./accounts";
import { type AuthDeps, nowOf } from "./types";

export const WA_LOGIN_TTL_MS = 10 * 60 * 1000;
const CODE_CONTEXT = "wa_login";

/** Alphabet sans caractères ambigus (0/O, 1/I/L) : le code reste lisible s'il est recopié.
 * Doit rester identique à la classe [A-HJKMNP-Z2-9] de WA_CODE_PATTERN. */
export const READABLE_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const READABLE_CODE_LENGTH = 8;

/** « 7H3K9QXA » → « 7H3K-9QXA » */
export const formatWaCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/** Texte prérempli dans WhatsApp. */
export function waLoginMessage(code: string): string {
  return `Bonjour Kpoda ! Je veux me connecter. Code : ${formatWaCode(code)}`;
}

const WA_CODE_PATTERN = /(?:^|[^A-Z0-9])([A-HJKMNP-Z2-9]{4})-?([A-HJKMNP-Z2-9]{4})(?![A-Z0-9])/;

/** Retrouve le code dans un message reçu (insensible à la casse, tiret facultatif). */
export function extractWaLoginCode(text: string): string | null {
  const match = WA_CODE_PATTERN.exec(text.toUpperCase().slice(0, 1000));
  return match ? `${match[1]}${match[2]}` : null;
}

export type StartedWaLogin = {
  readonly tokenId: string;
  /** À garder en cookie HttpOnly : prouve que c'est ce navigateur qui a lancé la connexion. */
  readonly browserSecret: string;
  readonly code: string;
  readonly message: string;
  readonly expiresAt: Date;
};

export async function startWhatsAppLogin(
  deps: AuthDeps,
  context: { ipHash: string | null; device: string | null },
): Promise<StartedWaLogin> {
  const now = nowOf(deps);
  if (context.ipHash) {
    await assertNotBlocked(deps.blocklist, [["ip", context.ipHash]], now);
    await enforce(deps.rateLimits, [["waLoginStartPerIpHour", context.ipHash]], now);
  }
  const code = deps.crypto.readableCode();
  const browserSecret = deps.crypto.randomToken();
  const expiresAt = new Date(now.getTime() + WA_LOGIN_TTL_MS);
  const token = await deps.store.createToken({
    kind: "wa_login",
    channel: "whatsapp",
    codeHash: deps.crypto.codeHash(code, CODE_CONTEXT),
    browserHash: deps.crypto.tokenHash(browserSecret),
    device: context.device,
    expiresAt,
  });
  return { tokenId: token.id, browserSecret, code, message: waLoginMessage(code), expiresAt };
}

/** Ce que le bot doit répondre au message reçu. */
export type WaLoginInbound =
  | { readonly kind: "not_login" }
  | { readonly kind: "expired" }
  | { readonly kind: "blocked" }
  | { readonly kind: "confirm"; readonly tokenId: string; readonly device: string | null };

/** Étape 2 : un message arrive au bot depuis `phone` (E.164, fourni par WhatsApp). */
export async function receiveWhatsAppLoginMessage(
  deps: AuthDeps,
  input: { phone: string; text: string },
): Promise<WaLoginInbound> {
  const code = extractWaLoginCode(input.text);
  if (!code) return { kind: "not_login" };

  const now = nowOf(deps);
  const token = await deps.store.findOpenWaLoginByCode(deps.crypto.codeHash(code, CODE_CONTEXT), now);
  if (!token) return { kind: "expired" };

  const phoneHash = deps.crypto.index("phone", input.phone);
  try {
    await assertNotBlocked(deps.blocklist, [["phone", phoneHash]], now);
  } catch {
    return { kind: "blocked" };
  }
  const attached = await deps.store.attachWaSender(token.id, { targetHash: phoneHash, target: input.phone }, now);
  if (!attached) return { kind: "expired" };
  return { kind: "confirm", tokenId: token.id, device: token.device };
}

export type WaLoginDecision = { readonly kind: "confirmed" | "refused" | "expired" };

/** Étape 3 : réponse du titulaire au bouton « Oui, c'est moi » / « Non ». */
export async function answerWhatsAppLogin(
  deps: AuthDeps,
  input: { phone: string; tokenId: string; accept: boolean },
): Promise<WaLoginDecision> {
  const now = nowOf(deps);
  const token = await deps.store.findToken(input.tokenId);
  const phoneHash = deps.crypto.index("phone", input.phone);
  if (
    !token ||
    token.kind !== "wa_login" ||
    token.usedAt !== null ||
    token.confirmedAt !== null ||
    token.expiresAt.getTime() <= now.getTime() ||
    // Seul le numéro qui a envoyé le code peut confirmer.
    token.targetHash !== phoneHash
  ) {
    return { kind: "expired" };
  }

  if (!input.accept) {
    await deps.store.consumeToken(token.id, now);
    await recordAudit(deps.audit, {
      action: "security.login_refused",
      actorType: "system",
      targetType: "auth_token",
      targetId: token.id,
      metadata: { method: "whatsapp", reason: "refused_by_owner" },
    });
    return { kind: "refused" };
  }

  const account = await accountForVerifiedPhone(deps, input.phone);
  return (await deps.store.confirmWaLogin(token.id, account.userId, now)) ? { kind: "confirmed" } : { kind: "expired" };
}

export type WaLoginStatus =
  | { readonly status: "waiting"; readonly messageReceived: boolean; readonly expiresAt: Date }
  | { readonly status: "expired" }
  | { readonly status: "confirmed"; readonly userId: string };

/**
 * Étape 4 : le navigateur demande où en est la connexion.
 * « confirmed » n'est renvoyé qu'une fois : le jeton est consommé à cet instant.
 */
export async function checkWhatsAppLogin(deps: AuthDeps, browserSecret: string | null | undefined): Promise<WaLoginStatus> {
  if (!browserSecret || browserSecret.length > 128) return { status: "expired" };
  const now = nowOf(deps);
  const token = await deps.store.findWaLoginByBrowser(deps.crypto.tokenHash(browserSecret));
  if (!token || token.kind !== "wa_login" || token.usedAt !== null || token.expiresAt.getTime() <= now.getTime()) {
    return { status: "expired" };
  }
  if (!token.confirmedAt || !token.userId) {
    return { status: "waiting", messageReceived: token.targetHash !== null, expiresAt: token.expiresAt };
  }
  if (!(await deps.store.consumeToken(token.id, now))) return { status: "expired" };
  return { status: "confirmed", userId: token.userId };
}

