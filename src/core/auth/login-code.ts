/**
 * Connexion par code à 6 chiffres, reçu par email (ou par WhatsApp, en repli).
 * documentation/securite.md, sections 3.3 et 4.1.
 *
 * - valable 10 minutes, à usage unique, 5 essais au plus ;
 * - stocké haché (HMAC + poivre), lié à sa cible : un code ne vaut que pour l'adresse visée ;
 * - un nouveau code remplace le précédent ;
 * - limites par adresse ou numéro, et par IP ; blocage temporaire après des échecs répétés ;
 * - réponses identiques que le compte existe ou non (aucune énumération possible).
 */
import { AuthError, RateLimitedError, ValidationError } from "../errors";
import { isAllowedPhoneCountry, maskPhone, normalizePhone } from "../format/phone";
import { assertNotBlocked, consume, enforce, type RateLimitName, recordAudit } from "../security";
import { accountForVerifiedEmail, accountForVerifiedPhone } from "./accounts";
import { maskEmail, normalizeEmail } from "./identity";
import { type AuthDeps, type AuthMethod, nowOf, type TokenChannel } from "./types";

export const LOGIN_CODE_TTL_MS = 10 * 60 * 1000;
export const LOGIN_CODE_MAX_ATTEMPTS = 5;
/** Durée du blocage après trop d'échecs (par adresse, numéro ou IP). */
export const FAILURE_BLOCK_MS = 60 * 60 * 1000;

const codeContext = (channel: TokenChannel, targetHash: string) => `login_code:${channel}:${targetHash}`;

export type CodeSender = (target: string, code: string) => Promise<void>;

export type LoginCodeRequest =
  | { readonly channel: "email"; readonly input: string }
  | { readonly channel: "whatsapp"; readonly input: string; readonly allowedCallingCodes: readonly string[] };

export type RequestedLoginCode = {
  readonly tokenId: string;
  readonly expiresAt: Date;
  /** « j••••@gmail.com » ou « +229 01 ** ** ** 81 », pour l'écran de saisie du code. */
  readonly maskedTarget: string;
};

function normalizeTarget(request: LoginCodeRequest): { target: string; masked: string } {
  if (request.channel === "email") {
    const email = normalizeEmail(request.input);
    if (!email) throw new ValidationError("Cette adresse email ne semble pas valide. Vérifiez-la.", "email");
    return { target: email, masked: maskEmail(email) };
  }
  const phone = normalizePhone(request.input);
  if (!phone) throw new ValidationError("Ce numéro ne semble pas valide. Exemple : 01 97 00 00 81.", "phone");
  if (!isAllowedPhoneCountry(phone, request.allowedCallingCodes)) {
    throw new ValidationError("Les numéros de ce pays ne sont pas encore pris en charge.", "phone");
  }
  return { target: phone, masked: maskPhone(phone) };
}

export async function enforceWithAudit(
  deps: Pick<AuthDeps, "rateLimits" | "audit" | "now">,
  checks: ReadonlyArray<readonly [RateLimitName, string]>,
  ipHash: string | null,
): Promise<void> {
  try {
    await enforce(deps.rateLimits, checks, nowOf(deps));
  } catch (error) {
    if (error instanceof RateLimitedError) {
      await recordAudit(deps.audit, {
        action: "security.rate_limited",
        actorType: "system",
        ipHash,
        metadata: { rule: error.rule },
      });
    }
    throw error;
  }
}

export async function requestLoginCode(
  deps: AuthDeps,
  request: LoginCodeRequest,
  context: { ipHash: string | null; device: string | null },
  send: CodeSender,
): Promise<RequestedLoginCode> {
  const now = nowOf(deps);
  const { target, masked } = normalizeTarget(request);
  const blockType = request.channel === "email" ? "email" : "phone";
  const targetHash = deps.crypto.index(blockType, target);

  await assertNotBlocked(
    deps.blocklist,
    context.ipHash ? [[blockType, targetHash], ["ip", context.ipHash]] : [[blockType, targetHash]],
    now,
  );
  const perTarget: ReadonlyArray<readonly [RateLimitName, string]> =
    request.channel === "email"
      ? [
          ["codeRequestPerEmailHour", targetHash],
          ["codeRequestPerEmailDay", targetHash],
        ]
      : [
          ["codeRequestPerPhoneHour", targetHash],
          ["codeRequestPerPhoneDay", targetHash],
        ];
  await enforceWithAudit(
    deps,
    context.ipHash ? [...perTarget, ["codeRequestPerIpHour", context.ipHash]] : perTarget,
    context.ipHash,
  );

  await deps.store.revokeOpenTokens("login_code", targetHash, now);
  const code = deps.crypto.numericCode();
  const expiresAt = new Date(now.getTime() + LOGIN_CODE_TTL_MS);
  const token = await deps.store.createToken({
    kind: "login_code",
    channel: request.channel,
    targetHash,
    target,
    codeHash: deps.crypto.codeHash(code, codeContext(request.channel, targetHash)),
    device: context.device,
    expiresAt,
  });
  await send(target, code);
  return { tokenId: token.id, expiresAt, maskedTarget: masked };
}

