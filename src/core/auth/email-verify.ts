/**
 * Ajouter ou changer l'adresse email d'un compte déjà connecté (page « Mon profil »).
 *
 * Mêmes protections que le code de connexion (login-code.ts) : code à 6 chiffres, 10 minutes,
 * usage unique, 5 essais, limites par adresse et par IP, blocage après des échecs répétés.
 * En plus :
 * - le code est lié au COMPTE qui l'a demandé : il ne sert à rien depuis un autre compte ;
 * - l'adresse n'est enregistrée qu'une fois le code recopié (jamais une adresse non prouvée) ;
 * - une adresse déjà utilisée par un autre compte est refusée (un compte = une adresse).
 */
import { AuthError, ValidationError } from "../errors";
import { assertNotBlocked, recordAudit } from "../security";
import { maskEmail, normalizeEmail } from "./identity";
import { type CodeSender, enforceWithAudit, LOGIN_CODE_MAX_ATTEMPTS, LOGIN_CODE_TTL_MS, registerFailure } from "./login-code";
import { type AuthDeps, DuplicateAccountError, nowOf } from "./types";

const codeContext = (userId: string, targetHash: string) => `email_verify:${userId}:${targetHash}`;
const EXPIRED_MESSAGE = "Ce code n'est plus valable. Demandez-en un nouveau.";
const TAKEN_MESSAGE = "Cette adresse est déjà utilisée par un autre compte Kpoda. Connectez-vous avec elle, ou choisissez-en une autre.";

export type StartedEmailVerification = {
  readonly tokenId: string;
  readonly expiresAt: Date;
  /** « a••••@gmail.com », pour l'écran de saisie du code. */
  readonly maskedTarget: string;
};

export async function startEmailVerification(
  deps: AuthDeps,
  input: { userId: string; email: string },
  context: { ipHash: string | null; device: string | null },
  send: CodeSender,
): Promise<StartedEmailVerification> {
  const now = nowOf(deps);
  const email = normalizeEmail(input.email);
  if (!email) throw new ValidationError("Cette adresse email ne semble pas valide. Vérifiez-la.", "email");
  const targetHash = deps.crypto.index("email", email);

  const owner = await deps.store.findUserIdByEmailHash(targetHash);
  if (owner === input.userId) throw new ValidationError("C'est déjà votre adresse email.", "email");
  if (owner) throw new ValidationError(TAKEN_MESSAGE, "email");

  await assertNotBlocked(
    deps.blocklist,
    context.ipHash ? [["email", targetHash], ["ip", context.ipHash]] : [["email", targetHash]],
    now,
  );
  await enforceWithAudit(
    deps,
    [
      ["codeRequestPerEmailHour", targetHash],
      ["codeRequestPerEmailDay", targetHash],
      ...(context.ipHash ? ([["codeRequestPerIpHour", context.ipHash]] as const) : []),
    ],
    context.ipHash,
  );

  await deps.store.revokeOpenTokens("email_verify", targetHash, now);
  const code = deps.crypto.numericCode();
  const expiresAt = new Date(now.getTime() + LOGIN_CODE_TTL_MS);
  const token = await deps.store.createToken({
    kind: "email_verify",
    channel: "email",
    targetHash,
    target: email,
    userId: input.userId,
    codeHash: deps.crypto.codeHash(code, codeContext(input.userId, targetHash)),
    device: context.device,
    expiresAt,
  });
  await send(email, code);
  return { tokenId: token.id, expiresAt, maskedTarget: maskEmail(email) };
}

export async function confirmEmailVerification(
  deps: AuthDeps,
  input: { userId: string; tokenId: string; code: string },
  context: { ipHash: string | null },
): Promise<{ readonly email: string }> {
  const now = nowOf(deps);
  const code = input.code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) throw new ValidationError("Le code a 6 chiffres.", "code");
  if (context.ipHash) await enforceWithAudit(deps, [["codeVerifyPerIpHour", context.ipHash]], context.ipHash);

  const token = await deps.store.findToken(input.tokenId);
  if (
    !token ||
    token.kind !== "email_verify" ||
    token.userId !== input.userId ||
    token.usedAt !== null ||
    token.expiresAt.getTime() <= now.getTime() ||
    token.attempts >= LOGIN_CODE_MAX_ATTEMPTS ||
    !token.targetHash ||
    !token.target
  ) {
    throw new AuthError("expired", EXPIRED_MESSAGE);
  }
  await assertNotBlocked(
    deps.blocklist,
    context.ipHash ? [["email", token.targetHash], ["ip", context.ipHash]] : [["email", token.targetHash]],
    now,
  );

  if (!deps.crypto.codeMatches(code, token.codeHash, codeContext(input.userId, token.targetHash))) {
    const attempts = await deps.store.recordFailedAttempt(token.id);
    await recordAudit(deps.audit, {
      action: "security.otp_failed",
      actorType: "system",
      targetType: "auth_token",
      targetId: token.id,
      ipHash: context.ipHash,
      metadata: { channel: "email", purpose: "email_verify", attempts },
    });
    await registerFailure(deps, "email", token.targetHash, context.ipHash);
    const remaining = LOGIN_CODE_MAX_ATTEMPTS - attempts;
    throw new AuthError(
      "invalid_code",
      remaining > 0 ? `Code incorrect. Il vous reste ${remaining} essai${remaining > 1 ? "s" : ""}.` : "Code incorrect. Demandez un nouveau code.",
    );
  }
  if (!(await deps.store.consumeToken(token.id, now))) throw new AuthError("expired", EXPIRED_MESSAGE);

  try {
    await deps.store.setVerifiedEmail(input.userId, { value: token.target, hash: token.targetHash }, now);
    // L'adresse devient aussi un moyen de connexion (code par email).
    await deps.store.upsertIdentity(input.userId, "email", token.targetHash, now);
  } catch (error) {
    if (error instanceof DuplicateAccountError) throw new ValidationError(TAKEN_MESSAGE, "email");
    throw error;
  }
  await recordAudit(deps.audit, {
    action: "email.change",
    actorType: "user",
    actorId: input.userId,
    targetType: "user",
    targetId: input.userId,
    metadata: { via: "email_code" },
  });
  return { email: token.target };
}