const EXPIRED_MESSAGE = "Ce code n'est plus valable. Demandez-en un nouveau.";

/** Après un échec : compte l'échec, et bloque temporairement si le plafond est dépassé. */
export async function registerFailure(
  deps: Pick<AuthDeps, "rateLimits" | "blocklist" | "audit" | "now">,
  blockType: "email" | "phone",
  targetHash: string,
  ipHash: string | null,
): Promise<void> {
  const now = nowOf(deps);
  const until = new Date(now.getTime() + FAILURE_BLOCK_MS);
  const subjects: Array<[RateLimitName, "email" | "phone" | "ip", string]> = [
    ["codeFailuresPerTargetHour", blockType, targetHash],
  ];
  if (ipHash) subjects.push(["codeFailuresPerIpHour", "ip", ipHash]);

  for (const [rule, type, hash] of subjects) {
    const result = await consume(deps.rateLimits, rule, hash, now);
    if (!result.allowed) {
      await deps.blocklist.block(type, hash, until, "Trop de codes faux");
      await recordAudit(deps.audit, {
        action: "security.blocked",
        actorType: "system",
        ipHash,
        metadata: { type, rule, minutes: FAILURE_BLOCK_MS / 60_000 },
      });
    }
  }
}

export type VerifiedLoginCode = { readonly userId: string; readonly created: boolean; readonly method: AuthMethod };

export async function verifyLoginCode(
  deps: AuthDeps,
  input: { tokenId: string; code: string },
  context: { ipHash: string | null },
): Promise<VerifiedLoginCode> {
  const now = nowOf(deps);
  const code = input.code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) throw new ValidationError("Le code a 6 chiffres.", "code");

  if (context.ipHash) await enforceWithAudit(deps, [["codeVerifyPerIpHour", context.ipHash]], context.ipHash);

  const token = await deps.store.findToken(input.tokenId);
  if (
    !token ||
    token.kind !== "login_code" ||
    token.usedAt !== null ||
    token.expiresAt.getTime() <= now.getTime() ||
    token.attempts >= LOGIN_CODE_MAX_ATTEMPTS ||
    !token.targetHash ||
    !token.target
  ) {
    throw new AuthError("expired", EXPIRED_MESSAGE);
  }

  const blockType = token.channel === "email" ? "email" : "phone";
  await assertNotBlocked(
    deps.blocklist,
    context.ipHash ? [[blockType, token.targetHash], ["ip", context.ipHash]] : [[blockType, token.targetHash]],
    now,
  );

  if (!deps.crypto.codeMatches(code, token.codeHash, codeContext(token.channel, token.targetHash))) {
    const attempts = await deps.store.recordFailedAttempt(token.id);
    await recordAudit(deps.audit, {
      action: "security.otp_failed",
      actorType: "system",
      targetType: "auth_token",
      targetId: token.id,
      ipHash: context.ipHash,
      metadata: { channel: token.channel, attempts },
    });
    await registerFailure(deps, blockType, token.targetHash, context.ipHash);
    const remaining = LOGIN_CODE_MAX_ATTEMPTS - attempts;
    throw new AuthError(
      "invalid_code",
      remaining > 0
        ? `Code incorrect. Il vous reste ${remaining} essai${remaining > 1 ? "s" : ""}.`
        : "Code incorrect. Demandez un nouveau code.",
    );
  }

  // Usage unique, même si deux requêtes arrivent en même temps avec le bon code.
  if (!(await deps.store.consumeToken(token.id, now))) throw new AuthError("expired", EXPIRED_MESSAGE);

  if (token.channel === "email") {
    const account = await accountForVerifiedEmail(deps, token.target);
    return { ...account, method: "email" };
  }
  const account = await accountForVerifiedPhone(deps, token.target);
  return { ...account, method: "whatsapp" };
}
